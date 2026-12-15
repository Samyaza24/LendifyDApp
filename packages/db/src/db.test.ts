import { createHash, randomUUID } from 'node:crypto';
import {
  DomainError,
  apply,
  appraiseCollateral,
  approve,
  markSigned,
  newApplication,
  postPayment,
  prepareDocuments,
  release,
  reversePayment,
  submit,
  type Actor,
  type Loan,
  type Product,
} from '@lendify/domain';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verifyAuditChain, writeAudit } from './audit.ts';
import type { Connection } from './client.ts';
import { formatNumber, nextValue } from './counters.ts';
import { createFieldCrypto, generateKeyB64 } from './crypto.ts';
import { findLoan, insertLoan, listLoans, openLoanIds, saveLoan, type StoredLoan } from './loans.ts';
import { findProduct, insertProduct } from './products.ts';
import { auditLog, branches, clients, staff } from './schema.ts';
import { createTestDb } from './testing.ts';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const RELEASE = '2026-01-05';
const NOW = Date.UTC(2026, 0, 5, 2);

let conn: Connection;
let branchId: string;
let clientId: string;
let coMakerId: string;
let product: Product;
let officer: Actor;
let manager: Actor;
let cashier: Actor;

beforeAll(async () => {
  conn = await createTestDb();
  const db = conn.db;
  [{ id: branchId }] = (await db.insert(branches).values({ code: 'MNL', name: 'Manila' }).returning({ id: branches.id })) as [
    { id: string },
  ];
  const people = await db
    .insert(staff)
    .values(
      (['officer', 'manager', 'cashier'] as const).map((role) => ({
        name: role,
        role,
        branchId,
        contactChannel: 'sms' as const,
        contactEnc: 'x',
        contactLookup: `lookup-${role}`,
      })),
    )
    .returning({ id: staff.id, role: staff.role });
  const actor = (role: Actor['role']): Actor => ({ id: people.find((p) => p.role === role)!.id, role, approvalLimit: null });
  [officer, manager, cashier] = [actor('officer'), actor('manager'), actor('cashier')];
  const cs = await db
    .insert(clients)
    .values([
      { clientNo: 'MNL-000001', branchId, firstName: 'Juan', lastName: 'Dela Cruz', createdBy: officer.id },
      { clientNo: 'MNL-000002', branchId, firstName: 'Maria', lastName: 'Santos', createdBy: officer.id },
    ])
    .returning({ id: clients.id });
  [clientId, coMakerId] = [cs[0]!.id, cs[1]!.id];
  product = await insertProduct(
    db,
    {
      name: 'Vehicle Loan',
      kind: 'secured',
      method: 'flat',
      frequency: 'monthly',
      ratePerMonthBp: 300,
      minPrincipal: 5_000_00,
      maxPrincipal: 500_000_00,
      minInstallments: 3,
      maxInstallments: 24,
      fees: [{ name: 'Processing fee', kind: 'percent', bp: 300 }],
      penalty: { rateBp: 500, graceDays: 3, capBp: 3_000 },
      payoffRule: 'full_interest',
      requiresCollateral: true,
      maxLtvBp: 7_000,
      coMakersRequired: 1,
      active: true,
    },
    new Date(NOW),
  );
});

afterAll(() => conn.close());

function application(id = randomUUID(), now = NOW): Loan {
  return newApplication(
    id,
    {
      clientId,
      branchId,
      principal: 10_000_00,
      installments: 6,
      purpose: 'Tricycle repair',
      collateral: { kind: 'vehicle', description: '2019 Honda TMX 155', documentRef: 'CR 123' },
      coMakerIds: [coMakerId],
      restructureOf: null,
    },
    product,
    officer,
    now,
  );
}

async function insert(loan: Loan, today = RELEASE) {
  const n = await conn.db.transaction((tx) => nextValue(tx, 'loan:MNL:2026'));
  await conn.db.transaction((tx) => insertLoan(tx, loan, { loanNo: formatNumber('MNL', 2026, n), today }));
}

async function step(stored: StoredLoan, rule: (l: Loan) => unknown, today = RELEASE): Promise<StoredLoan> {
  const next = apply(stored.loan, rule).loan;
  await conn.db.transaction((tx) => saveLoan(tx, stored.loan, next, stored.version, today));
  const reloaded = (await findLoan(conn.db, next.id))!;
  expect(reloaded.loan).toEqual(next);
  return reloaded;
}

describe('field encryption', () => {
  const crypto = createFieldCrypto(generateKeyB64(), generateKeyB64());

  it('round-trips and never stores plain text', () => {
    const stored = crypto.encrypt('+639171234567');
    expect(stored).not.toContain('917');
    expect(crypto.decrypt(stored)).toBe('+639171234567');
    expect(crypto.encrypt('x')).not.toBe(crypto.encrypt('x'));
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
          { actorId: officer.id, action: 'test.b', entityType: 't', entityId: '2', data: { b: 2, a: 1 } },
          { actorId: manager.id, action: 'test.c', entityType: 't', entityId: '3', data: {} },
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
    expect(check).toMatchObject({ ok: false, brokenAt: second!.id });
    await conn.db
      .update(auditLog)
      .set({ data: { b: 2, a: 1 } })
      .where(eq(auditLog.id, second!.id));
  });
});

