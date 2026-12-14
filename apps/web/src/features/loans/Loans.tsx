import { FileText, Send } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { useLoans, type LoanView } from '../../api/hooks';
import { ButtonLink } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState, ErrorState, PageHeader, Skeleton } from '../../components/ui/misc';
import { cx } from '../../lib/cx';
import { LoanRow } from './LoanRow';

const VIEWS: { view: LoanView; label: string }[] = [
  { view: 'open', label: 'Open' },
  { view: 'borrowing', label: 'Borrowing' },
  { view: 'lending', label: 'Lending' },
  { view: 'closed', label: 'Closed' },
];

export function Loans() {
  const [params, setParams] = useSearchParams();
  const requested = params.get('view');
  const view: LoanView = VIEWS.some((v) => v.view === requested) ? (requested as LoanView) : 'open';
  const loans = useLoans(view);
  const shown = loans.data?.items ?? [];
  const label = VIEWS.find((v) => v.view === view)!.label;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Loans"
        description="Everything you have borrowed or lent."
        action={
          <ButtonLink to="/borrow" size="sm">
            <Send className="size-4" /> New request
          </ButtonLink>
        }
      />

      <div role="tablist" aria-label="Filter loans" className="inline-flex rounded-lg border border-line bg-surface p-1">
        {VIEWS.map((v) => (
          <button
            key={v.view}
            role="tab"
            aria-selected={view === v.view}
            onClick={() => setParams(v.view === 'open' ? {} : { view: v.view }, { replace: true })}
            className={cx(
              'rounded-md px-3 py-1.5 text-sm font-medium',
              view === v.view ? 'bg-accent-soft text-accent' : 'text-muted hover:text-fg',
            )}
          >
            {v.label}
          </button>
        ))}
      </div>

      {loans.error ? (
        <ErrorState error={loans.error} onRetry={() => loans.refetch()} />
      ) : (
        <Card>
          {loans.isPending ? (
            <div className="space-y-3 p-5">
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
              <Skeleton className="h-12" />
            </div>
          ) : shown.length ? (
            <div className="divide-y divide-line">
              {shown.map((l) => (
                <LoanRow key={l.id} loan={l} />
              ))}
            </div>
          ) : (
            <EmptyState
              icon={<FileText className="size-5" />}
              title={`No ${label.toLowerCase()} loans`}
              body="Loans you request or receive appear here."
            />
          )}
        </Card>
      )}
    </div>
  );
}
