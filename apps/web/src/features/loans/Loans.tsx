import { FileText, Send } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { Viewer, type LoanSummary } from '../../bindings/lendify_backend';
import { useMyLoans } from '../../api/hooks';
import { ButtonLink } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState, ErrorState, PageHeader, Skeleton } from '../../components/ui/misc';
import { cx } from '../../lib/cx';
import { OPEN_STATUSES } from '../../lib/labels';
import { LoanRow } from './LoanRow';

const VIEWS = {
  open: { label: 'Open', test: (l: LoanSummary) => OPEN_STATUSES.includes(l.status) },
  borrowing: { label: 'Borrowing', test: (l: LoanSummary) => l.viewer === Viewer.Borrower },
  lending: { label: 'Lending', test: (l: LoanSummary) => l.viewer === Viewer.Lender },
  closed: { label: 'Closed', test: (l: LoanSummary) => !OPEN_STATUSES.includes(l.status) },
} as const;

type View = keyof typeof VIEWS;

export function Loans() {
  const loans = useMyLoans();
  const [params, setParams] = useSearchParams();
  const view: View = (params.get('view') as View) in VIEWS ? (params.get('view') as View) : 'open';
  const shown = (loans.data ?? []).filter(VIEWS[view].test);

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
        {(Object.keys(VIEWS) as View[]).map((v) => (
          <button
            key={v}
            role="tab"
            aria-selected={view === v}
            onClick={() => setParams(v === 'open' ? {} : { view: v }, { replace: true })}
            className={cx('rounded-md px-3 py-1.5 text-sm font-medium', view === v ? 'bg-accent-soft text-accent' : 'text-muted hover:text-fg')}
          >
            {VIEWS[v].label}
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
                <LoanRow key={l.id.toString()} loan={l} />
              ))}
            </div>
          ) : (
            <EmptyState icon={<FileText className="size-5" />} title={`No ${VIEWS[view].label.toLowerCase()} loans`} body="Loans you request or receive appear here." />
          )}
        </Card>
      )}
    </div>
  );
}
