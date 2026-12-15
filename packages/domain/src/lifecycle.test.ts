import { describe, expect, it } from 'vitest';
import { DomainError } from './errors.ts';
import {
  apply,
  appraiseCollateral,
  approve,
  cancel,
  canonicalTerms,
  closeAsRestructured,
  forecloseCollateral,
  markSigned,
  newApplication,
  postPayment,
  prepareDocuments,
  reject,
  release,
  remitPayment,
  reversePayment,
  submit,
  updateApplication,
  writeOff,
  type PaymentInput,
} from './lifecycle.ts';
import { ledger, payoffQuote } from './payments.ts';
import { can } from './roles.ts';
import {
  ADMIN,
  CASHIER,
  COLLECTOR,
  MANAGER,
  NOW,
  OFFICER,
  RELEASE,
  SALARY,
  SECURED,
  WEEKLY,
  application,
  approved,
  kindOf,
  released,
  run,
  sha256,
} from './test-fixtures.ts';

const VEHICLE = { kind: 'vehicle', description: '2019 Honda Click 125', documentRef: 'CR 12345' } as const;

const pay = (amount: number, date = '2026-02-05', payoff = false): PaymentInput => ({
  date,
  amount,
  method: 'cash',
  reference: '',
  receiptNo: `OR-${amount}-${date}`,
  payoff,
});

describe('application', () => {
  it('snapshots the product terms', () => {
    const loan = newApplication('loan-1', application(), SALARY, OFFICER, NOW);
    expect(loan.status).toBe('draft');
    expect(loan.terms).toMatchObject({ productId: SALARY.id, principal: 10_000_00, installments: 6, ratePerMonthBp: 300 });
    expect(loan.preparedBy).toBe(OFFICER.id);
  });

  it('must fit the product', () => {
    expect(kindOf(() => newApplication('l', application({ principal: 1_000_00 }), SALARY, OFFICER, NOW))).toBe('invalid');
    expect(kindOf(() => newApplication('l', application({ installments: 24 }), SALARY, OFFICER, NOW))).toBe('invalid');
    expect(kindOf(() => newApplication('l', application({ installments: 24 }), WEEKLY, OFFICER, NOW))).toBe('invalid');
    expect(kindOf(() => newApplication('l', application({ installments: 24, coMakerIds: ['client-1'] }), WEEKLY, OFFICER, NOW))).toBe(
      'invalid',
    );
    expect(
      kindOf(() => newApplication('l', application({ installments: 24, coMakerIds: ['client-2'] }), WEEKLY, OFFICER, NOW)),
    ).toBeUndefined();
    expect(kindOf(() => newApplication('l', application(), SECURED, OFFICER, NOW))).toBe('invalid');
    expect(kindOf(() => newApplication('l', application(), { ...SALARY, active: false }, OFFICER, NOW))).toBe('invalid');
  });

  it('only lending staff prepare loans; restructures need a manager', () => {
    expect(kindOf(() => newApplication('l', application(), SALARY, CASHIER, NOW))).toBe('forbidden');
    expect(kindOf(() => newApplication('l', application({ restructureOf: 'old' }), SALARY, OFFICER, NOW))).toBe('forbidden');
    expect(kindOf(() => newApplication('l', application({ restructureOf: 'old' }), SALARY, MANAGER, NOW))).toBeUndefined();
  });

  it('drafts can be edited; changing collateral clears the appraisal', () => {
    const loan = newApplication('loan-1', application({ collateral: VEHICLE }), SECURED, OFFICER, NOW);
    run(loan, (l) => appraiseCollateral(l, OFFICER, 50_000_00, NOW));
    run(loan, (l) => updateApplication(l, { ...application({ collateral: VEHICLE, principal: 20_000_00 }) }, SECURED, OFFICER, NOW));
    expect(loan.collateral?.appraisedValue).toBe(50_000_00);
    run(loan, (l) => updateApplication(l, application({ collateral: { ...VEHICLE, documentRef: 'CR 999' } }), SECURED, OFFICER, NOW));
    expect(loan.collateral?.appraisedValue).toBeNull();
  });

  it('a failed rule leaves the loan untouched', () => {
    const loan = newApplication('loan-1', application(), SALARY, OFFICER, NOW);
    const before = structuredClone(loan);
    expect(() => apply(loan, (l) => approve(l, MANAGER, NOW))).toThrow(DomainError);
    expect(loan).toEqual(before);
  });
});

