// End-to-end workflows through the HTTP API on an in-process database.

import { createHash } from 'node:crypto';
import { auditLog } from '@lendify/db';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleMessage } from './jobs.ts';
import { merkleProof, merkleRoot, verifyProof } from './services/anchor.ts';
import type { MessageJob } from './ports.ts';
import { clientSendTime } from './services/notify.ts';
import { createHarness, staffMember, type Client, type Harness } from './testing.ts';

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
});
afterEach(() => h.close());

const SALARY = {
  name: 'Salary Loan',
  kind: 'personal',
  method: 'flat',
  frequency: 'monthly',
  ratePerMonthBp: 300,
  minPrincipal: 5_000_00,
  maxPrincipal: 100_000_00,
  minInstallments: 3,
  maxInstallments: 12,
  fees: [{ name: 'Processing fee', kind: 'percent', bp: 300 }],
  penalty: { rateBp: 500, graceDays: 3, capBp: 3_000 },
  payoffRule: 'full_interest',
  requiresCollateral: false,
  maxLtvBp: null,
  coMakersRequired: 0,
  active: true,
};

interface Office {
  admin: Client;
  officer: Client;
  manager: Client;
  cashier: Client;
  collector: Client;
  branchId: string;
  productId: string;
}

async function office(): Promise<Office> {
  const admin = await staffMember(h, 'admin');
  expect(
    (
      await admin.put('/settings', {
        name: 'Bayanihan Lending Corp.',
        address: 'Quezon City',
        secRegistration: 'CS201912345',
        tin: '123-456-789-000',
        writeOffDpd: 180,
        reminderDaysBefore: 3,
      })
    ).status,
  ).toBe(200);
  const branch = await admin.post('/branches', { code: 'qc', name: 'Quezon City' });
  expect(branch.json.code).toBe('QC');
  const branchId = branch.json.id;
  const created = await admin.post('/staff', {
    name: 'Ana Reyes',
    role: 'officer',
    branchId,
    approvalLimit: null,
    contact: { channel: 'sms', destination: '+639181112222' },
  });
  expect(created.status).toBe(200);
  const product = await admin.post('/products', SALARY);
  expect(product.status).toBe(200);
  return {
    admin,
    officer: await staffMember(h, 'officer', { branchId }),
    manager: await staffMember(h, 'manager', { branchId, approvalLimit: 50_000_00 }),
    cashier: await staffMember(h, 'cashier', { branchId }),
    collector: await staffMember(h, 'collector', { branchId }),
    branchId,
    productId: product.json.id,
  };
}

let clientSeq = 0;

async function newClient(o: Office, first = 'Juan', phone = `+63918${String(10_000_000 + ++clientSeq).slice(1)}`) {
  const res = await o.officer.post('/clients', {
    branchId: o.branchId,
    firstName: first,
    lastName: 'Dela Cruz',
    birthDate: '1990-05-01',
    address: 'Brgy. Holy Spirit, QC',
    contact: { channel: 'sms', destination: phone },
    idType: 'PhilSys',
    idNumber: '1234-5678-9012',
    employer: 'Jollibee Foods',
    monthlyIncome: 25_000_00,
  });
  expect(res.status).toBe(200);
  return res.json;
}

/** Application â†’ approval â†’ signing â†’ release on the current date */
async function releasedLoan(o: Office, principal = 10_000_00, client?: { id: string }) {
  const c = client ?? (await newClient(o));
  let loan = await o.officer.post('/loans', { clientId: c.id, productId: o.productId, principal, installments: 6, purpose: 'Tuition' });
  expect(loan.status).toBe(200);
  const id = loan.json.loan.id;
  expect((await o.officer.post(`/loans/${id}/submit`, { creditNotes: 'Payslips and CI verified' })).status).toBe(200);
  expect((await o.manager.post(`/loans/${id}/approve`)).status).toBe(200);
  const today = (await o.officer.get(`/loans/${id}`)).json.today;
  loan = await o.officer.post(`/loans/${id}/documents/prepare`, { releaseDate: today });
  expect(loan.status).toBe(200);
  expect((await o.officer.post(`/loans/${id}/sign`, { termsHash: loan.json.loan.termsHash })).status).toBe(200);
  loan = await o.cashier.post(`/loans/${id}/release`, { method: 'cash', reference: '' });
  expect(loan.status).toBe(200);
  return loan.json;
}

