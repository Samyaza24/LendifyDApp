// Truth in Lending disclosure figures.

import { daysBetween } from './dates.ts';
import { sum } from './money.ts';
import { fees } from './products.ts';
import type { Centavos, CivilDate, Installment, LoanTerms } from './types.ts';

const DAYS_PER_MONTH = 365 / 12;

export interface Disclosure {
  principal: Centavos;
  fees: { name: string; amount: Centavos }[];
  totalFees: Centavos;
  netProceeds: Centavos;
  totalInterest: Centavos;
  /** Interest + fees */
  financeCharge: Centavos;
  totalPayments: Centavos;
  /** Effective interest rate per month as a fraction (0.0412 = 4.12%) */
  eirMonthly: number;
  eirAnnual: number;
}

/** IRR of net proceeds at release against installments on their due dates, in months of 365/12 days */
export function effectiveMonthlyRate(netProceeds: Centavos, releaseDate: CivilDate, schedule: Installment[]): number {
  const flows = schedule.map((i) => ({ t: daysBetween(releaseDate, i.dueDate) / DAYS_PER_MONTH, amount: i.amount }));
  const pv = (r: number) => flows.reduce((acc, f) => acc + f.amount / (1 + r) ** f.t, 0);
  if (pv(0) <= netProceeds) return 0;
  let lo = 0;
  let hi = 1;
  while (pv(hi) > netProceeds) hi *= 2;
  for (let k = 0; k < 200 && hi - lo > 1e-12; k++) {
    const mid = (lo + hi) / 2;
    if (pv(mid) > netProceeds) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function disclose(terms: LoanTerms, releaseDate: CivilDate, schedule: Installment[]): Disclosure {
  const feeLines = fees(terms);
  const totalFees = sum(feeLines.map((f) => f.amount));
  const netProceeds = terms.principal - totalFees;
  const totalInterest = sum(schedule.map((i) => i.interest));
  const eirMonthly = effectiveMonthlyRate(netProceeds, releaseDate, schedule);
  return {
    principal: terms.principal,
    fees: feeLines,
    totalFees,
    netProceeds,
    totalInterest,
    financeCharge: totalInterest + totalFees,
    totalPayments: sum(schedule.map((i) => i.amount)),
    eirMonthly,
    eirAnnual: eirMonthly * 12,
  };
}