describe('approval', () => {
  const submitted = (principal = 10_000_00) => {
    const loan = newApplication('loan-1', application({ principal }), SALARY, OFFICER, NOW);
    run(loan, (l) => submit(l, OFFICER, 'CI done', NOW));
    return loan;
  };

  it('needs credit notes to submit', () => {
    const loan = newApplication('loan-1', application(), SALARY, OFFICER, NOW);
    expect(kindOf(() => run(loan, (l) => submit(l, OFFICER, '  ', NOW)))).toBe('invalid');
  });

  it('maker-checker and approval limits', () => {
    const own = newApplication('loan-1', application(), SALARY, MANAGER, NOW);
    run(own, (l) => submit(l, MANAGER, 'CI done', NOW));
    expect(kindOf(() => run(own, (l) => approve(l, MANAGER, NOW)))).toBe('forbidden');

    expect(kindOf(() => run(submitted(), (l) => approve(l, OFFICER, NOW)))).toBe('forbidden');
    expect(kindOf(() => run(submitted(60_000_00), (l) => approve(l, MANAGER, NOW)))).toBe('forbidden');

    const big = submitted(60_000_00);
    run(big, (l) => approve(l, ADMIN, NOW));
    expect(big.status).toBe('approved');
    expect(big.approvedBy).toBe(ADMIN.id);
  });

  it('rejects with a reason', () => {
    const loan = submitted();
    expect(kindOf(() => run(loan, (l) => reject(l, MANAGER, '', NOW)))).toBe('invalid');
    run(loan, (l) => reject(l, MANAGER, 'Income too low', NOW));
    expect(loan.status).toBe('rejected');
  });

  it('secured loans need an appraisal within the LTV limit', () => {
    const loan = newApplication('loan-1', application({ principal: 80_000_00, collateral: VEHICLE }), SECURED, OFFICER, NOW);
    expect(kindOf(() => run(loan, (l) => submit(l, OFFICER, 'CI done', NOW)))).toBe('conflict');
    run(loan, (l) => appraiseCollateral(l, OFFICER, 100_000_00, NOW));
    expect(kindOf(() => run(loan, (l) => submit(l, OFFICER, 'CI done', NOW)))).toBe('conflict');
    run(loan, (l) => appraiseCollateral(l, OFFICER, 120_000_00, NOW));
    run(loan, (l) => submit(l, OFFICER, 'CI done', NOW));
    expect(loan.status).toBe('submitted');
  });
});

describe('signing and release', () => {
  it('runs from approval to an active loan', () => {
    const loan = approved();
    run(loan, (l) => prepareDocuments(l, OFFICER, RELEASE, RELEASE, sha256, NOW));
    expect(loan.schedule).toHaveLength(6);
    expect(loan.termsHash).toBe(sha256(canonicalTerms(loan)));
    run(loan, (l) => markSigned(l, OFFICER, l.termsHash!, NOW));
    expect(loan.status).toBe('for_release');
    const net = run(loan, (l) => release(l, CASHIER, { method: 'gcash', reference: 'GC-1' }, RELEASE, NOW));
    expect(net).toBe(9_700_00);
    expect(loan.status).toBe('active');
    expect(loan.release).toMatchObject({ method: 'gcash', by: CASHIER.id });
  });

  it('rejects outdated documents and re-preparing voids the signature', () => {
    const loan = approved();
    run(loan, (l) => prepareDocuments(l, OFFICER, RELEASE, RELEASE, sha256, NOW));
    const old = loan.termsHash!;
    expect(kindOf(() => run(loan, (l) => markSigned(l, OFFICER, sha256('other'), NOW)))).toBe('conflict');
    run(loan, (l) => markSigned(l, OFFICER, old, NOW));
    run(loan, (l) => prepareDocuments(l, OFFICER, '2026-01-07', RELEASE, sha256, NOW));
    expect(loan.status).toBe('approved');
    expect(loan.termsHash).not.toBe(old);
    expect(kindOf(() => run(loan, (l) => markSigned(l, OFFICER, old, NOW)))).toBe('conflict');
  });

  it('releases only on the documented date, by the cashier', () => {
    const loan = approved();
    expect(kindOf(() => run(loan, (l) => prepareDocuments(l, OFFICER, '2026-01-04', RELEASE, sha256, NOW)))).toBe('invalid');
    run(loan, (l) => prepareDocuments(l, OFFICER, RELEASE, RELEASE, sha256, NOW));
    run(loan, (l) => markSigned(l, OFFICER, l.termsHash!, NOW));
    expect(kindOf(() => run(loan, (l) => release(l, OFFICER, { method: 'cash', reference: '' }, RELEASE, NOW)))).toBe('forbidden');
    expect(kindOf(() => run(loan, (l) => release(l, CASHIER, { method: 'cash', reference: '' }, '2026-01-06', NOW)))).toBe('conflict');
    expect(kindOf(() => run(loan, (l) => release(l, CASHIER, { method: 'restructure', reference: '' }, RELEASE, NOW)))).toBe('invalid');
  });

  it('holds collateral at release', () => {
    const loan = released(SECURED, { principal: 50_000_00, collateral: VEHICLE });
    expect(loan.collateral?.status).toBe('held');
  });

  it('cancels before release only', () => {
    const loan = approved();
    run(loan, (l) => cancel(l, OFFICER, 'Client withdrew', NOW));
    expect(loan.status).toBe('cancelled');
    expect(kindOf(() => run(released(), (l) => cancel(l, MANAGER, 'x', NOW)))).toBe('conflict');
  });
});