describe('a lending day', () => {
  it('runs from application to full payment, with documents, remittance, reversal and reports', async () => {
    const o = await office();
    const client = await newClient(o);
    expect((await o.officer.get(`/clients/${client.id}`)).json).toMatchObject({ idNumber: '1234-5678-9012', monthlyIncome: 25_000_00 });
    expect((await o.officer.get('/clients?q=dela')).json).toHaveLength(1);

    // Application and edits
    let res = await o.officer.post('/loans', { clientId: client.id, productId: o.productId, principal: 8_000_00, installments: 6 });
    const id = res.json.loan.id;
    expect(res.json.loanNo).toMatch(/^QC-2026-000001$/);
    res = await o.officer.put(`/loans/${id}`, { productId: o.productId, principal: 10_000_00, installments: 6, purpose: 'Tuition' });
    expect(res.json.loan.terms.principal).toBe(10_000_00);

    // Approval: the officer can't approve; the manager is notified and approves
    await o.officer.post(`/loans/${id}/submit`, { creditNotes: 'CI done' });
    expect((await o.officer.post(`/loans/${id}/approve`)).status).toBe(403);
    expect((await o.manager.get('/notifications')).json.items[0].title).toBe('Loan for approval');
    expect((await o.manager.post(`/loans/${id}/approve`)).json.loan.status).toBe('approved');

    // Documents, signing and release
    res = await o.officer.post(`/loans/${id}/documents/prepare`, { releaseDate: '2026-01-05' });
    expect(res.json.disclosure).toMatchObject({ netProceeds: 9_700_00, totalPayments: 11_800_00 });
    const docs = await o.officer.get(`/loans/${id}/documents.pdf`);
    expect(docs.headers['content-type']).toBe('application/pdf');
    expect(docs.body.subarray(0, 5).toString()).toBe('%PDF-');
    expect((await o.officer.post(`/loans/${id}/sign`, { termsHash: 'a'.repeat(64) })).status).toBe(409);
    await o.officer.post(`/loans/${id}/sign`, { termsHash: res.json.loan.termsHash });
    expect((await o.officer.post(`/loans/${id}/release`, { method: 'cash', reference: '' })).status).toBe(403);
    res = await o.cashier.post(`/loans/${id}/release`, { method: 'cash', reference: '' });
    expect(res.json.loan.status).toBe('active');
    expect(res.json.ledger.outstanding).toBe(11_800_00);
    const releaseSms = h.jobs.find((j) => (j.data as unknown as MessageJob).text.includes('was released'));
    expect(releaseSms?.data.to).toEqual({ type: 'client', id: client.id });

    // A collector's field collection waits for the cashier
    await h.setDate('2026-02-05');
    await o.manager.put(`/loans/${id}/collector`, { collectorId: o.collector.id });
    res = await o.collector.post(`/loans/${id}/payments`, { date: '2026-02-05', amount: 1_966_67, method: 'cash' });
    expect(res.json.loan.payments[0]).toMatchObject({ status: 'for_remittance', receiptNo: 'AR-QC-000001' });
    expect((await o.cashier.get('/remittances')).json).toHaveLength(1);
    expect((await o.collector.post(`/loans/${id}/payments/0/remit`)).status).toBe(403);
    await o.cashier.post(`/loans/${id}/payments/0/remit`);
    expect((await o.cashier.get('/remittances')).json).toHaveLength(0);
    const receipt = await o.cashier.get(`/loans/${id}/payments/0/receipt.pdf`);
    expect(receipt.headers['content-type']).toBe('application/pdf');

    // A wrong posting is reversed by the manager, then the client pays off the loan
    expect(
      (await o.cashier.post(`/loans/${id}/payments`, { date: '2026-02-05', amount: 500_00, method: 'gcash', reference: 'GC123' })).status,
    ).toBe(200);
    expect((await o.cashier.post(`/loans/${id}/payments/1/reverse`, { reason: 'Wrong amount' })).status).toBe(403);
    res = await o.manager.post(`/loans/${id}/payments/1/reverse`, { reason: 'Wrong amount' });
    expect(res.json.loan.payments[1].status).toBe('reversed');
    const quote = (await o.cashier.get(`/loans/${id}/payoff`)).json;
    expect(quote.amount).toBe(11_800_00 - 1_966_67);
    res = await o.cashier.post(`/loans/${id}/payments`, { date: '2026-02-05', amount: quote.amount, method: 'bank', payoff: true });
    expect(res.json.loan.status).toBe('closed');
    expect((await o.cashier.get(`/loans/${id}/statement.pdf`)).status).toBe(200);

    // Reports and audit
    const disb = (await o.manager.get('/reports/disbursements?from=2026-01-01&to=2026-01-31')).json;
    expect(disb).toMatchObject({ loans: 1, principal: 10_000_00, fees: 300_00, netProceeds: 9_700_00 });
    const coll = (await o.manager.get('/reports/collections?from=2026-02-01&to=2026-02-28')).json;
    expect(coll).toMatchObject({ due: 1_966_67, collected: 11_800_00 });
    const cash = (await o.manager.get('/reports/cash?date=2026-02-05')).json;
    expect(cash.collections.length).toBeGreaterThanOrEqual(3);
    expect((await o.cashier.get('/reports/portfolio')).status).toBe(403);
    expect((await o.admin.get('/audit/verify')).json.ok).toBe(true);
    expect((await o.admin.get(`/audit?entityId=${id}`)).json.items.length).toBeGreaterThan(8);
  });
});

