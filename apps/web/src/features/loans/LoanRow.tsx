import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { LoanStatus, Viewer, type LoanSummary } from '../../bindings/lendify_backend';
import { Badge, StatusBadge } from '../../components/ui/Badge';
import { Avatar } from '../../components/ui/misc';
import { daysUntil, formatDate, percent, peso } from '../../lib/format';
import { NEXT_ACTION } from '../../lib/labels';

function dueText(loan: LoanSummary): string | null {
  if (!loan.due_date || ![LoanStatus.Active, LoanStatus.Incomplete].includes(loan.status)) return null;
  const days = daysUntil(loan.due_date);
  if (days < 0) return `${-days} day${days === -1 ? '' : 's'} overdue`;
  if (days === 0) return 'Due today';
  return `Due ${formatDate(loan.due_date)}`;
}

export function LoanRow({ loan }: { loan: LoanSummary }) {
  const borrowing = loan.viewer === Viewer.Borrower;
  const due = dueText(loan);
  const live = [LoanStatus.Active, LoanStatus.Incomplete].includes(loan.status);

  return (
    <Link to={`/loans/${loan.id}`} className="flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-surface-muted/60">
      <Avatar name={loan.counterparty_name} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">
          {borrowing ? 'From ' : 'To '}
          {loan.counterparty_name}
        </p>
        <p className="truncate text-xs text-muted">
          {borrowing ? 'Borrowing' : 'Lending'} · {loan.duration_days} days at {percent(loan.rate_bp)}
          {loan.purpose && ` · ${loan.purpose}`}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <span className="text-sm font-semibold tabular-nums">{peso(live ? loan.amounts.remaining : loan.amount)}</span>
        {loan.next_action ? <Badge tone="warn">{NEXT_ACTION[loan.next_action]}</Badge> : due ? <span className="text-xs text-muted">{due}</span> : <StatusBadge status={loan.status} />}
      </div>
      <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
    </Link>
  );
}
