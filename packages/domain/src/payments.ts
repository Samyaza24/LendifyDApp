// Loan ledger: replays payments over the schedule to derive balances, penalties and days past due.

import { addDays, daysBetween, maxDate } from './dates.ts';
import { mulDiv, sum } from './money.ts';
import type { Centavos, CivilDate, Installment, Loan } from './types.ts';

export interface InstallmentState extends Installment {
  principalPaid: Centavos;
  interestPaid: Centavos;
  interestWaived: Centavos;
  penalty: Centavos;
  penaltyPaid: Centavos;
  /** Date principal and interest were fully paid */
  paidOn: CivilDate | null;
}

export interface Ledger {
  asOf: CivilDate;
  installments: InstallmentState[];
  principalPaid: Centavos;
  interestPaid: Centavos;
  penaltyPaid: Centavos;
  interestWaived: Centavos;
  penaltyAccrued: Centavos;
  principalBalance: Centavos;
  interestBalance: Centavos;
  penaltyBalance: Centavos;
  /** All unpaid principal, interest and penalties */
  outstanding: Centavos;
  /** Unpaid amounts of installments due on or before `asOf`, plus penalties */
  dueNow: Centavos;
  /** Days since the oldest unpaid due date; 0 when current */
  dpd: number;
  /** Payments in excess of everything owed */
  unapplied: Centavos;
}

export type LedgerLoan = Pick<Loan, 'terms' | 'schedule' | 'payments' | 'releaseDate'>;

/** Unpaid principal + interest of an installment */
export const unpaid = (i: InstallmentState) => i.principal + i.interest - i.principalPaid - i.interestPaid - i.interestWaived;

/**
 * Ledger as of `asOf`. Payments are applied in date order, each installment oldest first:
 * penalty → interest → principal. Penalties accrue daily at `rateBp`/30 per day on the
 * unpaid installment amount once `graceDays` have passed, up to `capBp` of the principal.
 */
export function ledger(loan: LedgerLoan, asOf: CivilDate): Ledger {
  const { penalty, principal } = loan.terms;
  const cap = mulDiv(principal, penalty.capBp, 10_000);
  const items: InstallmentState[] = loan.schedule.map((i) => ({
    ...i,
    principalPaid: 0,
    interestPaid: 0,
    interestWaived: 0,
    penalty: 0,
    penaltyPaid: 0,
    paidOn: null,
  }));
  let penaltyTotal = 0;
  let unapplied = 0;

  const accrue = (from: CivilDate, to: CivilDate) => {
    for (const i of items) {
      const days = daysBetween(maxDate(from, addDays(i.dueDate, penalty.graceDays)), to);
      const base = unpaid(i);
      if (days <= 0 || base <= 0) continue;
      const add = Math.min(mulDiv(base, penalty.rateBp * days, 10_000 * 30), cap - penaltyTotal);
      i.penalty += add;
      penaltyTotal += add;
    }
  };

  const waive = (rebate: Centavos, date: CivilDate) => {
    for (let k = items.length - 1; k >= 0 && rebate > 0; k--) {
      const i = items[k]!;
      const w = Math.min(rebate, i.interest - i.interestPaid - i.interestWaived);
      i.interestWaived += w;
      rebate -= w;
      if (i.paidOn === null && unpaid(i) === 0) i.paidOn = date;
    }
  };

  const pay = (amount: Centavos, date: CivilDate) => {
    for (const i of items) {
      if (amount <= 0) break;
      const toPenalty = Math.min(amount, i.penalty - i.penaltyPaid);
      i.penaltyPaid += toPenalty;
      amount -= toPenalty;
      const toInterest = Math.min(amount, i.interest - i.interestPaid - i.interestWaived);
      i.interestPaid += toInterest;
      amount -= toInterest;
      const toPrincipal = Math.min(amount, i.principal - i.principalPaid);
      i.principalPaid += toPrincipal;
      amount -= toPrincipal;
      if (i.paidOn === null && unpaid(i) === 0) i.paidOn = date;
    }
    unapplied += amount;
  };

  const payments = loan.payments
    .filter((p) => p.status !== 'reversed' && p.date <= asOf)
    .sort((a, b) => (a.date === b.date ? a.index - b.index : a.date < b.date ? -1 : 1));

  let cursor = loan.releaseDate ?? asOf;
  for (const p of payments) {
    accrue(cursor, p.date);
    waive(p.rebate, p.date);
    pay(p.amount, p.date);
    cursor = maxDate(cursor, p.date);
  }
  accrue(cursor, asOf);

  const principalPaid = sum(items.map((i) => i.principalPaid));
  const interestPaid = sum(items.map((i) => i.interestPaid));
  const penaltyPaid = sum(items.map((i) => i.penaltyPaid));
  const interestWaived = sum(items.map((i) => i.interestWaived));
  const principalBalance = sum(items.map((i) => i.principal)) - principalPaid;
  const interestBalance = sum(items.map((i) => i.interest)) - interestPaid - interestWaived;
  const penaltyBalance = penaltyTotal - penaltyPaid;
  const oldest = items.find((i) => unpaid(i) > 0 && i.dueDate < asOf);

  return {
    asOf,
    installments: items,
    principalPaid,
    interestPaid,
    penaltyPaid,
    interestWaived,
    penaltyAccrued: penaltyTotal,
    principalBalance,
    interestBalance,
    penaltyBalance,
    outstanding: principalBalance + interestBalance + penaltyBalance,
    dueNow: sum(items.filter((i) => i.dueDate <= asOf).map(unpaid)) + penaltyBalance,
    dpd: oldest ? daysBetween(oldest.dueDate, asOf) : 0,
    unapplied,
  };
}

export interface PayoffQuote {
  /** Amount that closes the loan on `asOf` */
  amount: Centavos;
  /** Interest waived under `waive_future_interest` */
  rebate: Centavos;
}

/** Under `waive_future_interest`, interest is waived for installments after the current period */
export function payoffQuote(loan: LedgerLoan, asOf: CivilDate): PayoffQuote {
  const l = ledger(loan, asOf);
  let rebate = 0;
  if (loan.terms.payoffRule === 'waive_future_interest') {
    const future = l.installments.filter((i) => i.dueDate > asOf).slice(1);
    rebate = sum(future.map((i) => i.interest - i.interestPaid - i.interestWaived));
  }
  return { amount: l.outstanding - rebate, rebate };
}