describe('past due, collections, restructure and write-off', () => {
  it('tracks days past due, reminders, promises, restructures and write-offs', async () => {
    const o = await office();
    const loan = await releasedLoan(o);
    const id = loan.loan.id;
    await o.manager.put(`/loans/${id}/collector`, { collectorId: o.collector.id });

    // Reminder 3 days before the first due date (Feb 5), then the nightly sweep after it
    await h.setDate('2026-02-02');
    expect((await o.admin.post('/admin/sweep')).json.reminders).toBe(1);
    expect((await o.admin.post('/admin/sweep')).json.reminders).toBe(0);
    await h.setDate('2026-02-18');
    await o.admin.post('/admin/sweep');
    const summary = (await o.manager.get(`/loans?status=active`)).json.items.find((l: { id: string }) => l.id === id);
    expect(summary).toMatchObject({ dpd: 13, nextDueDate: '2026-02-05' });

    // Collections: collector sees the assigned loan, logs a visit and a promise
    const queue = (await o.collector.get('/collections')).json;
    expect(queue.map((l: { id: string }) => l.id)).toEqual([id]);
    await o.collector.post(`/loans/${id}/activities`, { kind: 'visit', outcome: 'Client asked for a week' });
    expect((await o.collector.post(`/loans/${id}/promises`, { promisedDate: '2026-02-01', amount: 2_000_00 })).status).toBe(400);
    await o.collector.post(`/loans/${id}/promises`, { promisedDate: '2026-02-20', amount: 2_000_00 });
    const queued = (await o.manager.get('/collections')).json[0];
    expect(queued.lastActivity.outcome).toBe('Client asked for a week');
    expect(queued.openPromise.amount).toBe(2_000_00);
    await h.setDate('2026-02-22');
    expect((await o.admin.post('/admin/sweep')).json.sweep.promisesBroken).toBe(1);

    // Portfolio at risk
    const portfolio = (await o.manager.get('/reports/portfolio')).json;
    expect(portfolio.aging.find((a: { bucket: string }) => a.bucket === '1-30').loans).toBe(1);

    // Restructure: new loan for the outstanding balance, released by restructure, old loan closed
    const outstanding = (await o.manager.get(`/loans/${id}`)).json.ledger.outstanding;
    let r = await o.manager.post(`/loans/${id}/restructure`, { productId: o.productId, installments: 12 });
    expect(r.json.loan).toMatchObject({ restructureOf: id, terms: { principal: outstanding } });
    const newId = r.json.loan.id;
    await o.manager.post(`/loans/${newId}/submit`, { creditNotes: 'Restructure approved by credit committee' });
    expect((await o.manager.post(`/loans/${newId}/approve`)).status).toBe(403); // preparer
    await o.admin.post(`/loans/${newId}/approve`);
    r = await o.officer.post(`/loans/${newId}/documents/prepare`, { releaseDate: '2026-02-22' });
    await o.officer.post(`/loans/${newId}/sign`, { termsHash: r.json.loan.termsHash });
    expect((await o.cashier.post(`/loans/${newId}/release`, { method: 'cash', reference: '' })).status).toBe(400);
    r = await o.cashier.post(`/loans/${newId}/release`, { method: 'restructure', reference: '' });
    expect(r.json.loan.status).toBe('active');
    expect((await o.manager.get(`/loans/${id}`)).json.loan.status).toBe('restructured');

    // Write-off of a second loan, 180 days past due
    const second = await releasedLoan(o, 6_000_00);
    await h.setDate('2026-06-01');
    expect((await o.manager.post(`/loans/${second.loan.id}/write-off`)).status).toBe(409);
    await h.setDate('2026-09-30');
    r = await o.manager.post(`/loans/${second.loan.id}/write-off`);
    expect(r.json.loan?.status, JSON.stringify(r.json)).toBe('written_off');
    expect((await o.cashier.post(`/loans/${second.loan.id}/payments`, { date: '2026-09-30', amount: 100_00, method: 'cash' })).status).toBe(
      200,
    );
    expect((await o.admin.get('/audit/verify')).json.ok).toBe(true);
  });
});

