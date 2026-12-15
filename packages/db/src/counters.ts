// Gap-free named sequences (loan, client and receipt numbers). Run inside the transaction that uses the number.

import { sql } from 'drizzle-orm';
import type { Db } from './client.ts';
import { counters } from './schema.ts';

export async function nextValue(tx: Db, name: string): Promise<number> {
  const [row] = await tx
    .insert(counters)
    .values({ name, value: 1 })
    .onConflictDoUpdate({ target: counters.name, set: { value: sql`${counters.value} + 1` } })
    .returning({ value: counters.value });
  return row!.value;
}

/** e.g. formatNumber('MNL', 2026, 123) → "MNL-2026-000123" */
export function formatNumber(...parts: (string | number)[]): string {
  const last = parts.length - 1;
  return parts.map((p, i) => (i === last ? String(p).padStart(6, '0') : String(p))).join('-');
}
