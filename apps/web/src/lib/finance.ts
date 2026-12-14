// Mirror of src/lendify_backend/src/finance.rs, for previews before anything is
// sent. Amounts the app shows for an existing loan come from the canister.
//
//   interest = amount * rate_bp * days / (365 * 10_000), rounded to the nearest peso

const DENOMINATOR = 3_650_000n;

export function interest(amount: bigint, rateBp: number, days: number): bigint {
  const n = amount * BigInt(rateBp) * BigInt(days);
  return (n + DENOMINATOR / 2n) / DENOMINATOR;
}

export function termTotal(amount: bigint, rateBp: number, days: number): bigint {
  return amount + interest(amount, rateBp, days);
}

/** Percent of `total` covered by `part`, 0-100 */
export function progress(part: bigint, total: bigint): number {
  if (total <= 0n) return 0;
  return Math.min(100, Number((part * 10_000n) / total) / 100);
}
