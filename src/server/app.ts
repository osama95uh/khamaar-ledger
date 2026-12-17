import crypto from 'node:crypto';
import express from 'express';
import {
  clearAllFarmData,
  deleteAppSetting,
  ensureDatabaseReady,
  getActiveIncubatorEggs,
  getAppSetting,
  getDbExecutor,
  getFarmStateSnapshot,
  INCUBATOR_MAX_CAPACITY,
  isPostgresEnabled,
  restoreFarmDataFromBackup,
  seedDemoFarmData,
  setAppSetting,
  withTransaction,
} from './db.js';
import type {
  FeedRecipeItem,
  WeatherForecastResponse,
  WeatherLocation,
} from '../types/farm.js';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '12mb' }));

const PIN_HASH_KEY = 'app_pin_hash';
const PIN_VERSION_KEY = 'app_pin_version';
const EPHEMERAL_SECRET = crypto.randomBytes(32);
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const unlockAttempts = new Map<string, { fails: number; lockedUntil: number }>();

function getSessionSecret(): Buffer {
  const envSecret = process.env.APP_SESSION_SECRET?.trim();
  if (envSecret) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  return EPHEMERAL_SECRET;
}

function isValidPinFormat(pin: unknown): pin is string {
  return typeof pin === 'string' && /^\d{4}$/.test(pin);
}

function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 32).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPinHash(pin: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(pin, salt, 32);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

async function getPinVersion(): Promise<number> {
  const raw = await getAppSetting(PIN_VERSION_KEY);
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.trunc(parsed) : 1;
}

async function bumpPinVersion(): Promise<number> {
  const next = (await getPinVersion()) + 1;
  await setAppSetting(PIN_VERSION_KEY, String(next));
  return next;
}

function signSessionToken(version: number): string {
  const now = Date.now();
  const payloadB64 = Buffer.from(
    JSON.stringify({ v: version, iat: now, exp: now + SESSION_TTL_MS })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', getSessionSecret()).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifySessionTokenFormat(token: string, currentVersion: number): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return false;
  try {
    const expectedSig = crypto
      .createHmac('sha256', getSessionSecret())
      .update(payloadB64)
      .digest('base64url');
    const a = Buffer.from(sigB64);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;

    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      v?: unknown;
      exp?: unknown;
    };
    if (typeof payload.v !== 'number' || typeof payload.exp !== 'number') return false;
    if (payload.v !== currentVersion) return false;
    return Date.now() < payload.exp;
  } catch {
    return false;
  }
}

async function getLockAuthState(req: express.Request): Promise<{ pinEnabled: boolean; unlocked: boolean }> {
  const storedHash = await getAppSetting(PIN_HASH_KEY);
  if (!storedHash) {
    return { pinEnabled: false, unlocked: true };
  }
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return { pinEnabled: true, unlocked: false };
  }
  const token = authHeader.slice(7).trim();
  const version = await getPinVersion();
  return {
    pinEnabled: true,
    unlocked: verifySessionTokenFormat(token, version),
  };
}

function getClientAttemptKey(req: express.Request): string {
  return req.ip || 'local';
}

class ValidationError extends Error {
  statusCode = 400;
}

