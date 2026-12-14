import { verifyAuditChain } from '@lendify/db';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runSweep } from './services/sweep.ts';
import { DAY, createHarness, signUp, type Client, type Harness } from './testing.ts';

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
});
afterEach(() => h.close());

const COLLATERAL = { kind: 'vehicle', description: '2019 Honda Click 125', value: 8_000_00 };

async function request(borrower: Client, lender: Client, amount = 3_000_00, collateral: unknown = COLLATERAL) {
  return borrower.post('/loans', {
    lenderHandle: lender.handle,
    amount,
    rateBp: 1_200,
    durationDays: 30,
    purpose: 'Store stock',
    collateral,
  });
}

/** Request, accept and sign: returns the active loan's id */
async function activeLoan(borrower: Client, lender: Client, amount = 3_000_00, collateral: unknown = COLLATERAL): Promise<string> {
  const { json, status } = await request(borrower, lender, amount, collateral);
  expect(status).toBe(201);
  expect((await lender.post(`/loans/${json.id}/accept`)).status).toBe(200);
  const hash = (await borrower.get(`/loans/${json.id}`)).json.loan.termsHash;
  await borrower.post(`/loans/${json.id}/sign`, { termsHash: hash });
  expect((await lender.post(`/loans/${json.id}/sign`, { termsHash: hash })).json.status).toBe('active');
  return json.id;
}

async function pay(borrower: Client, id: string, amount: number) {
  return borrower.post(`/loans/${id}/repayments`, { amount, method: 'GCash', note: 'ref 123' });
}

describe('sign-in', () => {
  it('signs up with a code, then signs in again without signup details', async () => {
    const alice = await signUp(h, 'Alice Santos', '+639171111111');
    expect(alice.handle).toBe('alice_santos');
    expect((await alice.get('/me')).json.contact.masked).toBe('+639•••••111');

    const contact = { channel: 'sms', destination: '+639171111111' };
    await h.app.inject({ method: 'POST', url: '/api/auth/code', headers: { 'x-csrf': '1' }, payload: contact });
    const again = await h.app.inject({
      method: 'POST',
      url: '/api/auth/verify',
      headers: { 'x-csrf': '1' },
      payload: { contact, code: h.codes.get('+639171111111') },
    });
    expect(again.statusCode).toBe(200);
    expect(again.json().id).toBe(alice.id);
  });

  it('asks a new person for their name, and rejects wrong codes', async () => {
    const contact = { channel: 'email', destination: 'new@example.com' };
    await h.app.inject({ method: 'POST', url: '/api/auth/code', headers: { 'x-csrf': '1' }, payload: contact });
    const code = h.codes.get('new@example.com');
    const wrong = await h.app.inject({
      method: 'POST',
      url: '/api/auth/verify',
      headers: { 'x-csrf': '1' },
      payload: { contact, code: code === '000000' ? '111111' : '000000' },
    });
    expect(wrong.statusCode).toBe(400);
    const needsName = await h.app.inject({
      method: 'POST',
      url: '/api/auth/verify',
      headers: { 'x-csrf': '1' },
      payload: { contact, code },
    });
    expect(needsName.statusCode).toBe(422);
    expect(needsName.json().error.kind).toBe('signup_required');
  });

  it('expires codes after 10 minutes', async () => {
    const contact = { channel: 'sms', destination: '+639172222222' };
    await h.app.inject({ method: 'POST', url: '/api/auth/code', headers: { 'x-csrf': '1' }, payload: contact });
    await h.advance(11 * 60_000);
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/auth/verify',
      headers: { 'x-csrf': '1' },
      payload: { contact, code: h.codes.get('+639172222222'), signup: { displayName: 'Late', acceptTerms: true } },
    });
    expect(res.statusCode).toBe(400);
  });

  it('blocks state changes without the CSRF header and requires a session', async () => {
    const alice = await signUp(h, 'Alice', '+639171111111');
    const noHeader = await h.app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie: alice.cookie } });
    expect(noHeader.statusCode).toBe(403);
    const anon = await h.app.inject({ method: 'GET', url: '/api/me' });
    expect(anon.statusCode).toBe(401);
    expect((await alice.post('/auth/logout')).status).toBe(204);
    expect((await alice.get('/me')).status).toBe(401);
  });

  it('ends a session after 7 days without use', async () => {
    const alice = await signUp(h, 'Alice', '+639171111111');
    await h.advance(6 * DAY, { idle: true });
    expect((await alice.get('/me')).status).toBe(200); // use resets the idle clock
    await h.advance(8 * DAY, { idle: true });
    expect((await alice.get('/me')).status).toBe(401);
  });
});