describe('access', () => {
  it('limits staff to their branch, role and assigned loans', async () => {
    const o = await office();
    const loan = await releasedLoan(o);
    const other = (await o.admin.post('/branches', { code: 'MKT', name: 'Makati' })).json;
    const outsider = await staffMember(h, 'officer', { branchId: other.id });
    expect((await outsider.get(`/loans/${loan.loan.id}`)).status).toBe(404);
    expect((await outsider.get('/clients?q=')).json).toHaveLength(0);
    expect((await o.collector.get('/loans?status=active')).json.items).toHaveLength(0);
    expect((await o.officer.post('/products', SALARY)).status).toBe(403);
    expect((await o.officer.put('/settings', { name: 'x', writeOffDpd: 180, reminderDaysBefore: 3 })).status).toBe(403);

    // Unknown contacts get no code; CSRF header is required
    await h.app.inject({
      method: 'POST',
      url: '/api/auth/code',
      headers: { 'x-csrf': '1' },
      payload: { channel: 'sms', destination: '+639990000000' },
    });
    expect(h.codes.has('+639990000000')).toBe(false);
    const noCsrf = await h.app.inject({ method: 'POST', url: '/api/auth/code', payload: { channel: 'sms', destination: '+639990000000' } });
    expect(noCsrf.statusCode).toBe(403);

    // Only administrators see staff contacts in full
    const asOfficer = (await o.officer.get('/staff')).json.find((s: { id: string }) => s.id === o.cashier.id);
    expect(asOfficer.contact.value).toMatch(/^\+639•••••\d{3}$/);

    // Deactivated staff lose their session
    const staff = (await o.admin.get('/staff')).json.find((s: { id: string }) => s.id === o.cashier.id);
    await o.admin.put(`/staff/${o.cashier.id}`, { ...staff, contact: { channel: 'sms', destination: staff.contact.value }, active: false });
    expect((await o.cashier.get('/me')).status).toBe(401);
  });
});

