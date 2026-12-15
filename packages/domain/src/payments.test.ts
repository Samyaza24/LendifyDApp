import { describe, expect, it } from 'vitest';
import { agingBucket, portfolioAtRisk } from './delinquency.ts';
import { ledger, payoffQuote, type LedgerLoan } from './payments.ts';
import { termsFrom } from './products.ts';
import { buildSchedule } from './schedule.ts';
import { SALARY } from './test-fixtures.ts';
import type { Payment, Product } from './types.ts';

const RELEASE = '2026-01-05';

function loanWith(payments: Partial<Payment>[], product: Product = SALARY): LedgerLoan {
  const terms = termsFrom(product, 10_000_00, 6);
  return {
    terms,
    releaseDate: RELEASE,
    schedule: buildSchedule(terms, RELEASE),
    payments: payments.map((p, index) => ({
      index,
      date: RELEASE,
      amount: 0,
      method: 'cash',
      reference: '',
      receiptNo: `OR-${index}`,
      rebate: 0,
      status: 'posted',
      postedBy: 'staff',
      postedAt: 0,
      remittedBy: null,
      remittedAt: null,
      reversedBy: null,
      reversedAt: null,
      reverseReason: null,
      ...p,
    })),
  };
}

describe('penalties and days past due', () => {
  it('no penalty within the grace period', () => {
    const l = ledger(loanWith([]), '2026-02-08');
    expect(l.penaltyAccrued).toBe(0);
    expect(l.dpd).toBe(3);
    expect(l.dueNow).toBe(1_966_67);
  });

  it('accrues 5%/month on the overdue installment after grace', () => {
    // 1,966.67 × 5% / 30 × 10 days
    const l = ledger(loanWith([]), '2026-02-18');
    expect(l.penaltyAccrued).toBe(32_78);
    expect(l.dpd).toBe(13);
    expect(l.dueNow).toBe(1_966_67 + 32_78);
  });

  it('a payment goes to penalty, then interest, then principal', () => {
    const loan = loanWith([{ date: '2026-02-20', amount: 2_000_00 }]);
    const l = ledger(loan, '2026-02-20');
    const first = l.installments[0]!;
    expect(first.penaltyPaid).toBe(39_33);
    expect(first.interestPaid).toBe(300_00);
    expect(first.principalPaid).toBe(1_660_67);
    expect(first.paidOn).toBeNull();
    expect(l.dpd).toBe(15);
    // Penalty keeps accruing only on the ₱6.00 still unpaid
    expect(ledger(loan, '2026-02-25').penaltyAccrued).toBe(39_33 + 5);
  });

  it('advance payments go to the next installments', () => {
    const l = ledger(loanWith([{ date: '2026-02-05', amount: 4_000_00 }]), '2026-03-10');
    expect(l.installments[0]!.paidOn).toBe('2026-02-05');
    expect(l.installments[1]!.paidOn).toBe('2026-02-05');
    expect(l.installments[2]!.interestPaid).toBe(66_66);
    expect(l.dpd).toBe(0);
    expect(l.penaltyAccrued).toBe(0);
  });

  it('ignores reversed payments and payments after the as-of date', () => {
    const loan = loanWith([
      { date: '2026-02-05', amount: 1_966_67, status: 'reversed' },
      { date: '2026-02-06', amount: 1_966_67 },
    ]);
    expect(ledger(loan, '2026-02-05').principalPaid).toBe(0);
    expect(ledger(loan, '2026-02-06').principalPaid).toBe(1_666_67);
  });

  it('caps total penalties', () => {
    expect(ledger(loanWith([]), '2027-12-31').penaltyAccrued).toBe(3_000_00);
  });
});

describe('payoff', () => {
  it('full_interest charges all scheduled interest', () => {
    expect(payoffQuote(loanWith([]), '2026-02-05')).toEqual({ amount: 11_800_00, rebate: 0 });
  });

  it('waive_future_interest waives interest after the current period', () => {
    const loan = loanWith([], { ...SALARY, payoffRule: 'waive_future_interest' });
    const quote = payoffQuote(loan, '2026-02-05');
    expect(quote).toEqual({ amount: 11_800_00 - 4 * 300_00, rebate: 4 * 300_00 });
    loan.payments.push({ ...loanWith([{}]).payments[0]!, date: '2026-02-05', amount: quote.amount, rebate: quote.rebate });
    expect(ledger(loan, '2026-02-05').outstanding).toBe(0);
  });
});

describe('delinquency', () => {
  it('buckets and PAR', () => {
    expect([0, 1, 30, 31, 90, 91].map(agingBucket)).toEqual(['current', '1-30', '1-30', '31-60', '61-90', '91+']);
    const book = [
      { principalBalance: 60_00, dpd: 0 },
      { principalBalance: 30_00, dpd: 31 },
      { principalBalance: 10_00, dpd: 95 },
    ];
    expect(portfolioAtRisk(book, 30)).toBeCloseTo(0.4);
    expect(portfolioAtRisk(book, 90)).toBeCloseTo(0.1);
    expect(portfolioAtRisk([], 30)).toBe(0);
  });
});
