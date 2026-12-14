import type { LoanDetailDto } from '@lendify/api/dto';
import { ArrowLeft, FileText, Gavel } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { useAction, useLoan } from '../../api/hooks';
import { Badge, StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { ErrorState, Progress, Skeleton, Stat } from '../../components/ui/misc';
import { api } from '../../lib/api';
import { useSignedIn } from '../../lib/auth';
import { progress } from '../../lib/finance';
import { daysUntil, formatDate, percent, peso } from '../../lib/format';
import { COLLATERAL_KIND, COLLATERAL_STATE, STATUS } from '../../lib/labels';
import { ActionPanel } from './detail/ActionPanel';
import { LogPayment } from './detail/LogPayment';
import { Parties } from './detail/Parties';
import { Repayments } from './detail/Repayments';
import { Timeline } from './detail/Timeline';

function Term({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}

function AmountsCard({ d }: { d: LoanDetailDto }) {
  const a = d.amounts;
  const { loan } = d;
  const live = loan.status === 'active' || loan.status === 'overdue';
  const days = loan.dueAt ? daysUntil(loan.dueAt) : null;
  const late = live && days !== null && days < 0;
  return (
    <Card>
      <CardBody className="space-y-5 py-5">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label="Remaining" value={peso(a.remaining)} tone={loan.status === 'overdue' ? 'text-bad' : undefined} />
          <Stat label="Confirmed paid" value={peso(a.confirmed)} />
          <Stat
            label="Total due"
            value={peso(a.totalDue)}
            hint={a.lateCharge > 0 ? `incl. ${peso(a.lateCharge)} late charge` : undefined}
          />
          <Stat
            label={late ? 'Overdue by' : 'Due date'}
            value={loan.dueAt ? (late ? `${-days!} days` : formatDate(loan.dueAt)) : 'After acceptance'}
            tone={late ? 'text-bad' : undefined}
          />
        </div>
        {loan.acceptedAt && (
          <div className="space-y-1.5">
            <Progress value={progress(a.confirmed, a.totalDue)} label="Repaid" />
            <p className="flex justify-between text-xs text-muted">
              <span>{Math.floor(progress(a.confirmed, a.totalDue))}% repaid</span>
              {a.awaitingConfirmation > 0 && <span>{peso(a.awaitingConfirmation)} awaiting confirmation</span>}
            </p>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function TermsCard({ d }: { d: LoanDetailDto }) {
  const { loan, amounts } = d;
  const c = loan.collateral;
  return (
    <Card>
      <CardHeader
        title="Terms"
        action={
          loan.termsHash && (
            <a
              href={`/api/loans/${loan.id}/agreement.pdf`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-sm text-info hover:underline"
            >
              <FileText className="size-4" /> Agreement
            </a>
          )
        }
      />
      <CardBody className="py-2">
        <dl className="divide-y divide-line">
          <Term label="Principal">{peso(loan.amount)}</Term>
          <Term label="Interest">
            {percent(loan.rateBp)} a year · {peso(amounts.interest)}
          </Term>
          <Term label="Term">{loan.durationDays} days</Term>
          <Term label="Requested">{formatDate(loan.createdAt)}</Term>
          {loan.acceptedAt && <Term label="Accepted">{formatDate(loan.acceptedAt)}</Term>}
          {loan.purpose && <Term label="Purpose">{loan.purpose}</Term>}
          <Term label="Collateral">
            {c ? (
              <span className="flex flex-col items-end gap-1">
                <span>
                  {COLLATERAL_KIND[c.kind]} · {peso(c.value)}
                </span>
                <span className="text-xs text-muted">{c.description}</span>
                <Badge tone={COLLATERAL_STATE[c.state].tone}>{COLLATERAL_STATE[c.state].label}</Badge>
              </span>
            ) : (
              'None'
            )}
          </Term>
        </dl>
      </CardBody>
    </Card>
  );
}

function DefaultControls({ d }: { d: LoanDetailDto }) {
  const [open, setOpen] = useState<'default' | 'claim' | null>(null);
  const close = () => setOpen(null);
  const url = `/loans/${d.loan.id}`;
  const markDefault = useAction(() => api.post(`${url}/default`), { success: 'Loan marked as defaulted.', onSuccess: close });
  const claim = useAction(() => api.post(`${url}/claim-collateral`), {
    success: 'Collateral claimed. The loan is now defaulted.',
    onSuccess: close,
  });
  if (!d.canMarkDefaulted && !d.canClaimCollateral) return null;

  return (
    <Card className="border-bad/30">
      <CardHeader
        title="Missed payment"
        description="The due date has passed with money still owed. These actions are permanent and lower the borrower’s score."
      />
      <CardBody className="flex flex-wrap gap-2">
        {d.canClaimCollateral && (
          <Button variant="danger" onClick={() => setOpen('claim')} icon={<Gavel className="size-4" />}>
            Claim collateral
          </Button>
        )}
        {d.canMarkDefaulted && (
          <Button variant="secondary" onClick={() => setOpen('default')}>
            Mark as defaulted
          </Button>
        )}
      </CardBody>
      <ConfirmDialog
        open={open === 'claim'}
        onClose={close}
        title="Claim the collateral?"
        body="The loan becomes defaulted and the borrower can no longer borrow on Lendify. Arrange the handover with the borrower directly."
        confirmLabel="Claim collateral"
        danger
        loading={claim.isPending}
        onConfirm={() => claim.mutate(undefined)}
      />
      <ConfirmDialog
        open={open === 'default'}
        onClose={close}
        title="Mark this loan as defaulted?"
        body="This closes the loan as unpaid, lowers the borrower’s score by 100 and blocks them from borrowing again."
        confirmLabel="Mark as defaulted"
        danger
        loading={markDefault.isPending}
        onConfirm={() => markDefault.mutate(undefined)}
      />
    </Card>
  );
}

export function LoanDetailPage() {
  const { id = '' } = useParams();
  const loan = useLoan(id);
  const me = useSignedIn();

  if (loan.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-28" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (loan.error) return <ErrorState error={loan.error} onRetry={() => loan.refetch()} />;

  const d = loan.data;
  const { viewer } = d;
  const open = d.loan.status === 'active' || d.loan.status === 'overdue';
  const counterparty = viewer === 'borrower' ? d.lender : d.borrower;
  const names = { [d.borrower.id]: d.borrower.displayName, [d.lender.id]: d.lender.displayName };

  return (
    <div className="space-y-6">
      <div>
        <Link to="/loans" className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-fg">
          <ArrowLeft className="size-4" /> Loans
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">
            {peso(d.loan.amount)} {viewer === 'borrower' ? 'from' : viewer === 'lender' ? 'to' : 'between'}{' '}
            {viewer === 'admin' ? `${d.borrower.displayName} and ${d.lender.displayName}` : counterparty.displayName}
          </h1>
          <StatusBadge status={d.loan.status} />
        </div>
        <p className="mt-1 text-sm text-muted">{STATUS[d.loan.status].hint}</p>
      </div>

      {d.hasOpenContest && (
        <p className="flex gap-3 rounded-xl border border-warn/40 bg-warn-soft p-4 text-sm">
          <Gavel className="mt-0.5 size-4 shrink-0 text-warn" />
          <span>A rejected payment is being reviewed by an administrator. Until it is decided, this loan cannot be defaulted.</span>
        </p>
      )}

      <ActionPanel detail={d} />
      <AmountsCard d={d} />

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-6">
          {viewer === 'borrower' && open && <LogPayment loanId={d.loan.id} amounts={d.amounts} />}
          {(d.loan.repayments.length > 0 || open) && <Repayments loan={d.loan} viewer={viewer} open={open} />}
          <DefaultControls d={d} />
          <Timeline loan={d.loan} canNote={viewer !== 'admin'} names={names} />
        </div>
        <div className="space-y-6">
          <TermsCard d={d} />
          <Parties borrower={d.borrower} lender={d.lender} me={me.id} />
        </div>
      </div>
    </div>
  );
}
