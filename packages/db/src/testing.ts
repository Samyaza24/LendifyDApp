// In-process Postgres (PGlite) for tests: real SQL, no Docker, a fresh database per test file.

import { openPglite, type Connection } from './client.ts';

export function createTestDb(): Promise<Connection> {
  return openPglite('pglite://memory');
}
