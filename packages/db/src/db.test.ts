import { createHash } from 'node:crypto';
import { accept, apply, DomainError, logRepayment, newLoan, sign } from '@lendify/domain';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verifyAuditChain, writeAudit } from './audit.ts';
import type { Connection } from './client.ts';
import { createFieldCrypto, generateKeyB64 } from './crypto.ts';
import { findLoan, insertLoan, loansOf, saveLoan, sweepCandidates } from './loans.ts';
import { auditLog, users } from './schema.ts';
import { createTestDb } from './testing.ts';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
let conn: Connection;
let borrower: string;
let lender: string;

beforeAll(async () => {
  conn = await createTestDb();
  const rows = await conn.db
    .insert(users)
    .values([
      { displayName: 'Alice', handle: 'alice' },
      { displayName: 'Bob', handle: 'bob' },
    ])
    .returning({ id: users.id });
  borrower = rows[0]!.id;
  lender = rows[1]!.id;
});

afterAll(() => conn.close());

describe('field encryption', () => {
  const crypto = createFieldCrypto(generateKeyB64(), generateKeyB64());

  it('round-trips and never stores plain text', () => {
    const stored = crypto.encrypt('+639171234567');
    expect(stored).not.toContain('917');
    expect(crypto.decrypt(stored)).toBe('+639171234567');
    expect(crypto.encrypt('x')).not.toBe(crypto.encrypt('x')); // random IV
  });

  it('lookup hashes are stable and case-insensitive', () => {
    expect(crypto.lookup(' A@B.co ')).toBe(crypto.lookup('a@b.co'));
  });

  it('rejects a value encrypted with another key', () => {
    const other = createFieldCrypto(generateKeyB64(), generateKeyB64());
    expect(() => crypto.decrypt(other.encrypt('secret'))).toThrow();
  });
});

describe('audit chain', () => {
  it('verifies, and detects tampering', async () => {
    const now = new Date();
    await conn.db.transaction((tx) =>
      writeAudit(tx, [{ actorId: null, action: 'test.a', entityType: 't', entityId: '1', data: { n: 1 } }], now),
    );
    await conn.db.transaction((tx) =>
      writeAudit(
        tx,
        [
          { actorId: borrower, action: 'test.b', entityType: 't', entityId: '2', data: { b: 2, a: 1 } },
          { actorId: lender, action: 'test.c', entityType: 't', entityId: '3', data: {} },
        ],
        now,
      ),
    );
    expect(await verifyAuditChain(conn.db, 2)).toEqual({ ok: true, checked: 3, brokenAt: null });

    const [second] = await conn.db.select().from(auditLog).where(eq(auditLog.action, 'test.b'));
    await conn.db
      .update(auditLog)
      .set({ data: { b: 999, a: 1 } })
      .where(eq(auditLog.id, second!.id));
    const check = await verifyAuditChain(conn.db);
    expect(check.ok).toBe(false);
    expect(check.brokenAt).toBe(second!.id);
    // restore for later tests
    await conn.db
      .update(auditLog)
      .set({ data: { b: 2, a: 1 } })
      .where(eq(auditLog.id, second!.id));
  });
});

describe('loan repository', () => {
  const DAY = 86_400_000;
  const t0 = Date.UTC(2026, 0, 1);

  function request(id: string, createdAt = t0) {
    return newLoan(
      id,
      borrower,
      {
        lenderId: lender,
        amount: 3_000_00,
        rateBp: 1_200,
        durationDays: 30,
        purpose: 'Stock',
        collateral: { kind: 'vehicle', description: 'Motorbike', value: 8_000_00 },
      },
      createdAt,
    );
  }

  it('round-trips a loan through its lifecycle', async () => {
    const loan = request(crypto.randomUUID());
    await conn.db.transaction((tx) => insertLoan(tx, loan));

    let stored = (await findLoan(conn.db, loan.id))!;
    expect(stored.loan).toEqual(loan);
    expect(stored.version).toBe(0);

    for (const step of [
      (l: typeof loan) => accept(l, lender, t0 + DAY, sha256),
      (l: typeof loan) => sign(l, borrower, l.termsHash!, t0 + DAY),
      (l: typeof loan) => sign(l, lender, l.termsHash!, t0 + DAY),
      (l: typeof loan) =>
        logRepayment(
          l,
          borrower,
          { amount: 1_000_00, method: 'GCash', note: 'ref 1', receiptKey: null, receiptSha256: null },
          t0 + 2 * DAY,
        ),
    ]) {
      const next = apply(stored.loan, step).loan;
      await conn.db.transaction((tx) => saveLoan(tx, stored.loan, next, stored.version));
      stored = (await findLoan(conn.db, loan.id))!;
      expect(stored.loan).toEqual(next);
    }
    expect(stored.version).toBe(4);
    expect(stored.loan.status).toBe('active');
    expect(stored.loan.repayments).toHaveLength(1);
  });

  it('refuses a save based on a stale version', async () => {
    const loan = request(crypto.randomUUID());
    await conn.db.transaction((tx) => insertLoan(tx, loan));
    const read = (await findLoan(conn.db, loan.id))!;
    const a = apply(read.loan, (l) => accept(l, lender, t0 + DAY, sha256)).loan;
    await conn.db.transaction((tx) => saveLoan(tx, read.loan, a, read.version));
    // A second writer that read the same version loses
    const err = await conn.db.transaction((tx) => saveLoan(tx, read.loan, a, read.version)).catch((e) => e);
    expect(err).toBeInstanceOf(DomainError);
    expect(err.kind).toBe('conflict');
  });

  it('pages newest first and finds sweep candidates', async () => {
    const ids = [];
    for (let i = 0; i < 5; i++) {
      const loan = request(crypto.randomUUID(), t0 + 10 * DAY + i);
      ids.push(loan.id);
      await conn.db.transaction((tx) => insertLoan(tx, loan));
    }
    const first = await loansOf(conn.db, borrower, { limit: 3 });
    expect(first.items).toHaveLength(3);
    expect(first.nextCursor).not.toBeNull();
    const second = await loansOf(conn.db, borrower, { limit: 3, cursor: first.nextCursor });
    const seen = [...first.items, ...second.items].map((s) => s.loan.id);
    expect(new Set(seen).size).toBe(seen.length);
    expect(first.items[0]!.loan.createdAt).toBeGreaterThanOrEqual(first.items[1]!.loan.createdAt);

    const candidates = await sweepCandidates(conn.db, new Date(t0 + 100 * DAY), new Date(t0 + 50 * DAY), 100);
    for (const id of ids) expect(candidates).toContain(id);
  });
});
