// Integer centavo arithmetic.

import type { Centavos } from './types.ts';

/** round(a × num / den), half up, in BigInt. Inputs must be non-negative. */
export function mulDiv(a: Centavos, num: number | bigint, den: number | bigint): Centavos {
  const d = BigInt(den);
  return Number((BigInt(a) * BigInt(num) * 2n + d) / (2n * d));
}

/** Split `total` into `n` rounded parts; the last absorbs the remainder */
export function splitEven(total: Centavos, n: number): Centavos[] {
  let each = mulDiv(total, 1, n);
  if (each * (n - 1) > total) each = Math.floor(total / n);
  const parts = Array.from({ length: n }, () => each);
  parts[n - 1] = total - each * (n - 1);
  return parts;
}

export const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

export function formatPeso(centavos: Centavos): string {
  return `₱${(centavos / 100).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