describe('payments', () => {
  it('collectors collect for remittance; someone else remits', () => {
    const loan = released();
    const { index } = run(loan, (l) => postPayment(l, COLLECTOR, pay(1_966_67), '2026-02-05', NOW));
    expect(loan.payments[index]!.status).toBe('for_remittance');
    expect(ledger(loan, '2026-02-05').installments[0]!.paidOn).toBe('2026-02-05');
    expect(kindOf(() => run(loan, (l) => remitPayment(l, COLLECTOR, index, NOW)))).toBe('forbidden');
    run(loan, (l) => remitPayment(l, CASHIER, index, NOW));
    expect(loan.payments[index]).toMatchObject({ status: 'posted', remittedBy: CASHIER.id });
  });

  it('refuses future dates, overpayments and missing receipts', () => {
    const loan = released();
    expect(kindOf(() => run(loan, (l) => postPayment(l, CASHIER, pay(100_00, '2026-02-06'), '2026-02-05', NOW)))).toBe('invalid');
    expect(kindOf(() => run(loan, (l) => postPayment(l, CASHIER, pay(12_000_00), '2026-02-05', NOW)))).toBe('invalid');
    expect(kindOf(() => run(loan, (l) => postPayment(l, CASHIER, { ...pay(100_00), receiptNo: ' ' }, '2026-02-05', NOW)))).toBe('invalid');
    expect(kindOf(() => run(loan, (l) => postPayment(l, OFFICER, pay(100_00), '2026-02-05', NOW)))).toBe('forbidden');
  });

  it('closes when fully paid; a reversal reopens it', () => {
    const loan = released(SECURED, { principal: 50_000_00, collateral: VEHICLE });
    const total = ledger(loan, '2026-02-05').outstanding;
    const { index, closed } = run(loan, (l) => postPayment(l, CASHIER, pay(total), '2026-02-05', NOW));
    expect(closed).toBe(true);
    expect(loan.status).toBe('closed');
    expect(loan.collateral?.status).toBe('released');

    expect(kindOf(() => run(loan, (l) => reversePayment(l, CASHIER, index, 'Bounced check', '2026-02-06', NOW)))).toBe('forbidden');
    run(loan, (l) => reversePayment(l, MANAGER, index, 'Bounced check', '2026-02-06', NOW));
    expect(loan.status).toBe('active');
    expect(loan.collateral?.status).toBe('held');
    expect(loan.events.at(-1)?.kind.type).toBe('reopened');
  });

  it('a payoff must match the quote and closes the loan', () => {
    const loan = released(SECURED, { principal: 50_000_00, collateral: VEHICLE });
    const quote = payoffQuote(loan, '2026-02-05');
    expect(quote.rebate).toBeGreaterThan(0);
    expect(kindOf(() => run(loan, (l) => postPayment(l, CASHIER, pay(quote.amount - 1, '2026-02-05', true), '2026-02-05', NOW)))).toBe(
      'invalid',
    );
    const { closed } = run(loan, (l) => postPayment(l, CASHIER, pay(quote.amount, '2026-02-05', true), '2026-02-05', NOW));
    expect(closed).toBe(true);
    expect(loan.payments[0]!.rebate).toBe(quote.rebate);
  });
});

describe('write-off and restructure', () => {
  it('writes off at the minimum days past due; recoveries are still posted', () => {
    const loan = released(SECURED, { principal: 50_000_00, collateral: VEHICLE });
    expect(kindOf(() => run(loan, (l) => writeOff(l, MANAGER, '2026-03-01', 180, NOW)))).toBe('conflict');
    run(loan, (l) => writeOff(l, MANAGER, '2026-09-01', 180, NOW));
    expect(loan.status).toBe('written_off');
    run(loan, (l) => postPayment(l, CASHIER, pay(1_000_00, '2026-09-02'), '2026-09-02', NOW));
    expect(loan.status).toBe('written_off');
    run(loan, (l) => forecloseCollateral(l, MANAGER, NOW));
    expect(loan.collateral?.status).toBe('foreclosed');
  });

  it('closes the old loan as restructured', () => {
    const loan = released();
    run(loan, (l) => closeAsRestructured(l, CASHIER.id, 'loan-2', NOW));
    expect(loan.status).toBe('restructured');
    expect(loan.events.at(-1)?.kind).toEqual({ type: 'restructured', into: 'loan-2' });
  });
});

describe('roles', () => {
  it('maps permissions', () => {
    expect(can('collector', 'payment.post')).toBe(true);
    expect(can('collector', 'payment.remit')).toBe(false);
    expect(can('officer', 'loan.approve')).toBe(false);
    expect(can('admin', 'staff.manage')).toBe(true);
  });
});
