import { cx } from '../../lib/cx';

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={cx('size-8', className)} aria-hidden>
      <rect width="64" height="64" rx="16" className="fill-accent" />
      <path d="M22 16v28h20" fill="none" className="stroke-accent-fg" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="43" cy="22" r="5" className="fill-accent-fg opacity-60" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark />
      <span className="text-lg font-semibold tracking-tight">Lendify</span>
    </span>
  );
}