describe('blockchain proof', () => {
  it('anchors audit entries and proves documents and receipts against the published root', async () => {
    for (let n = 1; n <= 9; n++) {
      const leaves = Array.from({ length: n }, (_, i) => createHash('sha256').update(String(i)).digest('hex'));
      const root = merkleRoot(leaves);
      leaves.forEach((leaf, i) => expect(verifyProof(leaf, merkleProof(leaves, i), root)).toBe(true));
      expect(verifyProof(leaves[0]!, merkleProof(leaves, 0), 'f'.repeat(64))).toBe(false);
    }

    const o = await office();
    const loan = await releasedLoan(o);
    const id = loan.loan.id;
    await o.cashier.post(`/loans/${id}/payments`, { date: '2026-01-05', amount: 1_000_00, method: 'cash' });
    const first = (await o.admin.post('/admin/sweep')).json.anchor;
    expect(first).toBeGreaterThan(0);
    expect((await o.admin.post('/admin/sweep')).json.anchor).toBeNull();

    const audit = (await o.admin.get(`/audit?entityId=${id}`)).json.items as { action: string; hash: string }[];
    const paid = audit.find((a) => a.action === 'loan.payment_posted')!;
    const prepared = audit.find((a) => a.action === 'loan.documents_prepared')!;

    // Anyone can verify, without signing in
    const check = async (hash: string) => (await h.app.inject({ method: 'GET', url: `/api/public/verify/${hash}` })).json();
    let v = await check(paid.hash);
    expect(v.entry).toMatchObject({ action: 'loan.payment_posted', intact: true, details: { amount: 1_000_00, index: 0 } });
    expect(v.anchor).toMatchObject({ network: 'fake', proofValid: true });
    expect(Object.keys(v.entry.details)).toEqual(['amount', 'index']);
    v = await check(prepared.hash);
    expect(v.entry.details.termsHash).toBe(loan.loan.termsHash);
    expect((await h.app.inject({ method: 'GET', url: `/api/public/verify/${'0'.repeat(64)}` })).statusCode).toBe(404);

    // Later entries go into the next anchor; earlier proofs still hold
    await o.cashier.post(`/loans/${id}/payments`, { date: '2026-01-05', amount: 500_00, method: 'cash' });
    const second = (await o.admin.post('/admin/sweep')).json.anchor;
    const anchors = (await o.admin.get('/anchors')).json;
    expect(anchors[0]).toMatchObject({ id: second, fromAuditId: anchors[1].toAuditId + 1, status: 'confirmed' });
    expect((await check(paid.hash)).anchor.proofValid).toBe(true);

    // Editing a stored entry is detected
    await h.conn.db
      .update(auditLog)
      .set({ data: { type: 'payment_posted', index: 0, amount: 9_999_00 } })
      .where(eq(auditLog.hash, paid.hash));
    expect((await check(paid.hash)).entry.intact).toBe(false);
    expect((await o.admin.get('/audit/verify')).json.ok).toBe(false);
  });
});

