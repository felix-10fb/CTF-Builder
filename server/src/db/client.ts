import fs from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';
import { PGlite } from '@electric-sql/pglite';
import { config } from '../config.js';

export type DbMode = 'postgres' | 'embedded-postgres';

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
}

export interface DatabaseClient extends Queryable {
  mode: DbMode;
  exec(sql: string): Promise<void>;
  withTransaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export interface DbOptions {
  databaseUrl?: string;
  useEmbeddedPg?: 'auto' | 'true' | 'false';
  embeddedPgDir?: string; // Pass ":memory:" for isolated tests
}

async function createPostgresClient(databaseUrl: string, allowLongTimeout: boolean): Promise<DatabaseClient> {
  const isLocal =
    databaseUrl.includes('localhost') ||
    databaseUrl.includes('127.0.0.1') ||
    databaseUrl.includes('sslmode=disable');

  const pool = new Pool({
    connectionString: databaseUrl,
    connectionTimeoutMillis: allowLongTimeout ? 10000 : 2500,
    idleTimeoutMillis: 30000,
    max: 20,
    ...(isLocal ? {} : { ssl: { rejectUnauthorized: false } }),
  });

  pool.on('error', (err) => {
    console.warn('[DB] PostgreSQL idle client error:', err.message);
  });

  // Verify connectivity eagerly so fallback decision happens cleanly at startup.
  const client = await pool.connect();
  try {
    await client.query('SELECT 1');
  } finally {
    client.release();
  }

  return {
    mode: 'postgres',
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
      const res = await pool.query(sql, params);
      return {
        rows: res.rows as T[],
        rowCount: res.rowCount ?? res.rows.length,
      };
    },
    async exec(sql: string): Promise<void> {
      await pool.query(sql);
    },
    async withTransaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
      const txClient = await pool.connect();
      try {
        await txClient.query('BEGIN');
        const queryable: Queryable = {
          async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<R>> {
            const res = await txClient.query(sql, params);
            return {
              rows: res.rows as R[],
              rowCount: res.rowCount ?? res.rows.length,
            };
          },
        };
        const result = await fn(queryable);
        await txClient.query('COMMIT');
        return result;
      } catch (err) {
        await txClient.query('ROLLBACK');
        throw err;
      } finally {
        txClient.release();
      }
    },
    async close(): Promise<void> {
      await pool.end();
    },
  };
}

async function createEmbeddedPgClient(dataDir: string): Promise<DatabaseClient> {
  let pgLite: PGlite;
  if (dataDir === ':memory:') {
    pgLite = new PGlite();
  } else {
    await fs.mkdir(path.resolve(dataDir), { recursive: true });
    pgLite = new PGlite(path.resolve(dataDir));
  }
  await pgLite.waitReady;

  return {
    mode: 'embedded-postgres',
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
      const res = await pgLite.query<T>(sql, params);
      return {
        rows: res.rows,
        rowCount: res.affectedRows ?? res.rows.length,
      };
    },
    async exec(sql: string): Promise<void> {
      await pgLite.exec(sql);
    },
    async withTransaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
      return pgLite.transaction(async (tx) => {
        const queryable: Queryable = {
          async query<R = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<QueryResult<R>> {
            const res = await tx.query<R>(sql, params);
            return {
              rows: res.rows,
              rowCount: res.affectedRows ?? res.rows.length,
            };
          },
        };
        return fn(queryable);
      });
    },
    async close(): Promise<void> {
      await pgLite.close();
    },
  };
}

export async function initDatabase(options: DbOptions = {}): Promise<DatabaseClient> {
  const databaseUrl = options.databaseUrl ?? config.databaseUrl;
  const useEmbedded = options.useEmbeddedPg ?? config.useEmbeddedPg;
  const embeddedDir = options.embeddedPgDir ?? config.embeddedPgDir;

  if (useEmbedded === 'true') {
    console.warn('[DB] USE_EMBEDDED_PG=true — running embedded PostgreSQL (PGlite) development mode');
    return createEmbeddedPgClient(embeddedDir);
  }

  if (databaseUrl) {
    try {
      const requirePg = useEmbedded === 'false' || config.isProd;
      const pgClient = await createPostgresClient(databaseUrl, requirePg);
      console.info('[DB] Connected to PostgreSQL');
      return pgClient;
    } catch (err) {
      if (useEmbedded === 'false' || config.isProd) {
        throw new Error(`PostgreSQL connection failed and fallback is disabled: ${(err as Error).message}`);
      }
      console.warn(
        `[DB] PostgreSQL unavailable (${(err as Error).message}). Falling back to embedded PostgreSQL (PGlite) in ${embeddedDir}`,
      );
      return createEmbeddedPgClient(embeddedDir);
    }
  }

  if (useEmbedded === 'false' || config.isProd) {
    throw new Error('DATABASE_URL is required when embedded PostgreSQL fallback is disabled');
  }

  console.warn(`[DB] No DATABASE_URL configured. Using embedded PostgreSQL (PGlite) in ${embeddedDir}`);
  return createEmbeddedPgClient(embeddedDir);
}
