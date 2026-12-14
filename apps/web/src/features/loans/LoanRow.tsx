import type { LoanSummaryDto } from '@lendify/api/dto';
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { Badge, StatusBadge } from '../../components/ui/Badge';
import { Avatar } from '../../components/ui/misc';
import { daysUntil, formatDate, percent, peso } from '../../lib/format';
import { NEXT_ACTION } from '../../lib/labels';

const isLive = (l: LoanSummaryDto) => l.status === 'active' || l.status === 'overdue';

function dueText(loan: LoanSummaryDto): string | null {
  if (!loan.dueAt || !isLive(loan)) return null;
  const days = daysUntil(loan.dueAt);
  if (days < 0) return `${-days} day${days === -1 ? '' : 's'} overdue`;
  if (days === 0) return 'Due today';
  return `Due ${formatDate(loan.dueAt)}`;
}

export function LoanRow({ loan }: { loan: LoanSummaryDto }) {
  const borrowing = loan.viewer === 'borrower';
  const due = dueText(loan);
  return (
    <Link to={`/loans/${loan.id}`} className="flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-surface-muted/60">
      <Avatar name={loan.counterparty.displayName} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">
          {borrowing ? 'From ' : 'To '}
          {loan.counterparty.displayName}
        </p>
        <p className="truncate text-xs text-muted">
          {borrowing ? 'Borrowing' : 'Lending'} · {loan.durationDays} days at {percent(loan.rateBp)}
          {loan.purpose && ` · ${loan.purpose}`}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <span className="text-sm font-semibold tabular-nums">{peso(isLive(loan) ? loan.amounts.remaining : loan.amount)}</span>
        {loan.nextAction ? (
          <Badge tone="warn">{NEXT_ACTION[loan.nextAction]}</Badge>
        ) : due ? (
          <span className="text-xs text-muted">{due}</span>
        ) : (
          <StatusBadge status={loan.status} />
        )}
      </div>
      <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
    </Link>
  );
}