function toInt(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function toMoney(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : fallback;
}

function isValidDateStr(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function todayDateStr(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function sanitizeDbErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown database error');
  return raw.replace(/postgres(?:ql)?:\/\/\S+/gi, '[DATABASE_URI]');
}

app.use('/api', async (_req, res, next) => {
  try {
    await ensureDatabaseReady();
    next();
  } catch (err) {
    console.error('Database initialization error:', err);
    res.status(500).json({
      error: isPostgresEnabled()
        ? `Supabase PostgreSQL connection failed: ${sanitizeDbErrorMessage(err)}`
        : 'Database not configured. Connect Supabase (POSTGRES_URL / DATABASE_URL) in Vercel Environment Variables.',
    });
  }
});

app.get('/api/health', async (_req, res) => {
  try {
    const db = await getDbExecutor();
    await db.get('SELECT 1 AS ok');
    res.json({
      ok: true,
      storage: isPostgresEnabled() ? 'postgres' : 'sqlite',
    });
  } catch (err) {
    console.error('Health check failed:', err);
    res.status(500).json({
      ok: false,
      storage: isPostgresEnabled() ? 'postgres' : 'sqlite',
      error: `Database health check failed: ${sanitizeDbErrorMessage(err)}`,
    });
  }
});

// App Lock (4-digit PIN) Public Routes
app.get('/api/lock/status', async (req, res) => {
  try {
    res.json(await getLockAuthState(req));
  } catch (err) {
    console.error('Failed to read lock status:', err);
    res.status(500).json({ error: 'Failed to check lock status' });
  }
});

app.post('/api/lock/setup', async (req, res) => {
  try {
    const existingHash = await getAppSetting(PIN_HASH_KEY);
    if (existingHash) {
      return res.status(403).json({ error: 'PIN lock is already configured. Unlock first to update it.' });
    }
    const pin = req.body?.pin;
    if (!isValidPinFormat(pin)) {
      return res.status(400).json({ error: 'PIN must be exactly 4 digits (0-9).' });
    }
    await setAppSetting(PIN_HASH_KEY, hashPin(pin));
    const version = await bumpPinVersion();
    const token = signSessionToken(version);
    res.status(201).json({ pinEnabled: true, unlocked: true, token });
  } catch (err) {
    console.error('Failed to set up PIN lock:', err);
    res.status(500).json({ error: 'Failed to set up PIN lock' });
  }
});

app.post('/api/lock/unlock', async (req, res) => {
  try {
    const storedHash = await getAppSetting(PIN_HASH_KEY);
    if (!storedHash) {
      return res.json({ pinEnabled: false, unlocked: true, token: null });
    }

    const clientKey = getClientAttemptKey(req);
    const attempt = unlockAttempts.get(clientKey);
    if (attempt && attempt.lockedUntil > Date.now()) {
      const retryAfter = Math.max(1, Math.ceil((attempt.lockedUntil - Date.now()) / 1000));
      return res.status(429).json({
        error: `Too many wrong attempts. Try again in ${retryAfter}s.`,
        retryAfterSeconds: retryAfter,
      });
    }

    const pin = req.body?.pin;
    if (!isValidPinFormat(pin) || !verifyPinHash(pin, storedHash)) {
      const nextFails = (attempt?.fails ?? 0) + 1;
      if (nextFails >= 5) {
        unlockAttempts.set(clientKey, { fails: 0, lockedUntil: Date.now() + 60_000 });
        return res.status(429).json({
          error: 'Too many wrong attempts. Try again in 60s.',
          retryAfterSeconds: 60,
        });
      }
      unlockAttempts.set(clientKey, { fails: nextFails, lockedUntil: 0 });
      return res.status(401).json({ error: 'Incorrect 4-digit PIN.' });
    }

    unlockAttempts.delete(clientKey);
    const version = await getPinVersion();
    const token = signSessionToken(version);
    res.json({ pinEnabled: true, unlocked: true, token });
  } catch (err) {
    console.error('Failed to unlock app:', err);
    res.status(500).json({ error: 'Failed to verify PIN' });
  }
});

// Enforce Bearer session token on all protected routes when PIN lock is enabled
app.use('/api', async (req, res, next) => {
  try {
    const state = await getLockAuthState(req);
    if (state.pinEnabled && !state.unlocked) {
      return res.status(401).json({ error: 'App is locked. Please enter your 4-digit PIN.' });
    }
    next();
  } catch (err) {
    console.error('Auth guard error:', err);
    res.status(500).json({ error: 'Authorization check failed' });
  }
});

app.post('/api/lock/change', async (req, res) => {
  try {
    const storedHash = await getAppSetting(PIN_HASH_KEY);
    const currentPin = req.body?.currentPin;
    const newPin = req.body?.newPin;

    if (!isValidPinFormat(newPin)) {
      return res.status(400).json({ error: 'New PIN must be exactly 4 digits (0-9).' });
    }
    if (storedHash) {
      if (!isValidPinFormat(currentPin) || !verifyPinHash(currentPin, storedHash)) {
        return res.status(401).json({ error: 'Current 4-digit PIN is incorrect.' });
      }
    }

    await setAppSetting(PIN_HASH_KEY, hashPin(newPin));
    const version = await bumpPinVersion();
    const token = signSessionToken(version);
    res.json({ pinEnabled: true, unlocked: true, token });
  } catch (err) {
    console.error('Failed to change PIN:', err);
    res.status(500).json({ error: 'Failed to change PIN' });
  }
});

app.post('/api/lock/disable', async (req, res) => {
  try {
    const storedHash = await getAppSetting(PIN_HASH_KEY);
    if (storedHash) {
      const currentPin = req.body?.currentPin;
      if (!isValidPinFormat(currentPin) || !verifyPinHash(currentPin, storedHash)) {
        return res.status(401).json({ error: 'Current 4-digit PIN is incorrect.' });
      }
    }
    await deleteAppSetting(PIN_HASH_KEY);
    await bumpPinVersion();
    res.json({ pinEnabled: false, unlocked: true });
  } catch (err) {
    console.error('Failed to disable PIN:', err);
    res.status(500).json({ error: 'Failed to disable PIN lock' });
  }
});

app.post('/api/lock/logout', async (_req, res) => {
  try {
    await bumpPinVersion();
    res.json({ ok: true });
  } catch (err) {
    console.error('Failed to lock session:', err);
    res.status(500).json({ error: 'Failed to lock session' });
  }
});

app.get('/api/farm-state', async (_req, res) => {
  try {
    res.json(await getFarmStateSnapshot());
  } catch (err) {
    console.error('Error reading farm state:', err);
    res.status(500).json({ error: 'Failed to load farm data' });
  }
});

// Incubator Batch Routes
app.post('/api/batches', async (req, res) => {
  try {
    const body = req.body ?? {};
    const eggsSet = toInt(body.eggsSet, 0);
    const species = ['chicken', 'duck', 'other'].includes(body.species) ? body.species : 'chicken';
    const defaultDays = species === 'duck' ? 28 : 21;
    const incubationDays = Math.max(10, Math.min(45, toInt(body.incubationDays, defaultDays)));
    const sourceType = body.sourceType === 'own_flock' ? 'own_flock' : 'purchased';
    const sourceFlockId = body.sourceFlockId ? toInt(body.sourceFlockId) : null;
    const setDate = isValidDateStr(body.setDate) ? body.setDate : todayDateStr();
    const batchCode =
      typeof body.batchCode === 'string' && body.batchCode.trim().length > 0
        ? body.batchCode.trim().slice(0, 40)
        : `BATCH-${Date.now().toString().slice(-4)}`;
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 500) : '';

    if (eggsSet <= 0) {
      return res.status(400).json({ error: 'Eggs set must be greater than 0.' });
    }

    const activeEggs = await getActiveIncubatorEggs();
    if (activeEggs + eggsSet > INCUBATOR_MAX_CAPACITY) {
      return res.status(400).json({
        error: `Incubator capacity exceeded. Only ${Math.max(0, INCUBATOR_MAX_CAPACITY - activeEggs)} of ${INCUBATOR_MAX_CAPACITY} slots are available.`,
      });
    }

    const db = await getDbExecutor();
    await db.insert(
      `INSERT INTO incubator_batches
        (batch_code, species, incubation_days, source_type, source_flock_id, eggs_set, set_date, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'incubating', ?)`,
      [batchCode, species, incubationDays, sourceType, sourceFlockId, eggsSet, setDate, notes]
    );

    res.status(201).json(await getFarmStateSnapshot());
  } catch (err) {
    console.error('Failed to create incubator batch:', err);
    res.status(500).json({ error: 'Failed to create incubator batch' });
  }
});

app.patch('/api/batches/:id', async (req, res) => {
  try {
    const id = toInt(req.params.id, 0);
    const db = await getDbExecutor();
    const existing = await db.get(`SELECT * FROM incubator_batches WHERE id = ?`, [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Incubator batch not found' });
    }

    const body = req.body ?? {};
    const eggsSet = Number(existing.eggs_set);
    const candlingDay7Infertile = Math.max(
      0,
      Math.min(eggsSet, toInt(body.candlingDay7Infertile, Number(existing.candling_day7_infertile)))
    );
    const candlingLockdownDead = Math.max(
      0,
      Math.min(
        eggsSet - candlingDay7Infertile,
        toInt(body.candlingLockdownDead, Number(existing.candling_lockdown_dead))
      )
    );
    const hatchedChicks = Math.max(
      0,
      Math.min(eggsSet, toInt(body.hatchedChicks, Number(existing.hatched_chicks)))
    );
    const chicksForFlock = Math.max(
      0,
      Math.min(hatchedChicks, toInt(body.chicksForFlock, Number(existing.chicks_for_flock)))
    );
    const chicksForSale = Math.max(
      0,
      Math.min(hatchedChicks - chicksForFlock, toInt(body.chicksForSale, hatchedChicks - chicksForFlock))
    );
    const status = ['incubating', 'hatched', 'cancelled'].includes(body.status)
      ? body.status
      : String(existing.status);
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 500) : String(existing.notes ?? '');

    if (String(existing.status) !== 'incubating' && status === 'incubating') {
      const activeEggs = await getActiveIncubatorEggs();
      if (activeEggs + eggsSet > INCUBATOR_MAX_CAPACITY) {
        return res.status(400).json({
          error: `Incubator capacity exceeded. Only ${Math.max(0, INCUBATOR_MAX_CAPACITY - activeEggs)} of ${INCUBATOR_MAX_CAPACITY} slots are available.`,
        });
      }
    }

    const createFlockName =
      typeof body.createFlockName === 'string' ? body.createFlockName.trim().slice(0, 80) : '';

    await withTransaction(async (tx) => {
      await tx.run(
        `UPDATE incubator_batches
         SET candling_day7_infertile = ?,
             candling_lockdown_dead = ?,
             hatched_chicks = ?,
             chicks_for_flock = ?,
             chicks_for_sale = ?,
             status = ?,
             notes = ?
         WHERE id = ?`,
        [
          candlingDay7Infertile,
          candlingLockdownDead,
          hatchedChicks,
          chicksForFlock,
          chicksForSale,
          status,
          notes,
          id,
        ]
      );

      if (createFlockName && chicksForFlock > 0 && status === 'hatched') {
        const alreadyCreated = await tx.get(`SELECT id FROM flocks WHERE origin_batch_id = ?`, [id]);

        if (!alreadyCreated) {
          const species = ['chicken', 'duck', 'sonali', 'other'].includes(String(existing.species))
            ? String(existing.species)
            : 'chicken';
          await tx.insert(
            `INSERT INTO flocks
              (name, species, breed_label, stage, female_count, male_count, mortality_count, acquisition_type, origin_batch_id, start_date, vaccine_notes, status)
             VALUES (?, ?, ?, 'brooder', ?, 0, 0, 'hatched', ?, ?, '', 'active')`,
            [
              createFlockName,
              species,
              species === 'duck' ? 'হাঁস / Duck' : 'দেশি / Chicken',
              chicksForFlock,
              id,
              todayDateStr(),
            ]
          );
        }
      }
    });

    res.json(await getFarmStateSnapshot());
  } catch (err) {
    console.error('Failed to update incubator batch:', err);
    res.status(500).json({ error: 'Failed to update incubator batch' });
  }
});

app.delete('/api/batches/:id', async (req, res) => {
  try {
    const id = toInt(req.params.id, 0);
    const db = await getDbExecutor();
    await db.run(`DELETE FROM incubator_batches WHERE id = ?`, [id]);
    res.json(await getFarmStateSnapshot());
  } catch (err) {
    console.error('Failed to delete batch:', err);
    res.status(500).json({ error: 'Failed to delete batch' });
  }
});

// Flock Routes (Multi-Species: Chicken, Duck, Sonali, Custom)
app.post('/api/flocks', async (req, res) => {
  try {
    const body = req.body ?? {};
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
    if (!name) {
      return res.status(400).json({ error: 'Flock name is required.' });
    }
    const species = ['chicken', 'duck', 'sonali', 'other'].includes(body.species) ? body.species : 'chicken';
    const breedLabel = typeof body.breedLabel === 'string' ? body.breedLabel.trim().slice(0, 60) : '';
    const stage = ['brooder', 'grower', 'mother_flock'].includes(body.stage) ? body.stage : 'brooder';
    const femaleCount = Math.max(0, toInt(body.femaleCount, 0));
    const maleCount = Math.max(0, toInt(body.maleCount, 0));
    if (femaleCount + maleCount <= 0) {
      return res.status(400).json({ error: 'At least 1 bird is required in the flock.' });
    }
    const acquisitionType = body.acquisitionType === 'purchased' ? 'purchased' : 'hatched';
    const originBatchId = body.originBatchId ? toInt(body.originBatchId) : null;
    const startDate = isValidDateStr(body.startDate) ? body.startDate : todayDateStr();
    const vaccineNotes = typeof body.vaccineNotes === 'string' ? body.vaccineNotes.trim().slice(0, 400) : '';

    const db = await getDbExecutor();
    await db.insert(
      `INSERT INTO flocks
        (name, species, breed_label, stage, female_count, male_count, mortality_count, acquisition_type, origin_batch_id, start_date, vaccine_notes, status)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 'active')`,
      [
        name,
        species,
        breedLabel,
        stage,
        femaleCount,
        maleCount,
        acquisitionType,
        originBatchId,
        startDate,
        vaccineNotes,
      ]
    );

    res.status(201).json(await getFarmStateSnapshot());
  } catch (err) {
    console.error('Failed to create flock:', err);
    res.status(500).json({ error: 'Failed to create flock' });
  }
});

app.patch('/api/flocks/:id', async (req, res) => {
  try {
    const id = toInt(req.params.id, 0);
    const db = await getDbExecutor();
    const existing = await db.get(`SELECT * FROM flocks WHERE id = ?`, [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Flock not found' });
    }

    const body = req.body ?? {};
    const name =
      typeof body.name === 'string' && body.name.trim().length > 0
        ? body.name.trim().slice(0, 80)
        : String(existing.name);
    const stage = ['brooder', 'grower', 'mother_flock'].includes(body.stage)
      ? body.stage
      : String(existing.stage);
    let status = ['active', 'sold_out'].includes(body.status) ? body.status : String(existing.status);
    const startDate = isValidDateStr(body.startDate)
      ? body.startDate
      : String(existing.start_date).slice(0, 10);
    const vaccineNotes =
      typeof body.vaccineNotes === 'string'
        ? body.vaccineNotes.trim().slice(0, 400)
        : String(existing.vaccine_notes ?? '');

    let femaleCount = Math.max(0, toInt(body.femaleCount, Number(existing.female_count)));
    let maleCount = Math.max(0, toInt(body.maleCount, Number(existing.male_count)));
    let mortalityCount = Math.max(0, toInt(body.mortalityCount, Number(existing.mortality_count)));

    const addMortalityTotal = Math.max(0, toInt(body.addMortalityTotal, 0));
    if (addMortalityTotal > 0) {
      const lostF = Math.min(femaleCount, addMortalityTotal);
      const lostM = Math.min(maleCount, addMortalityTotal - lostF);
      femaleCount -= lostF;
      maleCount -= lostM;
      mortalityCount += lostF + lostM;
    } else {
      const addMortalityFemale = Math.max(0, toInt(body.addMortalityFemale, 0));
      const addMortalityMale = Math.max(0, toInt(body.addMortalityMale, 0));
      if (addMortalityFemale > 0 || addMortalityMale > 0) {
        const lostF = Math.min(femaleCount, addMortalityFemale);
        const lostM = Math.min(maleCount, addMortalityMale);
        femaleCount -= lostF;
        maleCount -= lostM;
        mortalityCount += lostF + lostM;
      }
    }

    if (femaleCount + maleCount === 0 && !['active', 'sold_out'].includes(body.status)) {
      status = 'sold_out';
    }

    await db.run(
      `UPDATE flocks
       SET name = ?, stage = ?, female_count = ?, male_count = ?, mortality_count = ?, start_date = ?, vaccine_notes = ?, status = ?
       WHERE id = ?`,
      [name, stage, femaleCount, maleCount, mortalityCount, startDate, vaccineNotes, status, id]
    );

    res.json(await getFarmStateSnapshot());
  } catch (err) {
    console.error('Failed to update flock:', err);
    res.status(500).json({ error: 'Failed to update flock' });
  }
});

app.delete('/api/flocks/:id', async (req, res) => {
  try {
    const id = toInt(req.params.id, 0);
    const db = await getDbExecutor();
    await db.run(`DELETE FROM flocks WHERE id = ?`, [id]);
    res.json(await getFarmStateSnapshot());
  } catch (err) {
    console.error('Failed to delete flock:', err);
    res.status(500).json({ error: 'Failed to delete flock' });
  }
});

// Daily Egg Log Routes
app.post('/api/egg-logs', async (req, res) => {
  try {
    const body = req.body ?? {};
    const flockId = toInt(body.flockId, 0);
    const db = await getDbExecutor();
    const flock = await db.get(`SELECT id FROM flocks WHERE id = ?`, [flockId]);
    if (!flock) {
      return res.status(400).json({ error: 'Valid flock is required.' });
    }

    const logDate = isValidDateStr(body.logDate) ? body.logDate : todayDateStr();
    const totalEggs = Math.max(0, toInt(body.totalEggs, 0));
    const crackedEggs = Math.max(0, Math.min(totalEggs, toInt(body.crackedEggs, 0)));
    const fertileEggs = Math.max(
      0,
      Math.min(totalEggs - crackedEggs, toInt(body.fertileEggs, totalEggs - crackedEggs))
    );
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 300) : '';

    if (totalEggs <= 0) {
      return res.status(400).json({ error: 'Total eggs must be greater than 0.' });
    }

    await db.insert(
      `INSERT INTO daily_egg_logs (flock_id, log_date, total_eggs, fertile_eggs, cracked_eggs, notes)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [flockId, logDate, totalEggs, fertileEggs, crackedEggs, notes]
    );

    res.status(201).json(await getFarmStateSnapshot());
  } catch (err) {
    console.error('Failed to log eggs:', err);
    res.status(500).json({ error: 'Failed to log daily eggs' });
  }
});

app.delete('/api/egg-logs/:id', async (req, res) => {
  try {
    const id = toInt(req.params.id, 0);
    const db = await getDbExecutor();
    await db.run(`DELETE FROM daily_egg_logs WHERE id = ?`, [id]);
    res.json(await getFarmStateSnapshot());
  } catch (err) {
    console.error('Failed to delete egg log:', err);
    res.status(500).json({ error: 'Failed to delete egg log' });
  }
});

// Chick Sales & Buyer Payment Routes
app.post('/api/sales', async (req, res) => {
  try {
    const body = req.body ?? {};
    const buyerName = typeof body.buyerName === 'string' ? body.buyerName.trim().slice(0, 80) : '';
    if (!buyerName) {
      return res.status(400).json({ error: 'Buyer name is required.' });
    }
    const buyerPhone = typeof body.buyerPhone === 'string' ? body.buyerPhone.trim().slice(0, 30) : '';
    const itemType = ['day_old_chick', 'duckling', 'grown_bird', 'table_egg'].includes(body.itemType)
      ? body.itemType
      : 'day_old_chick';
    const quantity = Math.max(1, toInt(body.quantity, 0));
    const unitPrice = Math.max(0, toMoney(body.unitPrice, 0));
    const totalAmount = Math.round(quantity * unitPrice * 100) / 100;
    const paidAmount = Math.max(0, Math.min(totalAmount, toMoney(body.paidAmount, 0)));
    const batchId = body.batchId ? toInt(body.batchId) : null;
    const flockId = body.flockId ? toInt(body.flockId) : null;
    const saleDate = isValidDateStr(body.saleDate) ? body.saleDate : todayDateStr();
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 400) : '';

    await withTransaction(async (tx) => {
      if (flockId !== null) {
        const flock = await tx.get(
          `SELECT id, female_count, male_count, status FROM flocks WHERE id = ?`,
          [flockId]
        );
        if (!flock) {
          throw new ValidationError('Selected flock was not found.');
        }

        if (itemType !== 'table_egg') {
          const curFemale = Math.max(0, Number(flock.female_count));
          const curMale = Math.max(0, Number(flock.male_count));
          const available = curFemale + curMale;
          if (quantity > available) {
            throw new ValidationError(
              `Not enough live birds in the selected flock (${available} available, ${quantity} requested).`
            );
          }

          const deductFemale = Math.min(curFemale, quantity);
          const deductMale = Math.min(curMale, quantity - deductFemale);
          const nextFemale = curFemale - deductFemale;
          const nextMale = curMale - deductMale;
          const nextStatus = nextFemale + nextMale === 0 ? 'sold_out' : String(flock.status);

          await tx.run(
            `UPDATE flocks SET female_count = ?, male_count = ?, status = ? WHERE id = ?`,
            [nextFemale, nextMale, nextStatus, flockId]
          );
        }
      }

      const saleId = await tx.insert(
        `INSERT INTO chick_sales
          (batch_id, flock_id, buyer_name, buyer_phone, item_type, quantity, unit_price, total_amount, paid_amount, sale_date, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          batchId,
          flockId,
          buyerName,
          buyerPhone,
          itemType,
          quantity,
          unitPrice,
          totalAmount,
          paidAmount,
          saleDate,
          notes,
        ]
      );

      if (paidAmount > 0) {
        await tx.insert(
          `INSERT INTO buyer_payments (sale_id, amount, payment_date, note) VALUES (?, ?, ?, ?)`,
          [saleId, paidAmount, saleDate, 'বিক্রির সময় নগদ জমা / Initial payment']
        );
      }
    });

    res.status(201).json(await getFarmStateSnapshot());
  } catch (err) {
    if (err instanceof ValidationError) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    console.error('Failed to record sale:', err);
    res.status(500).json({ error: 'Failed to record sale' });
  }
});