describe('client portal', () => {
  it('lets clients see only their own loans, with receipts, statement and verification codes', async () => {
    const o = await office();
    const juan = await newClient(o, 'Juan', '+639181110001');
    const maria = await newClient(o, 'Maria', '+639181110002');
    const loan = await releasedLoan(o, 10_000_00, juan);
    const other = await releasedLoan(o, 6_000_00, maria);
    await o.cashier.post(`/loans/${loan.loan.id}/payments`, { date: '2026-01-05', amount: 1_000_00, method: 'gcash' });
    await o.officer.post('/loans', { clientId: juan.id, productId: o.productId, principal: 7_000_00, installments: 3 }); // a draft

    const inject = (method: 'GET' | 'POST', url: string, cookie?: string, payload?: unknown) =>
      h.app.inject({ method, url: `/api${url}`, headers: { 'x-csrf': '1', ...(cookie ? { cookie } : {}) }, payload: payload as never });
    const portalSignIn = async (phone: string) => {
      expect((await inject('POST', '/portal/auth/code', undefined, { channel: 'sms', destination: phone })).statusCode).toBe(204);
      const res = await inject('POST', '/portal/auth/verify', undefined, {
        contact: { channel: 'sms', destination: phone },
        code: h.codes.get(phone),
      });
      expect(res.statusCode).toBe(204);
      return String(res.headers['set-cookie']).split(';')[0]!;
    };

    const cookie = await portalSignIn('+639181110001');
    expect((await inject('GET', '/portal/me', cookie)).json()).toMatchObject({
      name: 'Juan Dela Cruz',
      companyName: 'Bayanihan Lending Corp.',
    });
    const loans = (await inject('GET', '/portal/loans', cookie)).json();
    expect(loans).toHaveLength(1); // the draft is hidden
    expect(loans[0]).toMatchObject({ id: loan.loan.id, status: 'active', outstanding: 11_800_00 - 1_000_00 });

    const detail = (await inject('GET', `/portal/loans/${loan.loan.id}`, cookie)).json();
    expect(detail.ledger.installments).toHaveLength(6);
    expect(detail.payments[0]).toMatchObject({ amount: 1_000_00, receiptNo: 'AR-QC-000001' });
    expect(detail.payments[0].verifyHash).toMatch(/^[0-9a-f]{64}$/);
    expect(detail.termsVerifyHash).toMatch(/^[0-9a-f]{64}$/);
    for (const pdf of ['statement.pdf', 'documents.pdf', 'payments/0/receipt.pdf']) {
      const res = await inject('GET', `/portal/loans/${loan.loan.id}/${pdf}`, cookie);
      expect(res.headers['content-type']).toBe('application/pdf');
    }

    // Isolation: another client's loan, staff routes, and cross-use of sessions and codes
    expect((await inject('GET', `/portal/loans/${other.loan.id}`, cookie)).statusCode).toBe(404);
    expect((await inject('GET', `/loans/${loan.loan.id}`, cookie)).statusCode).toBe(401);
    expect((await o.officer.get('/portal/me')).status).toBe(401);
    await inject('POST', '/portal/auth/code', undefined, { channel: 'sms', destination: '+639990000123' });
    expect(h.codes.has('+639990000123')).toBe(false);
    const staffPhone = (await o.admin.get('/staff')).json.find((s: { id: string }) => s.id === o.officer.id).contact.value;
    await inject('POST', '/auth/code', undefined, { channel: 'sms', destination: staffPhone });
    const portalTry = await inject('POST', '/portal/auth/verify', undefined, {
      contact: { channel: 'sms', destination: staffPhone },
      code: h.codes.get(staffPhone),
    });
    expect(portalTry.statusCode).toBe(400);

    expect((await inject('POST', '/portal/auth/logout', cookie)).statusCode).toBe(204);
    expect((await inject('GET', '/portal/me', cookie)).statusCode).toBe(401);
  });
});

describe('messages', () => {
  it('holds client messages outside 8amâ€“9pm Manila and delivers to the stored contact', async () => {
    expect(clientSendTime(Date.parse('2026-01-05T02:00:00Z'))).toBeUndefined(); // 10am
    expect(clientSendTime(Date.parse('2026-01-05T14:30:00Z'))?.toISOString()).toBe('2026-01-06T00:00:00.000Z'); // 10:30pm â†’ 8am
    expect(clientSendTime(Date.parse('2026-01-05T20:00:00Z'))?.toISOString()).toBe('2026-01-06T00:00:00.000Z'); // 4am â†’ 8am

    const o = await office();
    const client = await newClient(o, 'Rosa', '+639175556666');
    const job: MessageJob = { to: { type: 'client', id: client.id }, subject: 'Bayanihan', text: 'Payment received.', channels: ['sms'] };
    expect(await handleMessage(h.deps, job)).toBe('sent');
    expect(h.sent.at(-1)).toEqual({ to: '+639175556666', text: 'Bayanihan. Payment received.' });
    expect(await handleMessage(h.deps, { ...job, channels: ['email'] })).toBe('channel_not_wanted');
  });
});
