// Aging buckets and portfolio-at-risk.

import { sum } from './money.ts';
import type { Centavos } from './types.ts';

export const AGING_BUCKETS = ['current', '1-30', '31-60', '61-90', '91+'] as const;
export type AgingBucket = (typeof AGING_BUCKETS)[number];

export function agingBucket(dpd: number): AgingBucket {
  if (dpd <= 0) return 'current';
  if (dpd <= 30) return '1-30';
  if (dpd <= 60) return '31-60';
  if (dpd <= 90) return '61-90';
  return '91+';
}

export interface PortfolioItem {
  principalBalance: Centavos;
  dpd: number;
}

/** PAR: share of outstanding principal on loans more than `days` past due (0 when the portfolio is empty) */
export function portfolioAtRisk(items: readonly PortfolioItem[], days: number): number {
  const total = sum(items.map((i) => i.principalBalance));
  if (total === 0) return 0;
  return sum(items.filter((i) => i.dpd > days).map((i) => i.principalBalance)) / total;
}

/** Default minimum days past due before a manager may write a loan off */
export const DEFAULT_WRITE_OFF_DPD = 180;
