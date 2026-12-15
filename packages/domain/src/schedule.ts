// Repayment schedule generation. Sunday due dates move to Monday; holidays are not handled.

import { addDays, addMonths, civil, daysBetween, lastDayOfMonth, weekday, yearMonthDay } from './dates.ts';
import { mulDiv, splitEven } from './money.ts';
import type { CivilDate, Frequency, Installment, LoanTerms } from './types.ts';

/** Months per period as [numerator, denominator] */
export const PERIOD_MONTHS: Record<Frequency, [number, number]> = {
  weekly: [3, 13], // 12/52
  semi_monthly: [1, 2],
  monthly: [1, 1],
};

/** Minimum days from release to the first semi-monthly due date (15th or month-end) */
export const SEMI_MONTHLY_MIN_FIRST_DAYS = 10;

function skipSunday(d: CivilDate): CivilDate {
  return weekday(d) === 0 ? addDays(d, 1) : d;
}

export function dueDates(releaseDate: CivilDate, frequency: Frequency, count: number): CivilDate[] {
  const dates: CivilDate[] = [];
  if (frequency === 'weekly') {
    for (let k = 1; k <= count; k++) dates.push(addDays(releaseDate, 7 * k));
  } else if (frequency === 'monthly') {
    for (let k = 1; k <= count; k++) dates.push(addMonths(releaseDate, k));
  } else {
    let [y, m] = yearMonthDay(releaseDate);
    while (dates.length < count) {
      for (const day of [15, lastDayOfMonth(y, m)]) {
        const d = civil(y, m, day);
        if (dates.length < count && daysBetween(releaseDate, d) >= SEMI_MONTHLY_MIN_FIRST_DAYS) dates.push(d);
      }
      [y, m] = m === 12 ? [y + 1, 1] : [y, m + 1];
    }
  }
  return dates.map(skipSunday);
}

function periodInterest(balance: number, terms: LoanTerms): number {
  const [num, den] = PERIOD_MONTHS[terms.frequency];
  return mulDiv(balance, terms.ratePerMonthBp * num, 10_000 * den);
}

/** Add-on interest: principal × monthly rate × term in months */
export function flatInterest(terms: Pick<LoanTerms, 'principal' | 'ratePerMonthBp' | 'installments' | 'frequency'>): number {
  const [num, den] = PERIOD_MONTHS[terms.frequency];
  return mulDiv(terms.principal, terms.ratePerMonthBp * terms.installments * num, 10_000 * den);
}

/** Flat: even principal and interest splits. Diminishing: level payments on the remaining balance. The last installment absorbs rounding. */
export function buildSchedule(terms: LoanTerms, releaseDate: CivilDate): Installment[] {
  const dates = dueDates(releaseDate, terms.frequency, terms.installments);
  const n = terms.installments;

  if (terms.method === 'flat') {
    const principal = splitEven(terms.principal, n);
    const interest = splitEven(flatInterest(terms), n);
    return dates.map((dueDate, i) => ({
      number: i + 1,
      dueDate,
      principal: principal[i]!,
      interest: interest[i]!,
      amount: principal[i]! + interest[i]!,
    }));
  }

  const [num, den] = PERIOD_MONTHS[terms.frequency];
  const r = (terms.ratePerMonthBp / 10_000) * (num / den);
  const payment = r === 0 ? Math.round(terms.principal / n) : Math.round((terms.principal * r) / (1 - (1 + r) ** -n));
  let balance = terms.principal;
  return dates.map((dueDate, i) => {
    const interest = periodInterest(balance, terms);
    const principal = i === n - 1 ? balance : Math.min(balance, Math.max(0, payment - interest));
    balance -= principal;
    return { number: i + 1, dueDate, principal, interest, amount: principal + interest };
  });
}
