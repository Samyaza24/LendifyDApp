// Previews use the same rules the server enforces
export { interest, termTotal } from '@lendify/domain';

/** Percent of `total` covered by `part`, 0-100 */
export function progress(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(100, (part / total) * 100);
}
