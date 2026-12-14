const pesoFormat = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 });

/** Whole pesos, e.g. ₱12,345 */
export function peso(amount: bigint | number): string {
  return pesoFormat.format(typeof amount === 'bigint' ? Number(amount) : amount);
}

/** Basis points as a percentage, e.g. 1250 -> "12.5%" */
export function percent(bp: number): string {
  return `${(bp / 100).toLocaleString('en-PH', { maximumFractionDigits: 2 })}%`;
}

export function toDate(ns: bigint): Date {
  return new Date(Number(ns / 1_000_000n));
}

export function formatDate(ns: bigint): string {
  return toDate(ns).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatDateTime(ns: bigint): string {
  return toDate(ns).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

export function relativeTime(ns: bigint, now = Date.now()): string {
  const diffSec = (toDate(ns).getTime() - now) / 1000;
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 31_536_000],
    ['month', 2_592_000],
    ['week', 604_800],
    ['day', 86_400],
    ['hour', 3_600],
    ['minute', 60],
  ];
  for (const [unit, secs] of units) {
    if (Math.abs(diffSec) >= secs) return relative.format(Math.round(diffSec / secs), unit);
  }
  return 'just now';
}

/** Whole days from now until `ns` (negative once past) */
export function daysUntil(ns: bigint, now = Date.now()): number {
  return Math.ceil((toDate(ns).getTime() - now) / 86_400_000);
}

export function shortPrincipal(text: string): string {
  return text.length > 16 ? `${text.slice(0, 5)}…${text.slice(-3)}` : text;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}