describe('loan lifecycle', () => {
  it('runs from request to repaid, with access control along the way', async () => {
    const alice = await signUp(h, 'Alice', '+639171111111');
    const bob = await signUp(h, 'Bob', '+639172222222');
    const eve = await signUp(h, 'Eve', '+639173333333');

    // Unverified borrowers must offer collateral
    expect((await request(alice, bob, 3_000_00, null)).status).toBe(400);
    const { json } = await request(alice, bob);
    const id = json.id;
    expect(h.jobs.some((j) => j.data.userId === bob.id)).toBe(true);

    // Strangers learn nothing
    expect((await eve.get(`/loans/${id}`)).status).toBe(404);
    expect((await eve.post(`/loans/${id}/accept`)).status).toBe(404);
    expect((await bob.get('/loans?view=lending')).json.items[0].nextAction).toBe('respond');

    expect((await bob.post(`/loans/${id}/accept`)).status).toBe(200);
    const detail = (await alice.get(`/loans/${id}`)).json;
    expect(detail.nextAction).toBe('sign');
    expect(detail.amounts.totalDue).toBe(3_029_59);
    expect((await alice.post(`/loans/${id}/sign`, { termsHash: 'a'.repeat(64) })).status).toBe(409);
    await alice.post(`/loans/${id}/sign`, { termsHash: detail.loan.termsHash });
    expect((await bob.post(`/loans/${id}/sign`, { termsHash: detail.loan.termsHash })).json.status).toBe('active');

    // The agreement PDF exists once accepted
    const pdf = await alice.get(`/loans/${id}/agreement.pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');

    expect((await pay(alice, id, 3_029_60)).status).toBe(400); // more than owed
    expect((await pay(bob, id, 100)).status).toBe(403);
    const first = (await pay(alice, id, 1_000_00)).json.index;
    expect((await bob.post(`/loans/${id}/repayments/${first}/reject`, { reason: '' })).status).toBe(400);
    expect((await bob.post(`/loans/${id}/repayments/${first}/reject`, { reason: 'Not in my GCash' })).status).toBe(200);
    const second = (await pay(alice, id, 3_029_59)).json.index;
    expect((await bob.post(`/loans/${id}/repayments/${second}/confirm`, { note: 'Thanks' })).json.status).toBe('completed');

    const me = (await alice.get('/me')).json;
    expect(me.creditScore).toBe(570); // +50 repaid, +20 on time (once, not per payment)
    expect(me.record.completedAsBorrower).toBe(1);
    expect((await alice.get(`/loans/${id}`)).json.loan.collateral.state).toBe('returned');

    const notes = (await alice.get('/notifications')).json.items;
    expect(notes.map((n: { kind: string }) => n.kind)).toContain('loan_completed');
    expect((await verifyAuditChain(h.deps.db)).ok).toBe(true);
  });

  it('declines, cancels and expires requests', async () => {
    const alice = await signUp(h, 'Alice', '+639171111111');
    const bob = await signUp(h, 'Bob', '+639172222222');
    const a = (await request(alice, bob, 1_000_00)).json.id;
    const b = (await request(alice, bob, 1_000_00)).json.id;
    const c = (await request(alice, bob, 1_000_00)).json.id;
    expect((await alice.post(`/loans/${a}/decline`)).status).toBe(403);
    await bob.post(`/loans/${a}/decline`, { reason: 'Not now' });
    expect((await bob.post(`/loans/${b}/cancel`)).status).toBe(403);
    await alice.post(`/loans/${b}/cancel`);
    await h.advance(31 * DAY);
    expect(await runSweep(h.deps)).toEqual({ expired: 1, overdue: 0 });
    const statuses = await Promise.all([a, b, c].map(async (id) => (await alice.get(`/loans/${id}`)).json.loan.status));
    expect(statuses).toEqual(['declined', 'cancelled', 'expired']);
    expect((await alice.get('/me')).json.limit.committed).toBe(0);
  });
});

describe('limits and the exploit fixes', () => {
  it('counts open requests against the limit', async () => {
    const alice = await signUp(h, 'Alice', '+639171111111');
    const bob = await signUp(h, 'Bob', '+639172222222');
    const over = await request(alice, bob, 5_000_01);
    expect(over.status).toBe(422);
    expect(over.json.error.details).toEqual({ max: 5_000_00, available: 5_000_00 });
    await request(alice, bob, 4_000_00);
    expect((await request(alice, bob, 1_000_01)).json.error.details.available).toBe(1_000_00);
  });

  it('does not raise limits for loans repaid to a second account', async () => {
    const admin = await signUp(h, 'Admin', '+639170000000', 'admin');
    const alice = await signUp(h, 'Alice', '+639171111111');
    const sock = await signUp(h, 'Sock', '+639174444444');
    for (const who of [alice, sock]) {
      await admin.post(`/admin/users/${who.id}/verify`, { method: 'ID in person', evidenceNote: 'UMID ending 1234' });
    }
    for (let i = 0; i < 3; i++) {
      const id = await activeLoan(alice, sock, 1_000_00, null);
      const idx = (await pay(alice, id, 1_009_86)).json.index;
      await sock.post(`/loans/${id}/repayments/${idx}/confirm`);
    }
    const me = (await alice.get('/me')).json;
    expect(me.record.completedAsBorrower).toBe(3);
    expect(me.record.qualifyingLenders).toBe(1);
    expect(me.limit.max).toBe(50_000_00); // one distinct lender, not three
  });
});

describe('time-based paths', () => {
  it('overdue, then a collateral claim after 7 days', async () => {
    const alice = await signUp(h, 'Alice', '+639171111111');
    const bob = await signUp(h, 'Bob', '+639172222222');
    const id = await activeLoan(alice, bob);

    expect((await bob.post(`/loans/${id}/default`)).status).toBe(409);
    await h.advance(31 * DAY);
    expect(await runSweep(h.deps)).toEqual({ expired: 0, overdue: 1 });
    expect(await runSweep(h.deps)).toEqual({ expired: 0, overdue: 0 });
    const detail = (await alice.get(`/loans/${id}`)).json;
    expect(detail.loan.status).toBe('overdue');
    expect(detail.amounts.lateCharge).toBeGreaterThan(0);
    expect(detail.nextAction).toBe('pay');
    expect((await alice.get('/me')).json.creditScore).toBe(470);
    expect(h.jobs.some((j) => j.data.userId === alice.id && (j.data.channels as string[]).includes('sms'))).toBe(true);

    expect((await bob.post(`/loans/${id}/claim-collateral`)).status).toBe(409);
    await h.advance(7 * DAY);
    expect((await bob.get(`/loans/${id}`)).json.canClaimCollateral).toBe(true);
    expect((await bob.post(`/loans/${id}/claim-collateral`)).status).toBe(200);

    const me = (await alice.get('/me')).json;
    expect(me.defaulted).toBe(true);
    expect(me.limit.blocked).toBe(true);
    expect((await request(alice, bob)).status).toBe(403);
  });
});

describe('contested payments', () => {
  it('blocks default while open and lets staff settle it', async () => {
    const support = await signUp(h, 'Support', '+639170000000', 'support');
    const alice = await signUp(h, 'Alice', '+639171111111');
    const bob = await signUp(h, 'Bob', '+639172222222');
    const id = await activeLoan(alice, bob);
    const idx = (await pay(alice, id, 3_029_59)).json.index;
    await bob.post(`/loans/${id}/repayments/${idx}/reject`, { reason: 'Never arrived' });
    expect((await alice.post(`/loans/${id}/repayments/${idx}/contest`, { reason: 'BPI ref 998877, screenshot attached' })).status).toBe(
      200,
    );

    await h.advance(40 * DAY);
    await runSweep(h.deps);
    expect((await bob.get(`/loans/${id}`)).json.canClaimCollateral).toBe(false);
    expect((await bob.post(`/loans/${id}/claim-collateral`)).status).toBe(409);

    // Ordinary users cannot see the queue or decide
    expect((await alice.get('/admin/contests')).status).toBe(403);
    const queue = (await support.get('/admin/contests')).json;
    expect(queue).toHaveLength(1);
    expect(queue[0].rejectionReason).toBe('Never arrived');

    const decided = await support.post(`/admin/loans/${id}/repayments/${idx}/resolve`, {
      outcome: 'borrower',
      note: 'Bank statement shows the transfer',
    });
    expect(decided.status).toBe(200);
    const after = (await alice.get(`/loans/${id}`)).json;
    expect(after.loan.repayments[idx].status).toBe('confirmed');
    expect(after.loan.status).toBe('completed');
  });
});

describe('receipts, staff and privacy', () => {
  it('uploads a receipt that only the parties can read', async () => {
    const alice = await signUp(h, 'Alice', '+639171111111');
    const bob = await signUp(h, 'Bob', '+639172222222');
    const eve = await signUp(h, 'Eve', '+639173333333');
    const id = await activeLoan(alice, bob);

    const boundary = 'x-boundary';
    const png = Buffer.from('89504e470d0a1a0a', 'hex');
    const payload = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="r.png"\r\nContent-Type: image/png\r\n\r\n`),
      png,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const up = await h.app.inject({
      method: 'POST',
      url: `/api/loans/${id}/receipts`,
      headers: { cookie: alice.cookie, 'x-csrf': '1', 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload,
    });
    expect(up.statusCode).toBe(201);
    const { key, sha256 } = up.json();
    expect(sha256).toHaveLength(64);

    const idx = (await alice.post(`/loans/${id}/repayments`, { amount: 500_00, method: 'Bank transfer', receiptKey: key })).json.index;
    const rep = (await bob.get(`/loans/${id}`)).json.loan.repayments[idx];
    expect(rep.hasReceipt).toBe(true);
    expect(rep.receiptSha256).toBe(sha256);
    const file = await bob.get(`/loans/${id}/repayments/${idx}/receipt`);
    expect(file.status).toBe(200);
    expect(file.body.equals(png)).toBe(true);
    expect((await eve.get(`/loans/${id}/repayments/${idx}/receipt`)).status).toBe(404);
  });

  it('records verifications, protects roles and keeps the last admin', async () => {
    const admin = await signUp(h, 'Admin', '+639170000000', 'admin');
    const support = await signUp(h, 'Support', '+639175555555', 'support');
    const alice = await signUp(h, 'Alice', '+639171111111');

    expect((await support.post(`/admin/users/${support.id}/verify`, { method: 'self', evidenceNote: 'self' })).status).toBe(400);
    await support.post(`/admin/users/${alice.id}/verify`, {
      method: 'PhilSys ID on video call',
      evidenceNote: 'PSN ending 4321',
      validMonths: 12,
    });
    const me = (await alice.get('/me')).json;
    expect(me.verified).toBe(true);
    expect(me.limit).toMatchObject({ max: 15_000_00, requiresCollateral: false });
    const history = (await support.get(`/admin/users/${alice.id}/verifications`)).json;
    expect(history[0]).toMatchObject({ method: 'PhilSys ID on video call', verifiedBy: { id: support.id } });

    expect((await support.put(`/admin/users/${alice.id}/role`, { role: 'admin' })).status).toBe(403);
    expect((await admin.put(`/admin/users/${admin.id}/role`, { role: 'user' })).status).toBe(409);
    expect((await alice.get('/admin/users')).status).toBe(403);

    const audit = (await admin.get(`/admin/audit?entityId=${alice.id}`)).json.items;
    expect(audit.map((a: { action: string }) => a.action)).toContain('user.verified');
    expect((await admin.get('/admin/audit/verify')).json.ok).toBe(true);
  });

  it('exports and deletes personal data while keeping loan records', async () => {
    const alice = await signUp(h, 'Alice', '+639171111111');
    const bob = await signUp(h, 'Bob', '+639172222222');
    await alice.put('/me/profile', {
      displayName: 'Alice',
      handle: 'alice',
      employment: 'Teacher',
      monthlyIncome: 25_000_00,
      bankAccount: 'GCash 0917 111 1111',
    });
    expect((await alice.get('/me/private')).json).toMatchObject({ employment: 'Teacher', bankAccount: 'GCash 0917 111 1111' });
    const id = (await request(alice, bob)).json.id;

    const exported = await alice.get('/me/export');
    expect(exported.json.private.contact).toBe('+639171111111');
    expect(exported.json.loans).toHaveLength(1);

    expect((await alice.del('/me')).status).toBe(409); // open loan
    await alice.post(`/loans/${id}/cancel`);
    expect((await alice.del('/me')).status).toBe(204);
    expect((await alice.get('/me')).status).toBe(401);

    const record = (await bob.get(`/loans/${id}`)).json;
    expect(record.borrower.displayName).toBe('Deleted user');
    expect(record.loan.status).toBe('cancelled');
    expect((await verifyAuditChain(h.deps.db)).ok).toBe(true);
  });
});

describe('rate limits', () => {
  it('limits sign-in codes per phone number', async () => {
    const contact = { channel: 'sms', destination: '+639176666666' };
    const statuses = [];
    for (let i = 0; i < 6; i++) {
      statuses.push(
        (await h.app.inject({ method: 'POST', url: '/api/auth/code', headers: { 'x-csrf': '1' }, payload: contact })).statusCode,
      );
    }
    expect(statuses.slice(0, 5).every((s) => s === 204)).toBe(true);
    expect(statuses[5]).toBe(429);
  });
});