app.post('/api/sales/:id/payments', async (req, res) => {
  try {
    const saleId = toInt(req.params.id, 0);
    const db = await getDbExecutor();
    const sale = await db.get(`SELECT * FROM chick_sales WHERE id = ?`, [saleId]);
    if (!sale) {
      return res.status(404).json({ error: 'Sale record not found' });
    }

    const totalAmount = Number(sale.total_amount);
    const currentPaid = Number(sale.paid_amount);
    const remainingDue = Math.max(0, Math.round((totalAmount - currentPaid) * 100) / 100);

    const body = req.body ?? {};
    const amount = Math.min(remainingDue, Math.max(0, toMoney(body.amount, 0)));
    if (amount <= 0) {
      return res.status(400).json({ error: 'Payment amount must be greater than 0.' });
    }

    const nextPaid = Math.min(totalAmount, Math.round((currentPaid + amount) * 100) / 100);
    const paymentDate = isValidDateStr(body.paymentDate) ? body.paymentDate : todayDateStr();
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 300) : '';

    await withTransaction(async (tx) => {
      await tx.insert(
        `INSERT INTO buyer_payments (sale_id, amount, payment_date, note) VALUES (?, ?, ?, ?)`,
        [saleId, amount, paymentDate, note]
      );
      await tx.run(`UPDATE chick_sales SET paid_amount = ? WHERE id = ?`, [nextPaid, saleId]);
    });

    res.json(await getFarmStateSnapshot());
  } catch (err) {
    console.error('Failed to collect buyer payment:', err);
    res.status(500).json({ error: 'Failed to collect buyer payment' });
  }
});

