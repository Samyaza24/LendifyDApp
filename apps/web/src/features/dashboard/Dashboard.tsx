import { CheckCircle2, HandCoins, Send } from 'lucide-react';
import { useLoans, useMe } from '../../api/hooks';
import { InviteCard } from '../../components/InviteCard';
import { Badge } from '../../components/ui/Badge';
import { ButtonLink } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { EmptyState, ErrorState, Progress, Skeleton, Stat } from '../../components/ui/misc';
import { progress } from '../../lib/finance';
import { formatDate, peso } from '../../lib/format';
import { LoanRow } from '../loans/LoanRow';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export function Dashboard() {
  const me = useMe();
  const loans = useLoans('open');

  if (me.error) return <ErrorState error={me.error} onRetry={() => me.refetch()} />;
  if (loans.error) return <ErrorState error={loans.error} onRetry={() => loans.refetch()} />;

  const open = loans.data?.items ?? [];
  const live = open.filter((l) => l.status === 'active' || l.status === 'overdue');
  const borrowing = live.filter((l) => l.viewer === 'borrower');
  const lending = live.filter((l) => l.viewer === 'lender');
  const owed = borrowing.reduce((sum, l) => sum + l.amounts.remaining, 0);
  const outstanding = lending.reduce((sum, l) => sum + l.amounts.remaining, 0);
  const nextDue = borrowing
    .map((l) => l.dueAt)
    .filter((d): d is number => d !== null)
    .sort((a, b) => a - b)[0];
  const todo = open.filter((l) => l.nextAction);
  const m = me.data;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          {greeting()}
          {m ? `, ${m.displayName.split(' ')[0]}` : ''}
        </h1>
        <p className="mt-1 text-sm text-muted">Here is where your loans stand today.</p>
      </div>

      <Card>
        <CardHeader
          title="Needs your attention"
          description={todo.length ? `${todo.length} loan${todo.length > 1 ? 's' : ''} waiting on you` : undefined}
        />
        {loans.isPending ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
        ) : todo.length ? (
          <div className="divide-y divide-line">
            {todo.map((l) => (
              <LoanRow key={l.id} loan={l} />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={<CheckCircle2 className="size-5" />}
            title="You're all caught up"
            body="Requests to review, agreements to sign and payments to confirm will show up here."
          />
        )}
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader
            title="Borrowing"
            action={
              <ButtonLink to="/borrow" size="sm" variant="secondary">
                <Send className="size-4" />
                Request
              </ButtonLink>
            }
          />
          <CardBody className="space-y-5">
            {!m ? (
              <Skeleton className="h-24" />
            ) : (
              <>
                <div className="grid grid-cols-2 gap-4">
                  <Stat label="You owe" value={peso(owed)} hint={`${borrowing.length} active loan${borrowing.length === 1 ? '' : 's'}`} />
                  <Stat label="Next due" value={nextDue ? formatDate(nextDue) : '—'} />
                </div>
                <div className="space-y-2">
                  <div className="flex items-baseline justify-between text-sm">
                    <span className="text-muted">Borrowing limit</span>
                    <span className="tabular-nums">
                      <span className="font-medium">{peso(m.limit.available)}</span>
                      <span className="text-muted"> of {peso(m.limit.max)} available</span>
                    </span>
                  </div>
                  <Progress
                    value={progress(m.limit.committed, m.limit.max)}
                    label="Borrowing limit used"
                    tone={m.limit.blocked ? 'bg-bad' : 'bg-accent'}
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {m.limit.blocked ? (
                      <Badge tone="bad">Borrowing blocked after a default</Badge>
                    ) : m.limit.requiresCollateral ? (
                      <Badge tone="info">Unverified · collateral required</Badge>
                    ) : (
                      <Badge tone="ok">Verified</Badge>
                    )}
                  </div>
                </div>
              </>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Lending"
            action={
              <ButtonLink to="/lend" size="sm" variant="secondary">
                <HandCoins className="size-4" />
                Requests
              </ButtonLink>
            }
          />
          <CardBody className="space-y-5">
            <div className="grid grid-cols-2 gap-4">
              <Stat
                label="Owed to you"
                value={peso(outstanding)}
                hint={`${lending.length} active loan${lending.length === 1 ? '' : 's'}`}
              />
              <Stat label="Lent in total" value={peso(m?.record.totalLent ?? 0)} />
            </div>
            {m?.handle && <InviteCard handle={m.handle} />}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
