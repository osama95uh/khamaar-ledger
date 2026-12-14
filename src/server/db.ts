import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import type {
  BuyerPayment,
  ChickSale,
  DailyEggLog,
  Expense,
  FarmStateSnapshot,
  FeedRecipe,
  FeedRecipeItem,
  Flock,
  FlockPhoto,
  IncubatorBatch,
} from '../types/farm.js';

const { Pool, types } = pg;

// Keep PostgreSQL DATE and TIMESTAMP values as plain ISO strings (matching SQLite)
types.setTypeParser(1082, (val: string) => val);
types.setTypeParser(1114, (val: string) => val);
types.setTypeParser(1184, (val: string) => val);

export const INCUBATOR_MAX_CAPACITY = 188;

export interface DbExecutor {
  all(sql: string, params?: unknown[]): Promise<Record<string, unknown>[]>;
  get(sql: string, params?: unknown[]): Promise<Record<string, unknown> | undefined>;
  run(sql: string, params?: unknown[]): Promise<void>;
  insert(sql: string, params?: unknown[]): Promise<number>;
}

interface SqliteDatabaseLike {
  pragma(sql: string): unknown;
  exec(sql: string): unknown;
  prepare(sql: string): {
    all(...params: unknown[]): unknown[];
    get(...params: unknown[]): unknown;
    run(...params: unknown[]): { lastInsertRowid: number | bigint };
  };
}

const globalDbState = globalThis as unknown as {
  __khamaarPgPool?: InstanceType<typeof Pool>;
  __khamaarSqlite?: SqliteDatabaseLike;
  __khamaarInitPromise?: Promise<void>;
};

const PG_ENV_KEYS = [
  'DATABASE_URL',
  'POSTGRES_URL',
  'SUPABASE_DB_URL',
  'POSTGRES_PRISMA_URL',
  'POSTGRES_URL_NON_POOLING',
] as const;

export function getPostgresConnectionString(): string {
  for (const key of PG_ENV_KEYS) {
    const val = process.env[key]?.trim() ?? '';
    if (val.startsWith('postgres://') || val.startsWith('postgresql://')) {
      return val;
    }
  }
  return '';
}

export function isPostgresEnabled(): boolean {
  return getPostgresConnectionString().length > 0;
}

