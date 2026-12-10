import express from 'express';
import {
  clearAllFarmData,
  ensureDatabaseReady,
  getActiveIncubatorEggs,
  getDbExecutor,
  getFarmStateSnapshot,
  INCUBATOR_MAX_CAPACITY,
  isPostgresEnabled,
  restoreFarmDataFromBackup,
  seedDemoFarmData,
  withTransaction,
} from './db';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '5mb' }));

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

app.use('/api', async (_req, res, next) => {
  try {
    await ensureDatabaseReady();
    next();
  } catch (err) {
    console.error('Database initialization error:', err);
    res.status(500).json({
      error: 'Database connection failed. Verify DATABASE_URL uses the Supabase Pooler URI.',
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
    res.status(500).json({ ok: false, error: 'Database health check failed' });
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
    const status = ['active', 'sold_out'].includes(body.status) ? body.status : String(existing.status);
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

    const addMortalityFemale = Math.max(0, toInt(body.addMortalityFemale, 0));
    const addMortalityMale = Math.max(0, toInt(body.addMortalityMale, 0));
    if (addMortalityFemale > 0 || addMortalityMale > 0) {
      const lostF = Math.min(femaleCount, addMortalityFemale);
      const lostM = Math.min(maleCount, addMortalityMale);
      femaleCount -= lostF;
      maleCount -= lostM;
      mortalityCount += lostF + lostM;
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
    const db = await getDbExecutor();
    await db.run(`DELETE FROM chick_sales WHERE id = ?`, [id]);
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
      Array.isArray(body.expenses);
    if (!hasExpectedKeys) {
      return res.status(400).json({ error: 'Backup JSON does not contain valid Khamaar Ledger data.' });
    }

    await restoreFarmDataFromBackup(body as Record<string, unknown>);
    res.json(await getFarmStateSnapshot());
  } catch (err) {
    console.error('Failed to restore backup:', err);
    res.status(500).json({ error: 'Failed to restore backup data' });
  }
});

export default app;