app.delete('/api/sales/:id', async (req, res) => {
  try {
    const id = toInt(req.params.id, 0);
    await withTransaction(async (tx) => {
      const sale = await tx.get(
        `SELECT id, flock_id, item_type, quantity FROM chick_sales WHERE id = ?`,
        [id]
      );
      await tx.run(`DELETE FROM chick_sales WHERE id = ?`, [id]);

      if (sale && sale.flock_id != null && String(sale.item_type) !== 'table_egg') {
        const flockId = Number(sale.flock_id);
        const qty = Math.max(0, Number(sale.quantity));
        if (qty > 0) {
          const flock = await tx.get(`SELECT id FROM flocks WHERE id = ?`, [flockId]);
          if (flock) {
            await tx.run(
              `UPDATE flocks SET female_count = female_count + ?, status = 'active' WHERE id = ?`,
              [qty, flockId]
            );
          }
        }
      }
    });
    res.json(await getFarmStateSnapshot());
  } catch (err) {
    console.error('Failed to delete sale:', err);
    res.status(500).json({ error: 'Failed to delete sale' });
  }
});

// Expenses Routes
app.post('/api/expenses', async (req, res) => {
  try {
    const body = req.body ?? {};
    const category = [
      'feed',
      'electricity',
      'medicine',
      'egg_purchase',
      'bird_purchase',
      'other',
    ].includes(body.category)
      ? body.category
      : 'other';
    const amount = Math.max(0, toMoney(body.amount, 0));
    if (amount <= 0) {
      return res.status(400).json({ error: 'Expense amount must be greater than 0.' });
    }
    const expenseDate = isValidDateStr(body.expenseDate) ? body.expenseDate : todayDateStr();
    const batchId = body.batchId ? toInt(body.batchId) : null;
    const flockId = body.flockId ? toInt(body.flockId) : null;
    const description =
      typeof body.description === 'string' ? body.description.trim().slice(0, 400) : '';

    const db = await getDbExecutor();
    await db.insert(
      `INSERT INTO expenses (category, amount, expense_date, batch_id, flock_id, description)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [category, amount, expenseDate, batchId, flockId, description]
    );

    res.status(201).json(await getFarmStateSnapshot());
  } catch (err) {
    console.error('Failed to create expense:', err);
    res.status(500).json({ error: 'Failed to create expense' });
  }
});

app.delete('/api/expenses/:id', async (req, res) => {
  try {
    const id = toInt(req.params.id, 0);
    const db = await getDbExecutor();
    await db.run(`DELETE FROM expenses WHERE id = ?`, [id]);
    res.json(await getFarmStateSnapshot());
  } catch (err) {
    console.error('Failed to delete expense:', err);
    res.status(500).json({ error: 'Failed to delete expense' });
  }
});

// Feed Mix Recipes Routes
app.post('/api/feed-recipes', async (req, res) => {
  try {
    const body = req.body ?? {};
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : '';
    if (!name) {
      return res.status(400).json({ error: 'Feed mix name is required.' });
    }
    const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 300) : '';
    const rawItems = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : [];
    const items: FeedRecipeItem[] = rawItems
      .map((item) => ({
        name: typeof item?.name === 'string' ? item.name.trim().slice(0, 80) : '',
        quantityKg: Math.max(0, Math.round((Number(item?.quantityKg) || 0) * 1000) / 1000),
        unitPricePerKg: Math.max(0, Math.round((Number(item?.unitPricePerKg) || 0) * 100) / 100),
      }))
      .filter((item) => item.name.length > 0 && item.quantityKg > 0);

    if (items.length === 0) {
      return res.status(400).json({ error: 'Add at least one ingredient with a valid quantity.' });
    }

    const db = await getDbExecutor();
    await db.insert(
      `INSERT INTO feed_recipes (name, notes, items_json) VALUES (?, ?, ?)`,
      [name, notes, JSON.stringify(items)]
    );

    res.status(201).json(await getFarmStateSnapshot());
  } catch (err) {
    console.error('Failed to save feed recipe:', err);
    res.status(500).json({ error: 'Failed to save feed recipe' });
  }
});

app.delete('/api/feed-recipes/:id', async (req, res) => {
  try {
    const id = toInt(req.params.id, 0);
    const db = await getDbExecutor();
    await db.run(`DELETE FROM feed_recipes WHERE id = ?`, [id]);
    res.json(await getFarmStateSnapshot());
  } catch (err) {
    console.error('Failed to delete feed recipe:', err);
    res.status(500).json({ error: 'Failed to delete feed recipe' });
  }
});

// Per-Flock Photo Gallery Routes
const SAFE_DATA_IMAGE_RE = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i;

app.post('/api/flock-photos', async (req, res) => {
  try {
    const body = req.body ?? {};
    const flockId = toInt(body.flockId, 0);
    if (flockId <= 0) {
      return res.status(400).json({ error: 'Valid flock is required.' });
    }
    const db = await getDbExecutor();
    const flock = await db.get(`SELECT id FROM flocks WHERE id = ?`, [flockId]);
    if (!flock) {
      return res.status(404).json({ error: 'Flock not found.' });
    }

    const takenDate = isValidDateStr(body.takenDate) ? body.takenDate : todayDateStr();
    const ageDays = Math.max(0, Math.min(2000, toInt(body.ageDays, 0)));
    const defaultCaption = typeof body.caption === 'string' ? body.caption.trim().slice(0, 240) : '';

    const rawItems: Array<{ photoData: string; caption: string }> = [];
    if (Array.isArray(body.photos)) {
      if (body.photos.length === 0) {
        return res.status(400).json({ error: 'At least one photo is required.' });
      }
      if (body.photos.length > 20) {
        return res.status(400).json({ error: 'Maximum 20 photos per batch.' });
      }
      for (const item of body.photos) {
        const photoData =
          typeof item === 'string'
            ? item.trim()
            : typeof item?.photoData === 'string'
            ? item.photoData.trim()
            : '';
        const itemCaption =
          typeof item === 'object' && item && typeof item.caption === 'string'
            ? item.caption.trim().slice(0, 240)
            : defaultCaption;
        if (!SAFE_DATA_IMAGE_RE.test(photoData)) {
          return res.status(400).json({ error: 'Invalid image format. Use JPEG, PNG, or WebP.' });
        }
        if (photoData.length > 2_000_000) {
          return res.status(400).json({ error: 'Photo is too large after compression.' });
        }
        rawItems.push({ photoData, caption: itemCaption });
      }
    } else {
      const photoData = typeof body.photoData === 'string' ? body.photoData.trim() : '';
      if (!SAFE_DATA_IMAGE_RE.test(photoData)) {
        return res.status(400).json({ error: 'Invalid image format. Use JPEG, PNG, or WebP.' });
      }
      if (photoData.length > 2_000_000) {
        return res.status(400).json({ error: 'Photo is too large after compression.' });
      }
      rawItems.push({ photoData, caption: defaultCaption });
    }

    await withTransaction(async (tx) => {
      for (const item of rawItems) {
        await tx.insert(
          `INSERT INTO flock_photos (flock_id, photo_data, taken_date, age_days, caption)
           VALUES (?, ?, ?, ?, ?)`,
          [flockId, item.photoData, takenDate, ageDays, item.caption]
        );
      }
    });

    res.status(201).json(await getFarmStateSnapshot());
  } catch (err) {
    console.error('Failed to save flock photo:', err);
    res.status(500).json({ error: 'Failed to save flock photo' });
  }
});

app.delete('/api/flock-photos/:id', async (req, res) => {
  try {
    const id = toInt(req.params.id, 0);
    const db = await getDbExecutor();
    await db.run(`DELETE FROM flock_photos WHERE id = ?`, [id]);
    res.json(await getFarmStateSnapshot());
  } catch (err) {
    console.error('Failed to delete flock photo:', err);
    res.status(500).json({ error: 'Failed to delete flock photo' });
  }
});

// Live Farm Weather & Location Settings Routes (Open-Meteo, no API key required)
const WEATHER_LOCATION_KEY = 'farm_weather_location';
const DEFAULT_WEATHER_LOCATION: WeatherLocation = {
  name: 'Dhaka, Bangladesh',
  latitude: 23.8103,
  longitude: 90.4125,
};
const weatherCache = new Map<string, { expiresAt: number; data: WeatherForecastResponse }>();

function parseSavedWeatherLocation(raw: string | null): WeatherLocation {
  if (!raw) return DEFAULT_WEATHER_LOCATION;
  try {
    const parsed = JSON.parse(raw) as Partial<WeatherLocation>;
    const lat = Number(parsed.latitude);
    const lon = Number(parsed.longitude);
    const name = typeof parsed.name === 'string' ? parsed.name.trim().slice(0, 120) : '';
    if (
      name &&
      Number.isFinite(lat) &&
      Number.isFinite(lon) &&
      lat >= -90 &&
      lat <= 90 &&
      lon >= -180 &&
      lon <= 180
    ) {
      return { name, latitude: lat, longitude: lon };
    }
  } catch {
    // fallback to default location
  }
  return DEFAULT_WEATHER_LOCATION;
}

async function resolveReverseLocationName(lat: number, lon: number): Promise<string> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=10`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'AgroCirkle-FarmLedger/1.0' },
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) throw new Error('Reverse lookup failed');
    const json = (await res.json()) as {
      address?: {
        city?: string;
        town?: string;
        village?: string;
        county?: string;
        state_district?: string;
        state?: string;
        country?: string;
      };
      name?: string;
    };
    const addr = json.address;
    const locality =
      addr?.town ||
      addr?.city ||
      addr?.village ||
      addr?.county ||
      addr?.state_district ||
      json.name;
    const country = addr?.country;
    if (locality && country) return `${locality}, ${country}`.slice(0, 120);
    if (locality) return locality.slice(0, 120);
  } catch {
    // ignore reverse geocoding timeout/failure
  }
  return `GPS (${lat.toFixed(2)}, ${lon.toFixed(2)})`;
}