describe('counters', () => {
  it('count up per name and format with padding', async () => {
    const a = await nextValue(conn.db, 'receipt:test');
    const b = await nextValue(conn.db, 'receipt:test');
    expect(b).toBe(a + 1);
    expect(await nextValue(conn.db, 'receipt:other')).toBe(1);
    expect(formatNumber('MNL', 2026, 123)).toBe('MNL-2026-000123');
  });

  it('roll back with the transaction', async () => {
    const before = await nextValue(conn.db, 'rollback');
    await conn.db
      .transaction(async (tx) => {
        await nextValue(tx, 'rollback');
        throw new Error('abort');
      })
      .catch(() => undefined);
    expect(await nextValue(conn.db, 'rollback')).toBe(before + 1);
  });
});

describe('products', () => {
  it('round-trip', async () => {
    expect(await findProduct(conn.db, product.id)).toEqual(product);
  });
});

describe('loan repository', () => {
  it('round-trips a loan from application to reversal', async () => {
    const loan = application();
    await insert(loan);
    let stored = (await findLoan(conn.db, loan.id))!;
    expect(stored.loan).toEqual(loan);
    expect(stored.loanNo).toMatch(/^MNL-2026-\d{6}$/);
    expect(stored.loan.coMakerIds).toEqual([coMakerId]);

    stored = await step(stored, (l) => appraiseCollateral(l, officer, 30_000_00, NOW));
    stored = await step(stored, (l) => submit(l, officer, 'CI visit done', NOW));
    stored = await step(stored, (l) => approve(l, manager, NOW));
    stored = await step(stored, (l) => prepareDocuments(l, officer, RELEASE, RELEASE, sha256, NOW));
    expect(stored.loan.schedule).toHaveLength(6);
    stored = await step(stored, (l) => markSigned(l, officer, l.termsHash!, NOW));
    stored = await step(stored, (l) => release(l, cashier, { method: 'cash', reference: '' }, RELEASE, NOW));
    expect(stored.loan.collateral?.status).toBe('held');

    const pay = { date: '2026-02-05', amount: 1_966_67, method: 'cash' as const, reference: '', receiptNo: 'OR-T1', payoff: false };
    stored = await step(stored, (l) => postPayment(l, cashier, pay, '2026-02-05', NOW), '2026-02-05');
    stored = await step(stored, (l) => reversePayment(l, manager, 0, 'Wrong loan', '2026-02-06', NOW), '2026-02-06');
    expect(stored.loan.payments[0]!.status).toBe('reversed');
    expect(stored.version).toBe(8);
  });

  it('stores ledger balances for lists', async () => {
    const page = await listLoans(conn.db, { status: ['active'] });
    const row = page.items[0]!;
    // Saved on 2026-02-06 with the only payment reversed: first installment 1 day late, within grace
    expect(row).toMatchObject({ snapshotDate: '2026-02-06', dpd: 1, principalBalance: 10_000_00, nextDueDate: '2026-02-05' });
    expect(row.outstanding).toBe(11_800_00);
  });

  it('refuses a save based on a stale version', async () => {
    const loan = application();
    await insert(loan);
    const read = (await findLoan(conn.db, loan.id))!;
    const a = apply(read.loan, (l) => appraiseCollateral(l, officer, 20_000_00, NOW)).loan;
    await conn.db.transaction((tx) => saveLoan(tx, read.loan, a, read.version, RELEASE));
    const err = await conn.db.transaction((tx) => saveLoan(tx, read.loan, a, read.version, RELEASE)).catch((e) => e);
    expect(err).toBeInstanceOf(DomainError);
    expect(err.kind).toBe('conflict');
  });

  it('pages newest first, filters, and lists open loans', async () => {
    for (let i = 0; i < 4; i++) await insert(application(randomUUID(), NOW + i + 1));
    const first = await listLoans(conn.db, { clientId, status: ['draft'] }, { limit: 3 });
    expect(first.items).toHaveLength(3);
    expect(first.nextCursor).not.toBeNull();
    const second = await listLoans(conn.db, { clientId, status: ['draft'] }, { limit: 3, cursor: first.nextCursor });
    const seen = [...first.items, ...second.items].map((r) => r.id);
    expect(new Set(seen).size).toBe(seen.length);
    expect(first.items[0]!.createdAt.getTime()).toBeGreaterThanOrEqual(first.items[1]!.createdAt.getTime());

    expect(await openLoanIds(conn.db, null, 100)).toHaveLength(1);
    expect((await listLoans(conn.db, { minDpd: 1 })).items).toHaveLength(1);
  });
});
