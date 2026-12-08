import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { Pool, PoolClient } from 'pg';

const RAW_DB_URL = process.env.DATABASE_URL || '';
export const IS_POSTGRES = /^postgres(ql)?:\/\//i.test(RAW_DB_URL);

let pgPool: Pool | null = null;
let sqliteDb: Database.Database | null = null;
let initializedPromise: Promise<void> | null = null;

function getPgPool(): Pool {
  if (!pgPool) {
    pgPool = new Pool({
      connectionString: RAW_DB_URL,
      ssl: RAW_DB_URL.includes('localhost') || RAW_DB_URL.includes('127.0.0.1') ? false : { rejectUnauthorized: false },
      max: 10,
      idleTimeoutMillis: 30000,
    });
  }
  return pgPool;
}

function getSqliteDb(): Database.Database {
  if (!sqliteDb) {
    const baseDir = process.env.VERCEL ? '/tmp' : process.cwd();
    const dataDir = path.resolve(baseDir, 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const dbPath = path.join(dataDir, 'engineguard.db');
    sqliteDb = new Database(dbPath);
    sqliteDb.pragma('journal_mode = WAL');
    sqliteDb.pragma('foreign_keys = ON');
  }
  return sqliteDb;
}

function toPgPlaceholders(sql: string): string {
  let idx = 0;
  return sql.replace(/\?/g, () => `$${++idx}`);
}

export interface DbSession {
  all<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  get<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | undefined>;
  run(sql: string, params?: unknown[]): Promise<{ lastInsertRowid: number; changes: number }>;
}

function createPgSession(executor: Pool | PoolClient): DbSession {
  return {
    async all<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      const res = await executor.query(toPgPlaceholders(sql), params);
      return res.rows as T[];
    },
    async get<T>(sql: string, params: unknown[] = []): Promise<T | undefined> {
      const res = await executor.query(toPgPlaceholders(sql), params);
      return (res.rows[0] as T | undefined) ?? undefined;
    },
    async run(sql: string, params: unknown[] = []): Promise<{ lastInsertRowid: number; changes: number }> {
      const trimmed = sql.trim();
      const isInsert = /^insert\s+into/i.test(trimmed);
      const hasReturning = /\breturning\b/i.test(trimmed);
      const finalSql = isInsert && !hasReturning ? `${trimmed} RETURNING id` : trimmed;
      const res = await executor.query(toPgPlaceholders(finalSql), params);
      const insertedId = isInsert && res.rows[0]?.id ? Number(res.rows[0].id) : 0;
      return { lastInsertRowid: insertedId, changes: res.rowCount ?? 0 };
    },
  };
}

function createSqliteSession(db: Database.Database): DbSession {
  return {
    async all<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      return db.prepare(sql).all(...params) as T[];
    },
    async get<T>(sql: string, params: unknown[] = []): Promise<T | undefined> {
      return db.prepare(sql).get(...params) as T | undefined;
    },
    async run(sql: string, params: unknown[] = []): Promise<{ lastInsertRowid: number; changes: number }> {
      const res = db.prepare(sql).run(...params);
      return { lastInsertRowid: Number(res.lastInsertRowid), changes: res.changes };
    },
  };
}

export const dbClient: DbSession = {
  all<T>(sql: string, params: unknown[] = []) {
    if (IS_POSTGRES) return createPgSession(getPgPool()).all<T>(sql, params);
    return createSqliteSession(getSqliteDb()).all<T>(sql, params);
  },
  get<T>(sql: string, params: unknown[] = []) {
    if (IS_POSTGRES) return createPgSession(getPgPool()).get<T>(sql, params);
    return createSqliteSession(getSqliteDb()).get<T>(sql, params);
  },
  run(sql: string, params: unknown[] = []) {
    if (IS_POSTGRES) return createPgSession(getPgPool()).run(sql, params);
    return createSqliteSession(getSqliteDb()).run(sql, params);
  },
};