async function fetchOpenMeteoForecast(
  location: WeatherLocation,
  bypassCache = false
): Promise<WeatherForecastResponse> {
  const cacheKey = `${location.latitude.toFixed(2)},${location.longitude.toFixed(2)}`;
  const cached = weatherCache.get(cacheKey);
  if (!bypassCache && cached && cached.expiresAt > Date.now()) {
    return { ...cached.data, location };
  }

  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${location.latitude}&longitude=${location.longitude}` +
    `&current=temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,weather_code,is_day` +
    `&hourly=temperature_2m,relative_humidity_2m,precipitation_probability,weather_code` +
    `&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code` +
    `&timezone=auto&forecast_days=3`;

  const response = await fetch(url, { signal: AbortSignal.timeout(6500) });
  if (!response.ok) {
    throw new Error(`Weather service returned ${response.status}`);
  }
  const payload = (await response.json()) as {
    current?: {
      time?: string;
      temperature_2m?: number;
      relative_humidity_2m?: number;
      apparent_temperature?: number;
      wind_speed_10m?: number;
      weather_code?: number;
      is_day?: number;
    };
    hourly?: {
      time?: string[];
      temperature_2m?: number[];
      relative_humidity_2m?: number[];
      precipitation_probability?: number[];
      weather_code?: number[];
    };
    daily?: {
      time?: string[];
      temperature_2m_max?: number[];
      temperature_2m_min?: number[];
      precipitation_probability_max?: number[];
      weather_code?: number[];
    };
  };

  if (!payload.current) {
    throw new Error('Weather response missing current readings');
  }

  const currentIsoHour = typeof payload.current.time === 'string' ? payload.current.time.slice(0, 13) : '';
  const hourlyTimes = Array.isArray(payload.hourly?.time) ? payload.hourly!.time! : [];
  let startIdx = hourlyTimes.findIndex((t) => t.slice(0, 13) >= currentIsoHour);
  if (startIdx < 0) startIdx = 0;

  const hourly = [];
  for (let i = startIdx; i < hourlyTimes.length && hourly.length < 8; i += 3) {
    hourly.push({
      time: hourlyTimes[i],
      temperatureC: Math.round((Number(payload.hourly?.temperature_2m?.[i]) || 0) * 10) / 10,
      humidityPct: Math.max(
        0,
        Math.min(100, Math.round(Number(payload.hourly?.relative_humidity_2m?.[i]) || 0))
      ),
      precipitationProbPct: Math.max(
        0,
        Math.min(100, Math.round(Number(payload.hourly?.precipitation_probability?.[i]) || 0))
      ),
      weatherCode: Math.trunc(Number(payload.hourly?.weather_code?.[i]) || 0),
    });
  }

  const dates = Array.isArray(payload.daily?.time) ? payload.daily!.time! : [];
  const daily = dates.slice(0, 3).map((date, idx) => ({
    date,
    tempMaxC: Math.round((Number(payload.daily?.temperature_2m_max?.[idx]) || 0) * 10) / 10,
    tempMinC: Math.round((Number(payload.daily?.temperature_2m_min?.[idx]) || 0) * 10) / 10,
    precipitationProbPct: Math.max(
      0,
      Math.min(100, Math.round(Number(payload.daily?.precipitation_probability_max?.[idx]) || 0))
    ),
    weatherCode: Math.trunc(Number(payload.daily?.weather_code?.[idx]) || 0),
  }));

  const data: WeatherForecastResponse = {
    location,
    fetchedAt: new Date().toISOString(),
    current: {
      temperatureC: Math.round((Number(payload.current.temperature_2m) || 0) * 10) / 10,
      apparentTempC: Math.round((Number(payload.current.apparent_temperature) || 0) * 10) / 10,
      humidityPct: Math.max(
        0,
        Math.min(100, Math.round(Number(payload.current.relative_humidity_2m) || 0))
      ),
      windKmh: Math.round((Number(payload.current.wind_speed_10m) || 0) * 10) / 10,
      weatherCode: Math.trunc(Number(payload.current.weather_code) || 0),
      isDay: Number(payload.current.is_day ?? 1) === 1,
    },
    hourly,
    daily,
  };

  weatherCache.set(cacheKey, {
    expiresAt: Date.now() + 10 * 60 * 1000,
    data,
  });

  return data;
}

app.get('/api/weather', async (req, res) => {
  try {
    const rawSaved = await getAppSetting(WEATHER_LOCATION_KEY);
    const location = parseSavedWeatherLocation(rawSaved);
    const refresh = req.query.refresh === '1';
    const forecast = await fetchOpenMeteoForecast(location, refresh);
    res.json(forecast);
  } catch (err) {
    console.error('Failed to fetch weather forecast:', err);
    res.status(502).json({ error: 'Unable to fetch live weather right now.' });
  }
});

app.get('/api/weather/search', async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (q.length < 2) {
      return res.json({ results: [] });
    }
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
      q.slice(0, 80)
    )}&count=6&language=en&format=json`;
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) {
      return res.status(502).json({ error: 'Location search unavailable.' });
    }
    const json = (await response.json()) as {
      results?: Array<{
        name?: string;
        admin1?: string;
        country?: string;
        latitude?: number;
        longitude?: number;
      }>;
    };
    const results = (json.results ?? [])
      .filter((r) => typeof r.name === 'string' && Number.isFinite(r.latitude) && Number.isFinite(r.longitude))
      .map((r) => ({
        name: String(r.name),
        admin1: typeof r.admin1 === 'string' ? r.admin1 : '',
        country: typeof r.country === 'string' ? r.country : '',
        latitude: Number(r.latitude),
        longitude: Number(r.longitude),
      }));
    res.json({ results });
  } catch (err) {
    console.error('Failed to search weather locations:', err);
    res.status(502).json({ error: 'Location search failed.' });
  }
});

