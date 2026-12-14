import { ArrowRight, CheckCircle2, HandCoins, Send, UserRoundPen } from 'lucide-react';
import { Link } from 'react-router';
import { LoanStatus, Viewer } from '../../bindings/lendify_backend';
import { useMe, useMyLoans } from '../../api/hooks';
import { Badge } from '../../components/ui/Badge';
import { ButtonLink } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { CopyButton, EmptyState, ErrorState, Mono, Progress, Skeleton, Stat } from '../../components/ui/misc';
import { useSession } from '../../lib/auth';
import { progress } from '../../lib/finance';
import { formatDate, peso } from '../../lib/format';
import { LoanRow } from '../loans/LoanRow';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export function Dashboard() {
  const me = useMe();
  const loans = useMyLoans();
  const { principal } = useSession();

  if (me.error) return <ErrorState error={me.error} onRetry={() => me.refetch()} />;
  if (loans.error) return <ErrorState error={loans.error} onRetry={() => loans.refetch()} />;

  const all = loans.data ?? [];
  const live = (s: LoanStatus) => s === LoanStatus.Active || s === LoanStatus.Incomplete;
  const borrowing = all.filter((l) => l.viewer === Viewer.Borrower && live(l.status));
  const lending = all.filter((l) => l.viewer === Viewer.Lender && live(l.status));
  const owed = borrowing.reduce((sum, l) => sum + l.amounts.remaining, 0n);
  const outstanding = lending.reduce((sum, l) => sum + l.amounts.remaining, 0n);
  const nextDue = borrowing.map((l) => l.due_date).filter((d): d is bigint => d !== undefined).sort((a, b) => (a < b ? -1 : 1))[0];
  const todo = all.filter((l) => l.next_action);
  const limit = me.data?.limit;
  const name = me.data?.user?.display_name;
  const needsProfile = !me.data?.user || name?.startsWith('User ');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          {greeting()}
          {name && !needsProfile ? `, ${name.split(' ')[0]}` : ''}
        </h1>
        <p className="mt-1 text-sm text-muted">Here is where your loans stand today.</p>
      </div>

      {me.data && needsProfile && (
        <Link to="/profile" className="flex items-center gap-3 rounded-xl border border-info/30 bg-info-soft px-4 py-3 text-sm text-info hover:border-info/60">
          <UserRoundPen className="size-5 shrink-0" />
          <span className="flex-1">Add your name so the people you deal with recognize you.</span>
          <ArrowRight className="size-4" />
        </Link>
      )}

      <Card>
        <CardHeader title="Needs your attention" description={todo.length ? `${todo.length} loan${todo.length > 1 ? 's' : ''} waiting on you` : undefined} />
        {loans.isPending ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
        ) : todo.length ? (
          <div className="divide-y divide-line">
            {todo.map((l) => (
              <LoanRow key={l.id.toString()} loan={l} />
            ))}
          </div>
        ) : (
          <EmptyState icon={<CheckCircle2 className="size-5" />} title="You're all caught up" body="Requests to review, agreements to sign and payments to confirm will show up here." />
        )}
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader title="Borrowing" action={<ButtonLink to="/borrow" size="sm" variant="secondary"><Send className="size-4" />Request</ButtonLink>} />
          <CardBody className="space-y-5">
            {me.isPending ? (
              <Skeleton className="h-24" />
            ) : (
              <>
                <div className="grid grid-cols-2 gap-4">
                  <Stat label="You owe" value={peso(owed)} hint={`${borrowing.length} active loan${borrowing.length === 1 ? '' : 's'}`} />
                  <Stat label="Next due" value={nextDue ? formatDate(nextDue) : '—'} />
                </div>
                {limit && (
                  <div className="space-y-2">
                    <div className="flex items-baseline justify-between text-sm">
                      <span className="text-muted">Borrowing limit</span>
                      <span className="tabular-nums">
                        <span className="font-medium">{peso(limit.available)}</span>
                        <span className="text-muted"> of {peso(limit.max)} available</span>
                      </span>
                    </div>
                    <Progress value={progress(limit.committed, limit.max)} label="Borrowing limit used" tone={limit.blocked ? 'bg-bad' : 'bg-accent'} />
                    <div className="flex flex-wrap gap-1.5">
                      {limit.blocked ? (
                        <Badge tone="bad">Borrowing blocked after a default</Badge>
                      ) : limit.requires_collateral ? (
                        <Badge tone="info">Unverified · collateral required</Badge>
                      ) : (
                        <Badge tone="ok">Verified</Badge>
                      )}
                    </div>
                  </div>
                )}
              </>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Lending" action={<ButtonLink to="/lend" size="sm" variant="secondary"><HandCoins className="size-4" />Requests</ButtonLink>} />
          <CardBody className="space-y-5">
            <div className="grid grid-cols-2 gap-4">
              <Stat label="Owed to you" value={peso(outstanding)} hint={`${lending.length} active loan${lending.length === 1 ? '' : 's'}`} />
              <Stat label="Lent in total" value={peso(me.data?.stats.total_lent ?? 0n)} />
            </div>
            <div className="space-y-2 rounded-lg bg-surface-muted p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium">Your lender ID</p>
                <CopyButton text={principal.toText()} />
              </div>
              <Mono className="block bg-transparent px-0">{principal.toText()}</Mono>
              <p className="text-xs text-muted">Share it with someone who wants to borrow from you. Requests are sent to this ID.</p>
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