export async function withTransaction<T>(fn: (tx: DbSession) => Promise<T>): Promise<T> {
  if (IS_POSTGRES) {
    const client = await getPgPool().connect();
    try {
      await client.query('BEGIN');
      const result = await fn(createPgSession(client));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } else {
    const db = getSqliteDb();
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = await fn(createSqliteSession(db));
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}

export async function bulkInsertReadings(
  tx: DbSession,
  rows: Array<{
    engineId: number;
    operationalCycle: number;
    opSetting1: number;
    opSetting2: number;
    opSetting3: number;
    sensors: number[];
    cycleTimestamp: string;
  }>
): Promise<void> {
  if (rows.length === 0) return;

  if (IS_POSTGRES) {
    const batchSize = 180;
    for (let i = 0; i < rows.length; i += batchSize) {
      const batch = rows.slice(i, i + batchSize);
      const valuesSql: string[] = [];
      const params: unknown[] = [];
      let pIdx = 1;
      for (const r of batch) {
        const placeholders: string[] = [];
        const rowValues: unknown[] = [
          r.engineId,
          r.operationalCycle,
          r.opSetting1,
          r.opSetting2,
          r.opSetting3,
          ...r.sensors,
          r.cycleTimestamp,
        ];
        for (const v of rowValues) {
          placeholders.push(`$${pIdx++}`);
          params.push(v);
        }
        valuesSql.push(`(${placeholders.join(', ')})`);
      }
      const sql = `
        INSERT INTO sensor_readings (
          engine_id, operational_cycle, op_setting_1, op_setting_2, op_setting_3,
          s1, s2, s3, s4, s5, s6, s7, s8, s9, s10, s11, s12, s13, s14, s15, s16, s17, s18, s19, s20, s21,
          cycle_timestamp
        ) VALUES ${valuesSql.join(', ')}
        ON CONFLICT (engine_id, operational_cycle) DO NOTHING
      `;
      await tx.run(sql, params);
    }
  } else {
    const db = getSqliteDb();
    const stmt = db.prepare(`
      INSERT OR IGNORE INTO sensor_readings (
        engine_id, operational_cycle, op_setting_1, op_setting_2, op_setting_3,
        s1, s2, s3, s4, s5, s6, s7, s8, s9, s10, s11, s12, s13, s14, s15, s16, s17, s18, s19, s20, s21,
        cycle_timestamp
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const r of rows) {
      stmt.run(
        r.engineId,
        r.operationalCycle,
        r.opSetting1,
        r.opSetting2,
        r.opSetting3,
        ...r.sensors,
        r.cycleTimestamp
      );
    }
  }
}

export async function initializeDatabase(): Promise<void> {
  if (initializedPromise) return initializedPromise;
  initializedPromise = (async () => {
    if (IS_POSTGRES) {
      const pool = getPgPool();
      await pool.query(`
        CREATE TABLE IF NOT EXISTS datasets (
          id SERIAL PRIMARY KEY,
          dataset_name TEXT NOT NULL,
          dataset_type TEXT NOT NULL CHECK (dataset_type IN ('FD001', 'FD002', 'FD003', 'FD004', 'CUSTOM')),
          source_kind TEXT NOT NULL DEFAULT 'uploaded' CHECK (source_kind IN ('sample', 'uploaded')),
          file_hash TEXT NOT NULL UNIQUE,
          num_engines INTEGER NOT NULL DEFAULT 0,
          num_records INTEGER NOT NULL DEFAULT 0,
          upload_timestamp TEXT NOT NULL,
          processing_status TEXT NOT NULL DEFAULT 'pending' CHECK (processing_status IN ('pending', 'processing', 'processed', 'failed')),
          validation_summary_json TEXT,
          error_message TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_datasets_type ON datasets(dataset_type);
        CREATE INDEX IF NOT EXISTS idx_datasets_status ON datasets(processing_status);

        CREATE TABLE IF NOT EXISTS engines (
          id SERIAL PRIMARY KEY,
          unit_number INTEGER NOT NULL,
          engine_code TEXT NOT NULL,
          dataset_id INTEGER NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
          operating_condition TEXT NOT NULL,
          current_status TEXT NOT NULL DEFAULT 'Nominal' CHECK (current_status IN ('Nominal', 'Advisory', 'Critical')),
          max_cycle INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          UNIQUE(dataset_id, unit_number)
        );
        CREATE INDEX IF NOT EXISTS idx_engines_dataset ON engines(dataset_id);
        CREATE INDEX IF NOT EXISTS idx_engines_status ON engines(current_status);

        CREATE TABLE IF NOT EXISTS sensor_readings (
          id SERIAL PRIMARY KEY,
          engine_id INTEGER NOT NULL REFERENCES engines(id) ON DELETE CASCADE,
          operational_cycle INTEGER NOT NULL,
          op_setting_1 DOUBLE PRECISION NOT NULL,
          op_setting_2 DOUBLE PRECISION NOT NULL,
          op_setting_3 DOUBLE PRECISION NOT NULL,
          s1 DOUBLE PRECISION NOT NULL, s2 DOUBLE PRECISION NOT NULL, s3 DOUBLE PRECISION NOT NULL,
          s4 DOUBLE PRECISION NOT NULL, s5 DOUBLE PRECISION NOT NULL, s6 DOUBLE PRECISION NOT NULL,
          s7 DOUBLE PRECISION NOT NULL, s8 DOUBLE PRECISION NOT NULL, s9 DOUBLE PRECISION NOT NULL,
          s10 DOUBLE PRECISION NOT NULL, s11 DOUBLE PRECISION NOT NULL, s12 DOUBLE PRECISION NOT NULL,
          s13 DOUBLE PRECISION NOT NULL, s14 DOUBLE PRECISION NOT NULL, s15 DOUBLE PRECISION NOT NULL,
          s16 DOUBLE PRECISION NOT NULL, s17 DOUBLE PRECISION NOT NULL, s18 DOUBLE PRECISION NOT NULL,
          s19 DOUBLE PRECISION NOT NULL, s20 DOUBLE PRECISION NOT NULL, s21 DOUBLE PRECISION NOT NULL,
          cycle_timestamp TEXT NOT NULL,
          UNIQUE(engine_id, operational_cycle)
        );
        CREATE INDEX IF NOT EXISTS idx_sensor_engine_cycle ON sensor_readings(engine_id, operational_cycle);

        CREATE TABLE IF NOT EXISTS predictions (
          id SERIAL PRIMARY KEY,
          engine_id INTEGER NOT NULL REFERENCES engines(id) ON DELETE CASCADE,
          prediction_timestamp TEXT NOT NULL,
          predicted_rul DOUBLE PRECISION NOT NULL,
          actual_rul DOUBLE PRECISION,
          model_name TEXT NOT NULL,
          model_version TEXT NOT NULL,
          metadata_json TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_predictions_engine_time ON predictions(engine_id, prediction_timestamp);

        CREATE TABLE IF NOT EXISTS anomaly_events (
          id SERIAL PRIMARY KEY,
          engine_id INTEGER NOT NULL REFERENCES engines(id) ON DELETE CASCADE,
          operational_cycle INTEGER NOT NULL,
          sensor_identifier TEXT NOT NULL,
          observed_value DOUBLE PRECISION NOT NULL,
          anomaly_score DOUBLE PRECISION NOT NULL,
          severity TEXT NOT NULL CHECK (severity IN ('Low', 'Medium', 'High', 'Critical')),
          detection_timestamp TEXT NOT NULL,
          contributing_sensors_json TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_anomalies_engine_cycle ON anomaly_events(engine_id, operational_cycle);
        CREATE INDEX IF NOT EXISTS idx_anomalies_severity ON anomaly_events(severity);

        CREATE TABLE IF NOT EXISTS model_evaluations (
          id SERIAL PRIMARY KEY,
          model_name TEXT NOT NULL,
          model_version TEXT NOT NULL,
          dataset_id INTEGER REFERENCES datasets(id) ON DELETE CASCADE,
          dataset_version TEXT NOT NULL,
          rmse DOUBLE PRECISION NOT NULL,
          mae DOUBLE PRECISION NOT NULL,
          r2_score DOUBLE PRECISION NOT NULL,
          train_engines INTEGER NOT NULL,
          val_engines INTEGER NOT NULL,
          evaluation_timestamp TEXT NOT NULL,
          metrics_json TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_model_eval_dataset ON model_evaluations(dataset_id);

        CREATE TABLE IF NOT EXISTS maintenance_records (
          id SERIAL PRIMARY KEY,
          engine_id INTEGER NOT NULL REFERENCES engines(id) ON DELETE CASCADE,
          maintenance_recommendation TEXT NOT NULL,
          detected_issue TEXT NOT NULL,
          priority TEXT NOT NULL CHECK (priority IN ('Routine', 'Scheduled', 'Urgent', 'Immediate')),
          record_timestamp TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_maintenance_engine ON maintenance_records(engine_id);

        CREATE TABLE IF NOT EXISTS model_artifacts (
          id SERIAL PRIMARY KEY,
          dataset_id INTEGER NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
          model_key TEXT NOT NULL,
          artifact_json TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(dataset_id, model_key)
        );
      `);
    } else {
      const db = getSqliteDb();
      db.exec(`
        CREATE TABLE IF NOT EXISTS datasets (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          dataset_name TEXT NOT NULL,
          dataset_type TEXT NOT NULL CHECK (dataset_type IN ('FD001', 'FD002', 'FD003', 'FD004', 'CUSTOM')),
          source_kind TEXT NOT NULL DEFAULT 'uploaded' CHECK (source_kind IN ('sample', 'uploaded')),
          file_hash TEXT NOT NULL UNIQUE,
          num_engines INTEGER NOT NULL DEFAULT 0,
          num_records INTEGER NOT NULL DEFAULT 0,
          upload_timestamp TEXT NOT NULL,
          processing_status TEXT NOT NULL DEFAULT 'pending' CHECK (processing_status IN ('pending', 'processing', 'processed', 'failed')),
          validation_summary_json TEXT,
          error_message TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_datasets_type ON datasets(dataset_type);
        CREATE INDEX IF NOT EXISTS idx_datasets_status ON datasets(processing_status);

        CREATE TABLE IF NOT EXISTS engines (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          unit_number INTEGER NOT NULL,
          engine_code TEXT NOT NULL,
          dataset_id INTEGER NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
          operating_condition TEXT NOT NULL,
          current_status TEXT NOT NULL DEFAULT 'Nominal' CHECK (current_status IN ('Nominal', 'Advisory', 'Critical')),
          max_cycle INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          UNIQUE(dataset_id, unit_number)
        );
        CREATE INDEX IF NOT EXISTS idx_engines_dataset ON engines(dataset_id);
        CREATE INDEX IF NOT EXISTS idx_engines_status ON engines(current_status);

        CREATE TABLE IF NOT EXISTS sensor_readings (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          engine_id INTEGER NOT NULL REFERENCES engines(id) ON DELETE CASCADE,
          operational_cycle INTEGER NOT NULL,
          op_setting_1 REAL NOT NULL,
          op_setting_2 REAL NOT NULL,
          op_setting_3 REAL NOT NULL,
          s1 REAL NOT NULL, s2 REAL NOT NULL, s3 REAL NOT NULL, s4 REAL NOT NULL, s5 REAL NOT NULL,
          s6 REAL NOT NULL, s7 REAL NOT NULL, s8 REAL NOT NULL, s9 REAL NOT NULL, s10 REAL NOT NULL,
          s11 REAL NOT NULL, s12 REAL NOT NULL, s13 REAL NOT NULL, s14 REAL NOT NULL, s15 REAL NOT NULL,
          s16 REAL NOT NULL, s17 REAL NOT NULL, s18 REAL NOT NULL, s19 REAL NOT NULL, s20 REAL NOT NULL,
          s21 REAL NOT NULL,
          cycle_timestamp TEXT NOT NULL,
          UNIQUE(engine_id, operational_cycle)
        );
        CREATE INDEX IF NOT EXISTS idx_sensor_engine_cycle ON sensor_readings(engine_id, operational_cycle);

        CREATE TABLE IF NOT EXISTS predictions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          engine_id INTEGER NOT NULL REFERENCES engines(id) ON DELETE CASCADE,
          prediction_timestamp TEXT NOT NULL,
          predicted_rul REAL NOT NULL,
          actual_rul REAL,
          model_name TEXT NOT NULL,
          model_version TEXT NOT NULL,
          metadata_json TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_predictions_engine_time ON predictions(engine_id, prediction_timestamp);

        CREATE TABLE IF NOT EXISTS anomaly_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          engine_id INTEGER NOT NULL REFERENCES engines(id) ON DELETE CASCADE,
          operational_cycle INTEGER NOT NULL,
          sensor_identifier TEXT NOT NULL,
          observed_value REAL NOT NULL,
          anomaly_score REAL NOT NULL,
          severity TEXT NOT NULL CHECK (severity IN ('Low', 'Medium', 'High', 'Critical')),
          detection_timestamp TEXT NOT NULL,
          contributing_sensors_json TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_anomalies_engine_cycle ON anomaly_events(engine_id, operational_cycle);
        CREATE INDEX IF NOT EXISTS idx_anomalies_severity ON anomaly_events(severity);

        CREATE TABLE IF NOT EXISTS model_evaluations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          model_name TEXT NOT NULL,
          model_version TEXT NOT NULL,
          dataset_id INTEGER REFERENCES datasets(id) ON DELETE CASCADE,
          dataset_version TEXT NOT NULL,
          rmse REAL NOT NULL,
          mae REAL NOT NULL,
          r2_score REAL NOT NULL,
          train_engines INTEGER NOT NULL,
          val_engines INTEGER NOT NULL,
          evaluation_timestamp TEXT NOT NULL,
          metrics_json TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_model_eval_dataset ON model_evaluations(dataset_id);

        CREATE TABLE IF NOT EXISTS maintenance_records (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          engine_id INTEGER NOT NULL REFERENCES engines(id) ON DELETE CASCADE,
          maintenance_recommendation TEXT NOT NULL,
          detected_issue TEXT NOT NULL,
          priority TEXT NOT NULL CHECK (priority IN ('Routine', 'Scheduled', 'Urgent', 'Immediate')),
          record_timestamp TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_maintenance_engine ON maintenance_records(engine_id);

        CREATE TABLE IF NOT EXISTS model_artifacts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          dataset_id INTEGER NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
          model_key TEXT NOT NULL,
          artifact_json TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(dataset_id, model_key)
        );
      `);
    }
  })();
  return initializedPromise;
}