function toPgPlaceholders(sql: string): string {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

function getPgPool(): InstanceType<typeof Pool> {
  if (!globalDbState.__khamaarPgPool) {
    const rawConnectionString = getPostgresConnectionString();
    let connectionString = rawConnectionString;
    let isLocal =
      rawConnectionString.includes('localhost') || rawConnectionString.includes('127.0.0.1');

    try {
      const parsed = new URL(rawConnectionString);
      isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
      if (!isLocal) {
        parsed.searchParams.delete('sslmode');
        parsed.searchParams.delete('uselibpqcompat');
        connectionString = parsed.toString();
      }
    } catch {
      // keep raw connection string if URL parsing fails
    }

    const pool = new Pool({
      connectionString,
      max: process.env.VERCEL ? 1 : 3,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 6000,
      keepAlive: true,
      ssl: isLocal ? false : { rejectUnauthorized: false },
    });
    pool.on('error', (err) => {
      console.error('PostgreSQL pool background error:', err.message);
    });
    globalDbState.__khamaarPgPool = pool;
  }
  return globalDbState.__khamaarPgPool;
}

async function getSqliteDb(): Promise<SqliteDatabaseLike> {
  if (process.env.VERCEL || process.env.VERCEL_ENV) {
    throw new Error(
      'PostgreSQL connection string missing on Vercel. Set POSTGRES_URL or DATABASE_URL from Supabase.'
    );
  }
  if (!globalDbState.__khamaarSqlite) {
    const { default: Database } = await import('better-sqlite3');
    const dataDir = path.resolve(process.cwd(), 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const dbPath = path.join(dataDir, 'khamaar.db');
    const sqlite = new Database(dbPath) as unknown as SqliteDatabaseLike;
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('foreign_keys = ON');
    globalDbState.__khamaarSqlite = sqlite;
  }
  return globalDbState.__khamaarSqlite;
}

function createPgExecutor(queryable: {
  query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}): DbExecutor {
  return {
    async all(sql, params = []) {
      const res = await queryable.query(toPgPlaceholders(sql), params);
      return res.rows;
    },
    async get(sql, params = []) {
      const res = await queryable.query(toPgPlaceholders(sql), params);
      return res.rows[0];
    },
    async run(sql, params = []) {
      await queryable.query(toPgPlaceholders(sql), params);
    },
    async insert(sql, params = []) {
      const withReturning = /\breturning\b/i.test(sql) ? sql : `${sql} RETURNING id`;
      const res = await queryable.query(toPgPlaceholders(withReturning), params);
      return Number(res.rows[0]?.id ?? 0);
    },
  };
}

function createSqliteExecutor(sqlite: SqliteDatabaseLike): DbExecutor {
  return {
    async all(sql, params = []) {
      return sqlite.prepare(sql).all(...params) as Record<string, unknown>[];
    },
    async get(sql, params = []) {
      return sqlite.prepare(sql).get(...params) as Record<string, unknown> | undefined;
    },
    async run(sql, params = []) {
      sqlite.prepare(sql).run(...params);
    },
    async insert(sql, params = []) {
      const res = sqlite.prepare(sql).run(...params);
      return Number(res.lastInsertRowid ?? 0);
    },
  };
}

export async function getDbExecutor(): Promise<DbExecutor> {
  await ensureDatabaseReady();
  if (isPostgresEnabled()) {
    return createPgExecutor(getPgPool());
  }
  const sqlite = await getSqliteDb();
  return createSqliteExecutor(sqlite);
}

export async function withTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
  await ensureDatabaseReady();
  if (isPostgresEnabled()) {
    const client = await getPgPool().connect();
    const tx = createPgExecutor(client);
    try {
      await client.query('BEGIN');
      const result = await fn(tx);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  const sqlite = await getSqliteDb();
  const tx = createSqliteExecutor(sqlite);
  sqlite.exec('BEGIN IMMEDIATE');
  try {
    const result = await fn(tx);
    sqlite.exec('COMMIT');
    return result;
  } catch (err) {
    sqlite.exec('ROLLBACK');
    throw err;
  }
}

async function initPostgresSchema(): Promise<void> {
  const pool = getPgPool();
  const check = await pool.query<{ ready: boolean }>(`
    SELECT (
      to_regclass('public.incubator_batches') IS NOT NULL AND
      to_regclass('public.flocks') IS NOT NULL AND
      to_regclass('public.daily_egg_logs') IS NOT NULL AND
      to_regclass('public.chick_sales') IS NOT NULL AND
      to_regclass('public.buyer_payments') IS NOT NULL AND
      to_regclass('public.expenses') IS NOT NULL AND
      to_regclass('public.app_settings') IS NOT NULL AND
      to_regclass('public.feed_recipes') IS NOT NULL AND
      to_regclass('public.flock_photos') IS NOT NULL
    ) AS ready
  `);
  if (check.rows[0]?.ready) {
    return;
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS incubator_batches (
      id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      batch_code TEXT NOT NULL,
      species TEXT NOT NULL DEFAULT 'chicken' CHECK (species IN ('chicken', 'duck', 'other')),
      incubation_days INTEGER NOT NULL DEFAULT 21,
      source_type TEXT NOT NULL DEFAULT 'purchased' CHECK (source_type IN ('own_flock', 'purchased')),
      source_flock_id BIGINT,
      eggs_set INTEGER NOT NULL CHECK (eggs_set > 0),
      set_date DATE NOT NULL,
      candling_day7_infertile INTEGER NOT NULL DEFAULT 0,
      candling_lockdown_dead INTEGER NOT NULL DEFAULT 0,
      hatched_chicks INTEGER NOT NULL DEFAULT 0,
      chicks_for_flock INTEGER NOT NULL DEFAULT 0,
      chicks_for_sale INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'incubating' CHECK (status IN ('incubating', 'hatched', 'cancelled')),
      notes TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS flocks (
      id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      name TEXT NOT NULL,
      species TEXT NOT NULL DEFAULT 'chicken' CHECK (species IN ('chicken', 'duck', 'sonali', 'other')),
      breed_label TEXT NOT NULL DEFAULT '',
      stage TEXT NOT NULL DEFAULT 'brooder' CHECK (stage IN ('brooder', 'grower', 'mother_flock')),
      female_count INTEGER NOT NULL DEFAULT 0,
      male_count INTEGER NOT NULL DEFAULT 0,
      mortality_count INTEGER NOT NULL DEFAULT 0,
      acquisition_type TEXT NOT NULL DEFAULT 'hatched' CHECK (acquisition_type IN ('hatched', 'purchased')),
      origin_batch_id BIGINT REFERENCES incubator_batches(id) ON DELETE SET NULL,
      start_date DATE NOT NULL,
      vaccine_notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'sold_out')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS daily_egg_logs (
      id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      flock_id BIGINT NOT NULL REFERENCES flocks(id) ON DELETE CASCADE,
      log_date DATE NOT NULL,
      total_eggs INTEGER NOT NULL DEFAULT 0,
      fertile_eggs INTEGER NOT NULL DEFAULT 0,
      cracked_eggs INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS chick_sales (
      id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      batch_id BIGINT REFERENCES incubator_batches(id) ON DELETE SET NULL,
      flock_id BIGINT REFERENCES flocks(id) ON DELETE SET NULL,
      buyer_name TEXT NOT NULL,
      buyer_phone TEXT NOT NULL DEFAULT '',
      item_type TEXT NOT NULL DEFAULT 'day_old_chick' CHECK (item_type IN ('day_old_chick', 'duckling', 'grown_bird', 'table_egg')),
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      unit_price NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
      total_amount NUMERIC(12, 2) NOT NULL CHECK (total_amount >= 0),
      paid_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
      sale_date DATE NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS buyer_payments (
      id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      sale_id BIGINT NOT NULL REFERENCES chick_sales(id) ON DELETE CASCADE,
      amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
      payment_date DATE NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      category TEXT NOT NULL CHECK (category IN ('feed', 'electricity', 'medicine', 'egg_purchase', 'bird_purchase', 'other')),
      amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
      expense_date DATE NOT NULL,
      batch_id BIGINT REFERENCES incubator_batches(id) ON DELETE SET NULL,
      flock_id BIGINT REFERENCES flocks(id) ON DELETE SET NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS feed_recipes (
      id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      items_json TEXT NOT NULL DEFAULT '[]',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS flock_photos (
      id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      flock_id BIGINT NOT NULL REFERENCES flocks(id) ON DELETE CASCADE,
      photo_data TEXT NOT NULL,
      taken_date DATE NOT NULL,
      age_days INTEGER NOT NULL DEFAULT 0,
      caption TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

async function initSqliteSchema(): Promise<void> {
  const sqlite = await getSqliteDb();
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS incubator_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_code TEXT NOT NULL,
      species TEXT NOT NULL DEFAULT 'chicken',
      incubation_days INTEGER NOT NULL DEFAULT 21,
      source_type TEXT NOT NULL DEFAULT 'purchased',
      source_flock_id INTEGER,
      eggs_set INTEGER NOT NULL,
      set_date TEXT NOT NULL,
      candling_day7_infertile INTEGER NOT NULL DEFAULT 0,
      candling_lockdown_dead INTEGER NOT NULL DEFAULT 0,
      hatched_chicks INTEGER NOT NULL DEFAULT 0,
      chicks_for_flock INTEGER NOT NULL DEFAULT 0,
      chicks_for_sale INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'incubating',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS flocks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      species TEXT NOT NULL DEFAULT 'chicken',
      breed_label TEXT NOT NULL DEFAULT '',
      stage TEXT NOT NULL DEFAULT 'brooder',
      female_count INTEGER NOT NULL DEFAULT 0,
      male_count INTEGER NOT NULL DEFAULT 0,
      mortality_count INTEGER NOT NULL DEFAULT 0,
      acquisition_type TEXT NOT NULL DEFAULT 'hatched',
      origin_batch_id INTEGER REFERENCES incubator_batches(id) ON DELETE SET NULL,
      start_date TEXT NOT NULL,
      vaccine_notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS daily_egg_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      flock_id INTEGER NOT NULL REFERENCES flocks(id) ON DELETE CASCADE,
      log_date TEXT NOT NULL,
      total_eggs INTEGER NOT NULL DEFAULT 0,
      fertile_eggs INTEGER NOT NULL DEFAULT 0,
      cracked_eggs INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS chick_sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_id INTEGER REFERENCES incubator_batches(id) ON DELETE SET NULL,
      flock_id INTEGER REFERENCES flocks(id) ON DELETE SET NULL,
      buyer_name TEXT NOT NULL,
      buyer_phone TEXT NOT NULL DEFAULT '',
      item_type TEXT NOT NULL DEFAULT 'day_old_chick',
      quantity INTEGER NOT NULL,
      unit_price REAL NOT NULL,
      total_amount REAL NOT NULL,
      paid_amount REAL NOT NULL DEFAULT 0,
      sale_date TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS buyer_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id INTEGER NOT NULL REFERENCES chick_sales(id) ON DELETE CASCADE,
      amount REAL NOT NULL,
      payment_date TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      amount REAL NOT NULL,
      expense_date TEXT NOT NULL,
      batch_id INTEGER REFERENCES incubator_batches(id) ON DELETE SET NULL,
      flock_id INTEGER REFERENCES flocks(id) ON DELETE SET NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS feed_recipes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      items_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS flock_photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      flock_id INTEGER NOT NULL REFERENCES flocks(id) ON DELETE CASCADE,
      photo_data TEXT NOT NULL,
      taken_date TEXT NOT NULL,
      age_days INTEGER NOT NULL DEFAULT 0,
      caption TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

export async function ensureDatabaseReady(): Promise<void> {
  if (!globalDbState.__khamaarInitPromise) {
    globalDbState.__khamaarInitPromise = (async () => {
      if (isPostgresEnabled()) {
        await initPostgresSchema();
      } else {
        await initSqliteSchema();
      }
    })().catch((err) => {
      globalDbState.__khamaarInitPromise = undefined;
      throw err;
    });
  }
  await globalDbState.__khamaarInitPromise;
}

function mapBatch(row: Record<string, unknown>): IncubatorBatch {
  return {
    id: Number(row.id),
    batchCode: String(row.batch_code),
    species: row.species as IncubatorBatch['species'],
    incubationDays: Number(row.incubation_days),
    sourceType: row.source_type as IncubatorBatch['sourceType'],
    sourceFlockId: row.source_flock_id != null ? Number(row.source_flock_id) : null,
    eggsSet: Number(row.eggs_set),
    setDate: String(row.set_date).slice(0, 10),
    candlingDay7Infertile: Number(row.candling_day7_infertile),
    candlingLockdownDead: Number(row.candling_lockdown_dead),
    hatchedChicks: Number(row.hatched_chicks),
    chicksForFlock: Number(row.chicks_for_flock),
    chicksForSale: Number(row.chicks_for_sale),
    status: row.status as IncubatorBatch['status'],
    notes: String(row.notes ?? ''),
    createdAt: String(row.created_at),
  };
}

function mapFlock(row: Record<string, unknown>): Flock {
  return {
    id: Number(row.id),
    name: String(row.name),
    species: row.species as Flock['species'],
    breedLabel: String(row.breed_label ?? ''),
    stage: row.stage as Flock['stage'],
    femaleCount: Number(row.female_count),
    maleCount: Number(row.male_count),
    mortalityCount: Number(row.mortality_count),
    acquisitionType: row.acquisition_type as Flock['acquisitionType'],
    originBatchId: row.origin_batch_id != null ? Number(row.origin_batch_id) : null,
    startDate: String(row.start_date).slice(0, 10),
    vaccineNotes: String(row.vaccine_notes ?? ''),
    status: row.status as Flock['status'],
    createdAt: String(row.created_at),
  };
}

function mapEggLog(row: Record<string, unknown>): DailyEggLog {
  return {
    id: Number(row.id),
    flockId: Number(row.flock_id),
    logDate: String(row.log_date).slice(0, 10),
    totalEggs: Number(row.total_eggs),
    fertileEggs: Number(row.fertile_eggs),
    crackedEggs: Number(row.cracked_eggs),
    notes: String(row.notes ?? ''),
    createdAt: String(row.created_at),
  };
}

function mapPayment(row: Record<string, unknown>): BuyerPayment {
  return {
    id: Number(row.id),
    saleId: Number(row.sale_id),
    amount: Number(row.amount),
    paymentDate: String(row.payment_date).slice(0, 10),
    note: String(row.note ?? ''),
    createdAt: String(row.created_at),
  };
}

function mapSale(row: Record<string, unknown>, payments: BuyerPayment[]): ChickSale {
  return {
    id: Number(row.id),
    batchId: row.batch_id != null ? Number(row.batch_id) : null,
    flockId: row.flock_id != null ? Number(row.flock_id) : null,
    buyerName: String(row.buyer_name),
    buyerPhone: String(row.buyer_phone ?? ''),
    itemType: row.item_type as ChickSale['itemType'],
    quantity: Number(row.quantity),
    unitPrice: Number(row.unit_price),
    totalAmount: Number(row.total_amount),
    paidAmount: Number(row.paid_amount),
    saleDate: String(row.sale_date).slice(0, 10),
    notes: String(row.notes ?? ''),
    createdAt: String(row.created_at),
    payments,
  };
}

function mapExpense(row: Record<string, unknown>): Expense {
  return {
    id: Number(row.id),
    category: row.category as Expense['category'],
    amount: Number(row.amount),
    expenseDate: String(row.expense_date).slice(0, 10),
    batchId: row.batch_id != null ? Number(row.batch_id) : null,
    flockId: row.flock_id != null ? Number(row.flock_id) : null,
    description: String(row.description ?? ''),
    createdAt: String(row.created_at),
  };
}

function parseFeedItems(raw: unknown): FeedRecipeItem[] {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item === 'object')
      .map((item) => {
        const rec = item as Record<string, unknown>;
        return {
          name: String(rec.name ?? '').slice(0, 80),
          quantityKg: Math.max(0, Number(rec.quantityKg) || 0),
          unitPricePerKg: Math.max(0, Number(rec.unitPricePerKg) || 0),
        };
      })
      .filter((item) => item.name.trim().length > 0 && item.quantityKg > 0);
  } catch {
    return [];
  }
}

function mapFeedRecipe(row: Record<string, unknown>): FeedRecipe {
  return {
    id: Number(row.id),
    name: String(row.name ?? ''),
    notes: String(row.notes ?? ''),
    items: parseFeedItems(row.items_json),
    createdAt: String(row.created_at),
  };
}

function mapFlockPhoto(row: Record<string, unknown>): FlockPhoto {
  return {
    id: Number(row.id),
    flockId: Number(row.flock_id),
    photoData: String(row.photo_data ?? ''),
    takenDate: String(row.taken_date).slice(0, 10),
    ageDays: Math.max(0, Number(row.age_days) || 0),
    caption: String(row.caption ?? ''),
    createdAt: String(row.created_at),
  };
}

export async function getActiveIncubatorEggs(): Promise<number> {
  const db = await getDbExecutor();
  const row = await db.get(
    `SELECT COALESCE(SUM(eggs_set), 0) AS total FROM incubator_batches WHERE status = 'incubating'`
  );
  return Number(row?.total ?? 0);
}

export async function getFarmStateSnapshot(): Promise<FarmStateSnapshot> {
  const db = await getDbExecutor();
  const [
    batchRows,
    flockRows,
    eggLogRows,
    saleRows,
    paymentRows,
    expenseRows,
    feedRecipeRows,
    flockPhotoRows,
  ] = await Promise.all([
    db.all(`SELECT * FROM incubator_batches ORDER BY set_date DESC, id DESC`),
    db.all(
      `SELECT * FROM flocks ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END, start_date DESC, id DESC`
    ),
    db.all(`SELECT * FROM daily_egg_logs ORDER BY log_date DESC, id DESC`),
    db.all(`SELECT * FROM chick_sales ORDER BY sale_date DESC, id DESC`),
    db.all(`SELECT * FROM buyer_payments ORDER BY payment_date DESC, id DESC`),
    db.all(`SELECT * FROM expenses ORDER BY expense_date DESC, id DESC`),
    db.all(`SELECT * FROM feed_recipes ORDER BY id DESC`),
    db.all(`SELECT * FROM flock_photos ORDER BY taken_date DESC, id DESC`),
  ]);

  const paymentsBySale = new Map<number, BuyerPayment[]>();
  for (const row of paymentRows) {
    const p = mapPayment(row);
    const list = paymentsBySale.get(p.saleId) ?? [];
    list.push(p);
    paymentsBySale.set(p.saleId, list);
  }

  const batches = batchRows.map(mapBatch);
  const activeEggsInIncubator = batches
    .filter((b) => b.status === 'incubating')
    .reduce((sum, b) => sum + b.eggsSet, 0);

  return {
    incubatorCapacity: INCUBATOR_MAX_CAPACITY,
    activeEggsInIncubator,
    remainingIncubatorSlots: Math.max(0, INCUBATOR_MAX_CAPACITY - activeEggsInIncubator),
    batches,
    flocks: flockRows.map(mapFlock),
    eggLogs: eggLogRows.map(mapEggLog),
    sales: saleRows.map((row) => mapSale(row, paymentsBySale.get(Number(row.id)) ?? [])),
    expenses: expenseRows.map(mapExpense),
    feedRecipes: feedRecipeRows.map(mapFeedRecipe),
    flockPhotos: flockPhotoRows.map(mapFlockPhoto),
  };
}

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export async function seedDemoFarmData(): Promise<void> {
  await withTransaction(async (tx) => {
    await tx.run(`DELETE FROM flock_photos`);
    await tx.run(`DELETE FROM feed_recipes`);
    await tx.run(`DELETE FROM buyer_payments`);
    await tx.run(`DELETE FROM chick_sales`);
    await tx.run(`DELETE FROM daily_egg_logs`);
    await tx.run(`DELETE FROM expenses`);
    await tx.run(`DELETE FROM flocks`);
    await tx.run(`DELETE FROM incubator_batches`);

    const batch1Id = await tx.insert(
      `INSERT INTO incubator_batches
        (batch_code, species, incubation_days, source_type, source_flock_id, eggs_set, set_date, candling_day7_infertile, candling_lockdown_dead, hatched_chicks, chicks_for_flock, chicks_for_sale, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'BATCH-01',
        'chicken',
        21,
        'purchased',
        null,
        150,
        isoDaysAgo(175),
        14,
        8,
        122,
        52,
        70,
        'hatched',
        'প্রথম ব্যাচ — ৫২টি বাচ্চা মাদার মুরগি করার জন্য রাখা হয়েছে',
      ]
    );

    const motherFlockId = await tx.insert(
      `INSERT INTO flocks
        (name, species, breed_label, stage, female_count, male_count, mortality_count, acquisition_type, origin_batch_id, start_date, vaccine_notes, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'মাদার ফ্লক-১ (দেশি)',
        'chicken',
        'উন্নত দেশি',
        'mother_flock',
        42,
        6,
        4,
        'hatched',
        batch1Id,
        isoDaysAgo(154),
        'BCRDV, RDV, Fowl Pox সম্পন্ন',
        'active',
      ]
    );

    const duckFlockId = await tx.insert(
      `INSERT INTO flocks
        (name, species, breed_label, stage, female_count, male_count, mortality_count, acquisition_type, origin_batch_id, start_date, vaccine_notes, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'হাঁসের ফ্লক-১ (খাকি ক্যাম্পবেল)',
        'duck',
        'Khaki Campbell',
        'mother_flock',
        18,
        4,
        0,
        'purchased',
        null,
        isoDaysAgo(90),
        'ডাক প্লেগ ভ্যাকসিন দেওয়া হয়েছে',
        'active',
      ]
    );

    const batch2Id = await tx.insert(
      `INSERT INTO incubator_batches
        (batch_code, species, incubation_days, source_type, source_flock_id, eggs_set, set_date, candling_day7_infertile, candling_lockdown_dead, hatched_chicks, chicks_for_flock, chicks_for_sale, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'BATCH-02',
        'chicken',
        21,
        'own_flock',
        motherFlockId,
        160,
        isoDaysAgo(32),
        12,
        6,
        136,
        20,
        116,
        'hatched',
        'নিজস্ব মাদার মুরগির ডিম থেকে ফোটানো প্রথম বাণিজ্যিক ব্যাচ',
      ]
    );

    await tx.insert(
      `INSERT INTO flocks
        (name, species, breed_label, stage, female_count, male_count, mortality_count, acquisition_type, origin_batch_id, start_date, vaccine_notes, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'গ্রোয়ার ফ্লক-২ (নতুন ব্যাচ)',
        'chicken',
        'দেশি',
        'brooder',
        16,
        4,
        0,
        'hatched',
        batch2Id,
        isoDaysAgo(11),
        'BCRDV ১ম ডোজ সম্পন্ন',
        'active',
      ]
    );

    const batch3Id = await tx.insert(
      `INSERT INTO incubator_batches
        (batch_code, species, incubation_days, source_type, source_flock_id, eggs_set, set_date, candling_day7_infertile, candling_lockdown_dead, hatched_chicks, chicks_for_flock, chicks_for_sale, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'BATCH-03',
        'chicken',
        21,
        'own_flock',
        motherFlockId,
        96,
        isoDaysAgo(10),
        7,
        0,
        0,
        0,
        0,
        'incubating',
        'সপ্তম দিনের ক্যান্ডলিংয়ে ৭টি অনুর্বর ডিম বাদ',
      ]
    );

    await tx.insert(
      `INSERT INTO incubator_batches
        (batch_code, species, incubation_days, source_type, source_flock_id, eggs_set, set_date, candling_day7_infertile, candling_lockdown_dead, hatched_chicks, chicks_for_flock, chicks_for_sale, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'BATCH-04',
        'duck',
        28,
        'own_flock',
        duckFlockId,
        48,
        isoDaysAgo(4),
        0,
        0,
        0,
        0,
        0,
        'incubating',
        'হাঁসের ডিম — ২৮ দিনের সাইকেল, নিয়মিত স্প্রে চলছে',
      ]
    );

    const chickenCounts = [28, 30, 29, 32, 31, 33, 31];
    const duckCounts = [12, 13, 12, 14, 13, 14, 15];
    for (let i = 6; i >= 0; i--) {
      const totalC = chickenCounts[6 - i];
      const crackedC = i % 3 === 0 ? 1 : 0;
      await tx.insert(
        `INSERT INTO daily_egg_logs (flock_id, log_date, total_eggs, fertile_eggs, cracked_eggs, notes) VALUES (?, ?, ?, ?, ?, ?)`,
        [motherFlockId, isoDaysAgo(i), totalC, totalC - crackedC - 2, crackedC, i === 0 ? 'সকালের সংগ্রহ' : '']
      );
      const totalD = duckCounts[6 - i];
      await tx.insert(
        `INSERT INTO daily_egg_logs (flock_id, log_date, total_eggs, fertile_eggs, cracked_eggs, notes) VALUES (?, ?, ?, ?, ?, ?)`,
        [duckFlockId, isoDaysAgo(i), totalD, totalD - 1, 0, '']
      );
    }

    const sale1Id = await tx.insert(
      `INSERT INTO chick_sales (batch_id, flock_id, buyer_name, buyer_phone, item_type, quantity, unit_price, total_amount, paid_amount, sale_date, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        batch2Id,
        null,
        'মোঃ করিম মিয়া',
        '01712-445566',
        'day_old_chick',
        60,
        55,
        3300,
        2000,
        isoDaysAgo(9),
        '১ দিন বয়সী বাচ্চা বিক্রি (১৩০০ টাকা বাকি)',
      ]
    );

    await tx.insert(
      `INSERT INTO buyer_payments (sale_id, amount, payment_date, note) VALUES (?, ?, ?, ?)`,
      [sale1Id, 2000, isoDaysAgo(9), 'নগদ অগ্রিম']
    );

    const sale2Id = await tx.insert(
      `INSERT INTO chick_sales (batch_id, flock_id, buyer_name, buyer_phone, item_type, quantity, unit_price, total_amount, paid_amount, sale_date, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        batch2Id,
        null,
        'রফিকুল পোল্ট্রি হাউস',
        '01819-887766',
        'day_old_chick',
        56,
        55,
        3080,
        3080,
        isoDaysAgo(8),
        'সম্পূর্ণ নগদ পরিশোধ',
      ]
    );

    await tx.insert(
      `INSERT INTO buyer_payments (sale_id, amount, payment_date, note) VALUES (?, ?, ?, ?)`,
      [sale2Id, 3080, isoDaysAgo(8), 'সম্পূর্ণ পরিশোধ']
    );

    const sale3Id = await tx.insert(
      `INSERT INTO chick_sales (batch_id, flock_id, buyer_name, buyer_phone, item_type, quantity, unit_price, total_amount, paid_amount, sale_date, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        null,
        motherFlockId,
        'সালমা খাতুন',
        '01911-332211',
        'table_egg',
        90,
        14,
        1260,
        760,
        isoDaysAgo(2),
        'বাজারে খাবার ডিম বিক্রি (৫০০ টাকা বাকি)',
      ]
    );

    await tx.insert(
      `INSERT INTO buyer_payments (sale_id, amount, payment_date, note) VALUES (?, ?, ?, ?)`,
      [sale3Id, 760, isoDaysAgo(2), 'নগদ জমা']
    );

    const expenseSql = `INSERT INTO expenses (category, amount, expense_date, batch_id, flock_id, description) VALUES (?, ?, ?, ?, ?, ?)`;
    await tx.insert(expenseSql, ['egg_purchase', 1950, isoDaysAgo(175), batch1Id, null, 'BATCH-01 এর জন্য ১৫০টি হ্যাচিং ডিম ক্রয়']);
    await tx.insert(expenseSql, ['electricity', 580, isoDaysAgo(154), batch1Id, null, 'BATCH-01 ইনকিউবেটর ও ব্রুডার বিদ্যুৎ']);
    await tx.insert(expenseSql, ['feed', 2400, isoDaysAgo(18), null, motherFlockId, 'লেয়ার ফিড ১ বস্তা (৫০ কেজি)']);
    await tx.insert(expenseSql, ['feed', 1350, isoDaysAgo(10), null, duckFlockId, 'হাঁসের খাবার ও শামুক গুঁড়া']);
    await tx.insert(expenseSql, ['egg_purchase', 1100, isoDaysAgo(32), batch2Id, null, 'BATCH-02 হ্যাচিং প্যাকেজিং ও ডিম']);
    await tx.insert(expenseSql, ['feed', 950, isoDaysAgo(20), batch2Id, null, 'BATCH-02 বাচ্চার স্টার্টার ফিড']);
    await tx.insert(expenseSql, ['electricity', 650, isoDaysAgo(11), batch2Id, null, 'BATCH-02 ইনকিউবেটর ও ব্রুডার বিদ্যুৎ বিল']);
    await tx.insert(expenseSql, ['electricity', 480, isoDaysAgo(6), batch3Id, null, 'BATCH-03 চলমান ইনকিউবেটর বিদ্যুৎ বিল']);
    await tx.insert(expenseSql, ['medicine', 420, isoDaysAgo(5), batch2Id, null, 'BCRDV ভ্যাকসিন ও ভিটামিন AD3E']);
  });
}

export async function clearAllFarmData(): Promise<void> {
  await withTransaction(async (tx) => {
    await tx.run(`DELETE FROM flock_photos`);
    await tx.run(`DELETE FROM feed_recipes`);
    await tx.run(`DELETE FROM buyer_payments`);
    await tx.run(`DELETE FROM chick_sales`);
    await tx.run(`DELETE FROM daily_egg_logs`);
    await tx.run(`DELETE FROM expenses`);
    await tx.run(`DELETE FROM flocks`);
    await tx.run(`DELETE FROM incubator_batches`);
  });
}

function safeInt(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function safeNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : fallback;
}

function safeDate(val: unknown, fallback: string): string {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}/.test(val) ? val.slice(0, 10) : fallback;
}

export async function restoreFarmDataFromBackup(payload: Record<string, unknown>): Promise<void> {
  const batches = Array.isArray(payload.batches) ? (payload.batches as Record<string, unknown>[]) : [];
  const flocks = Array.isArray(payload.flocks) ? (payload.flocks as Record<string, unknown>[]) : [];
  const eggLogs = Array.isArray(payload.eggLogs) ? (payload.eggLogs as Record<string, unknown>[]) : [];
  const sales = Array.isArray(payload.sales) ? (payload.sales as Record<string, unknown>[]) : [];
  const expenses = Array.isArray(payload.expenses) ? (payload.expenses as Record<string, unknown>[]) : [];
  const feedRecipes = Array.isArray(payload.feedRecipes)
    ? (payload.feedRecipes as Record<string, unknown>[])
    : [];
  const flockPhotos = Array.isArray(payload.flockPhotos)
    ? (payload.flockPhotos as Record<string, unknown>[])
    : [];

  const today = isoDaysAgo(0);

  await withTransaction(async (tx) => {
    await tx.run(`DELETE FROM flock_photos`);
    await tx.run(`DELETE FROM feed_recipes`);
    await tx.run(`DELETE FROM buyer_payments`);
    await tx.run(`DELETE FROM chick_sales`);
    await tx.run(`DELETE FROM daily_egg_logs`);
    await tx.run(`DELETE FROM expenses`);
    await tx.run(`DELETE FROM flocks`);
    await tx.run(`DELETE FROM incubator_batches`);

    const batchIdMap = new Map<number, number>();
    const pendingBatchSourceFlocks: { newBatchId: number; oldSourceFlockId: number }[] = [];

    for (const b of batches) {
      const oldId = safeInt(b.id, 0);
      const species = ['chicken', 'duck', 'other'].includes(String(b.species))
        ? String(b.species)
        : 'chicken';
      const sourceType = b.sourceType === 'own_flock' ? 'own_flock' : 'purchased';
      const status = ['incubating', 'hatched', 'cancelled'].includes(String(b.status))
        ? String(b.status)
        : 'incubating';
      const eggsSet = Math.max(1, safeInt(b.eggsSet, 1));
      const incubationDays = Math.max(10, Math.min(45, safeInt(b.incubationDays, species === 'duck' ? 28 : 21)));
      const batchCode =
        typeof b.batchCode === 'string' && b.batchCode.trim()
          ? b.batchCode.trim().slice(0, 40)
          : `BATCH-${Date.now().toString().slice(-4)}`;

      const newId = await tx.insert(
        `INSERT INTO incubator_batches
          (batch_code, species, incubation_days, source_type, source_flock_id, eggs_set, set_date, candling_day7_infertile, candling_lockdown_dead, hatched_chicks, chicks_for_flock, chicks_for_sale, status, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          batchCode,
          species,
          incubationDays,
          sourceType,
          null,
          eggsSet,
          safeDate(b.setDate, today),
          Math.max(0, safeInt(b.candlingDay7Infertile, 0)),
          Math.max(0, safeInt(b.candlingLockdownDead, 0)),
          Math.max(0, safeInt(b.hatchedChicks, 0)),
          Math.max(0, safeInt(b.chicksForFlock, 0)),
          Math.max(0, safeInt(b.chicksForSale, 0)),
          status,
          typeof b.notes === 'string' ? b.notes.slice(0, 500) : '',
        ]
      );

      if (oldId > 0) batchIdMap.set(oldId, newId);
      const oldSourceFlockId = safeInt(b.sourceFlockId, 0);
      if (oldSourceFlockId > 0) {
        pendingBatchSourceFlocks.push({ newBatchId: newId, oldSourceFlockId });
      }
    }

    const flockIdMap = new Map<number, number>();
    for (const f of flocks) {
      const oldId = safeInt(f.id, 0);
      const name = typeof f.name === 'string' && f.name.trim() ? f.name.trim().slice(0, 80) : 'Flock';
      const species = ['chicken', 'duck', 'sonali', 'other'].includes(String(f.species))
        ? String(f.species)
        : 'chicken';
      const stage = ['brooder', 'grower', 'mother_flock'].includes(String(f.stage))
        ? String(f.stage)
        : 'brooder';
      const acquisitionType = f.acquisitionType === 'purchased' ? 'purchased' : 'hatched';
      const status = f.status === 'sold_out' ? 'sold_out' : 'active';
      const oldOriginBatchId = safeInt(f.originBatchId, 0);
      const originBatchId = oldOriginBatchId > 0 ? (batchIdMap.get(oldOriginBatchId) ?? null) : null;

      const newFlockId = await tx.insert(
        `INSERT INTO flocks
          (name, species, breed_label, stage, female_count, male_count, mortality_count, acquisition_type, origin_batch_id, start_date, vaccine_notes, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          name,
          species,
          typeof f.breedLabel === 'string' ? f.breedLabel.slice(0, 60) : '',
          stage,
          Math.max(0, safeInt(f.femaleCount, 0)),
          Math.max(0, safeInt(f.maleCount, 0)),
          Math.max(0, safeInt(f.mortalityCount, 0)),
          acquisitionType,
          originBatchId,
          safeDate(f.startDate, today),
          typeof f.vaccineNotes === 'string' ? f.vaccineNotes.slice(0, 400) : '',
          status,
        ]
      );

      if (oldId > 0) flockIdMap.set(oldId, newFlockId);
    }

    for (const pending of pendingBatchSourceFlocks) {
      const mappedFlockId = flockIdMap.get(pending.oldSourceFlockId);
      if (mappedFlockId) {
        await tx.run(`UPDATE incubator_batches SET source_flock_id = ? WHERE id = ?`, [
          mappedFlockId,
          pending.newBatchId,
        ]);
      }
    }

    for (const log of eggLogs) {
      const mappedFlockId = flockIdMap.get(safeInt(log.flockId, 0));
      if (!mappedFlockId) continue;
      const totalEggs = Math.max(0, safeInt(log.totalEggs, 0));
      if (totalEggs <= 0) continue;
      const crackedEggs = Math.max(0, Math.min(totalEggs, safeInt(log.crackedEggs, 0)));
      const fertileEggs = Math.max(
        0,
        Math.min(totalEggs - crackedEggs, safeInt(log.fertileEggs, totalEggs - crackedEggs))
      );

      await tx.insert(
        `INSERT INTO daily_egg_logs (flock_id, log_date, total_eggs, fertile_eggs, cracked_eggs, notes)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          mappedFlockId,
          safeDate(log.logDate, today),
          totalEggs,
          fertileEggs,
          crackedEggs,
          typeof log.notes === 'string' ? log.notes.slice(0, 300) : '',
        ]
      );
    }

    for (const sale of sales) {
      const buyerName =
        typeof sale.buyerName === 'string' && sale.buyerName.trim()
          ? sale.buyerName.trim().slice(0, 80)
          : 'Buyer';
      const itemType = ['day_old_chick', 'duckling', 'grown_bird', 'table_egg'].includes(
        String(sale.itemType)
      )
        ? String(sale.itemType)
        : 'day_old_chick';
      const quantity = Math.max(1, safeInt(sale.quantity, 1));
      const unitPrice = Math.max(0, safeNum(sale.unitPrice, 0));
      const totalAmount = Math.max(0, safeNum(sale.totalAmount, quantity * unitPrice));
      const paidAmount = Math.max(0, Math.min(totalAmount, safeNum(sale.paidAmount, 0)));
      const oldBatchId = safeInt(sale.batchId, 0);
      const oldFlockId = safeInt(sale.flockId, 0);

      const newSaleId = await tx.insert(
        `INSERT INTO chick_sales
          (batch_id, flock_id, buyer_name, buyer_phone, item_type, quantity, unit_price, total_amount, paid_amount, sale_date, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          oldBatchId > 0 ? (batchIdMap.get(oldBatchId) ?? null) : null,
          oldFlockId > 0 ? (flockIdMap.get(oldFlockId) ?? null) : null,
          buyerName,
          typeof sale.buyerPhone === 'string' ? sale.buyerPhone.slice(0, 30) : '',
          itemType,
          quantity,
          unitPrice,
          totalAmount,
          paidAmount,
          safeDate(sale.saleDate, today),
          typeof sale.notes === 'string' ? sale.notes.slice(0, 400) : '',
        ]
      );

      const payments = Array.isArray(sale.payments) ? (sale.payments as Record<string, unknown>[]) : [];
      for (const p of payments) {
        const amt = Math.max(0, safeNum(p.amount, 0));
        if (amt <= 0) continue;
        await tx.insert(
          `INSERT INTO buyer_payments (sale_id, amount, payment_date, note) VALUES (?, ?, ?, ?)`,
          [
            newSaleId,
            amt,
            safeDate(p.paymentDate, today),
            typeof p.note === 'string' ? p.note.slice(0, 300) : '',
          ]
        );
      }
    }

    for (const exp of expenses) {
      const category = [
        'feed',
        'electricity',
        'medicine',
        'egg_purchase',
        'bird_purchase',
        'other',
      ].includes(String(exp.category))
        ? String(exp.category)
        : 'other';
      const amount = Math.max(0, safeNum(exp.amount, 0));
      const oldBatchId = safeInt(exp.batchId, 0);
      const oldFlockId = safeInt(exp.flockId, 0);

      await tx.insert(
        `INSERT INTO expenses (category, amount, expense_date, batch_id, flock_id, description)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          category,
          amount,
          safeDate(exp.expenseDate, today),
          oldBatchId > 0 ? (batchIdMap.get(oldBatchId) ?? null) : null,
          oldFlockId > 0 ? (flockIdMap.get(oldFlockId) ?? null) : null,
          typeof exp.description === 'string' ? exp.description.slice(0, 400) : '',
        ]
      );
    }

    for (const recipe of feedRecipes) {
      const recipeName =
        typeof recipe.name === 'string' && recipe.name.trim()
          ? recipe.name.trim().slice(0, 80)
          : 'Feed Mix';
      const items = parseFeedItems(recipe.items);
      if (items.length === 0) continue;
      await tx.insert(
        `INSERT INTO feed_recipes (name, notes, items_json) VALUES (?, ?, ?)`,
        [
          recipeName,
          typeof recipe.notes === 'string' ? recipe.notes.slice(0, 300) : '',
          JSON.stringify(items),
        ]
      );
    }

    for (const photo of flockPhotos) {
      const mappedFlockId = flockIdMap.get(safeInt(photo.flockId, 0));
      if (!mappedFlockId) continue;
      const rawData = typeof photo.photoData === 'string' ? photo.photoData.trim() : '';
      if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(rawData)) {
        continue;
      }
      if (rawData.length > 2_000_000) continue;
      await tx.insert(
        `INSERT INTO flock_photos (flock_id, photo_data, taken_date, age_days, caption)
         VALUES (?, ?, ?, ?, ?)`,
        [
          mappedFlockId,
          rawData,
          safeDate(photo.takenDate, today),
          Math.max(0, safeInt(photo.ageDays, 0)),
          typeof photo.caption === 'string' ? photo.caption.slice(0, 240) : '',
        ]
      );
    }
  });
}

export async function getAppSetting(key: string): Promise<string | null> {
  const db = await getDbExecutor();
  const row = await db.get(`SELECT value FROM app_settings WHERE key = ?`, [key]);
  return row && row.value != null ? String(row.value) : null;
}

export async function setAppSetting(key: string, value: string): Promise<void> {
  const db = await getDbExecutor();
  await db.run(
    `INSERT INTO app_settings (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [key, value]
  );
}

export async function deleteAppSetting(key: string): Promise<void> {
  const db = await getDbExecutor();
  await db.run(`DELETE FROM app_settings WHERE key = ?`, [key]);
}

