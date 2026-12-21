import { formatPeso } from '@lendify/domain';

/** Centavos as pesos: ₱3,000 or ₱3,029.59 (centavos only when there are any) */
export function peso(centavos: number): string {
  return centavos % 100 === 0 ? `₱${(centavos / 100).toLocaleString('en-PH')}` : formatPeso(centavos);
}

/** A peso amount typed by a person ("3,000.50") as centavos, or null */
export function parsePeso(text: string): number | null {
  const clean = text.replace(/[,\s₱]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

/** 'YYYY-MM-DD' business date for display: "Feb 5, 2026" */
export function formatCivil(date: string | null | undefined): string {
  if (!date) return '—';
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).toLocaleDateString('en-PH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

/** Today's date in Manila as 'YYYY-MM-DD' */
export function todayManila(now = Date.now()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function formatDateTime(ms: number): string {
  return new Date(ms).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

export function relativeTime(ms: number, now = Date.now()): string {
  const diffSec = (ms - now) / 1000;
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
