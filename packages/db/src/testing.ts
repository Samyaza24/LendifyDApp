// In-process Postgres (PGlite) for tests: real SQL, no Docker, a fresh database per test file.

import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { MIGRATIONS_DIR, type Connection, type Db } from './client.ts';
import * as schema from './schema.ts';

export async function createTestDb(): Promise<Connection> {
  const client = new PGlite();
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
  return { db: db as unknown as Db, close: () => client.close() };
}