app.post('/api/weather/location', async (req, res) => {
  try {
    const body = req.body ?? {};
    const lat = Number(body.latitude);
    const lon = Number(body.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return res.status(400).json({ error: 'Valid latitude and longitude are required.' });
    }
    let name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
    if (!name || name === 'GPS') {
      name = await resolveReverseLocationName(lat, lon);
    }
    const location: WeatherLocation = {
      name,
      latitude: Math.round(lat * 10000) / 10000,
      longitude: Math.round(lon * 10000) / 10000,
    };
    await setAppSetting(WEATHER_LOCATION_KEY, JSON.stringify(location));
    const forecast = await fetchOpenMeteoForecast(location, true);
    res.json(forecast);
  } catch (err) {
    console.error('Failed to update farm weather location:', err);
    res.status(500).json({ error: 'Failed to save farm location' });
  }
});

// Sample Data & Backup Utilities
app.post('/api/demo-seed', async (_req, res) => {
  try {
    await seedDemoFarmData();
    res.json(await getFarmStateSnapshot());
  } catch (err) {
    console.error('Failed to seed demo data:', err);
    res.status(500).json({ error: 'Failed to seed sample data' });
  }
});

app.post('/api/reset-data', async (_req, res) => {
  try {
    await clearAllFarmData();
    res.json(await getFarmStateSnapshot());
  } catch (err) {
    console.error('Failed to reset data:', err);
    res.status(500).json({ error: 'Failed to reset farm data' });
  }
});

app.get('/api/export', async (_req, res) => {
  try {
    const snapshot = await getFarmStateSnapshot();
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="khamaar-ledger-backup.json"');
    res.send(JSON.stringify(snapshot, null, 2));
  } catch (err) {
    console.error('Failed to export data:', err);
    res.status(500).json({ error: 'Failed to export backup' });
  }
});

app.post('/api/restore', async (req, res) => {
  try {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ error: 'Invalid backup file format.' });
    }
    const hasExpectedKeys =
      Array.isArray(body.batches) ||
      Array.isArray(body.flocks) ||
      Array.isArray(body.eggLogs) ||
      Array.isArray(body.sales) ||
      Array.isArray(body.expenses) ||
      Array.isArray(body.feedRecipes) ||
      Array.isArray(body.flockPhotos);
    if (!hasExpectedKeys) {
      return res.status(400).json({ error: 'Backup JSON does not contain valid Agro-Cirkle data.' });
    }

    await restoreFarmDataFromBackup(body as Record<string, unknown>);
    res.json(await getFarmStateSnapshot());
  } catch (err) {
    console.error('Failed to restore backup:', err);
    res.status(500).json({ error: 'Failed to restore backup data' });
  }
});

export default app;
