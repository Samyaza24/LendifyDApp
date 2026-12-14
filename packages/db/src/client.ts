import { fileURLToPath } from 'node:url';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import * as schema from './schema.ts';

export type Schema = typeof schema;
/** A database or a transaction: every repository function accepts either */
export type Db = PgDatabase<PgQueryResultHKT, Schema>;

/**
 * Next to the code: packages/db/migrations from source, or <app>/migrations from a
 * bundle (the API build copies them there). MIGRATIONS_DIR overrides both.
 */
export const MIGRATIONS_DIR = process.env.MIGRATIONS_DIR ?? fileURLToPath(new URL('../migrations', import.meta.url));

export interface Connection {
  db: Db;
  close: () => Promise<void>;
}

/** Production / staging: a pooled connection to a real Postgres */
export function connect(databaseUrl: string, options: { max?: number } = {}): Connection {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: options.max ?? 10 });
  const db = drizzle({ client: pool, schema }) as unknown as Db;
  return { db, close: () => pool.end() };
}

export async function migrateDatabase(databaseUrl: string): Promise<void> {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
  try {
    await migrate(drizzle({ client: pool, schema }), { migrationsFolder: MIGRATIONS_DIR });
  } finally {
    await pool.end();
  }
}
