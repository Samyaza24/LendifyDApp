// Client portal: sign in with a code, then see your own loans. Read-only.

import type { PortalLoanDetailDto, PortalLoanDto, PortalMeDto } from '@lendify/api/dto';
import { unpaid, type ContactBody } from '@lendify/domain';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, FileText, LogOut, Mail, MessageSquareText, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Link, Route, Routes, useParams } from 'react-router';
import { Logo } from '../../components/layout/Logo';
import { Badge, StatusBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Field, Input } from '../../components/ui/Field';
import { ErrorState, Skeleton, Stat } from '../../components/ui/misc';
import { Table } from '../../components/ui/Table';
import { ApiError, api, errorMessage } from '../../lib/api';
import { cx } from '../../lib/cx';
import { formatCivil, peso } from '../../lib/format';

const normalisePhone = (raw: string) => {
  const digits = raw.replace(/\D/g, '');
  return digits.startsWith('63') ? `+${digits}` : `+63${digits.replace(/^0/, '')}`;
};

export function Portal() {
  const me = useQuery({ queryKey: ['portal', 'me'], queryFn: () => api.get<PortalMeDto>('/portal/me'), retry: false });
  if (me.isPending) return <Skeleton className="m-6 h-48" />;
  if (me.isError) {
    return me.error instanceof ApiError && me.error.status === 401 ? <PortalSignIn /> : <ErrorState error={me.error} />;
  }
  return (
    <div className="mx-auto max-w-3xl px-4 pb-16">
      <PortalHeader me={me.data} />
      <Routes>
        <Route index element={<PortalLoans />} />
        <Route path="loans/:id" element={<PortalLoan />} />
      </Routes>
    </div>
  );
}

function PortalHeader({ me }: { me: PortalMeDto }) {
  const qc = useQueryClient();
  return (
    <header className="flex items-center justify-between py-5">
      <div>
        <Logo />
        <p className="mt-1 text-xs text-muted">{me.companyName}</p>
      </div>
      <div className="text-right text-sm">
        <p className="font-medium">{me.name}</p>
        <button
          className="inline-flex items-center gap-1 text-xs text-muted hover:text-fg"
          onClick={async () => {
            await api.post('/portal/auth/logout');
            await qc.invalidateQueries({ queryKey: ['portal'] });
          }}
        >
          <LogOut className="size-3.5" /> Sign out
        </button>
      </div>
    </header>
  );
}

function PortalSignIn() {
  const qc = useQueryClient();
  const [channel, setChannel] = useState<ContactBody['channel']>('sms');
  const [destination, setDestination] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const contact = (): ContactBody =>
    channel === 'sms' ? { channel, destination: normalisePhone(destination) } : { channel, destination: destination.trim().toLowerCase() };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-6">
      <Logo />
      <h1 className="mt-8 text-2xl font-semibold tracking-tight">My loans</h1>
      <p className="mt-2 text-sm text-muted">Sign in with the mobile number or email you gave your lending company.</p>
      {error && (
        <p role="alert" className="mt-4 rounded-lg bg-bad-soft px-4 py-3 text-sm text-bad">
          {error}
        </p>
      )}
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            if (!sent) {
              await api.post('/portal/auth/code', contact());
              setSent(true);
            } else {
              await api.post('/portal/auth/verify', { contact: contact(), code });
              await qc.invalidateQueries({ queryKey: ['portal'] });
            }
          });
        }}
      >
        <div role="tablist" aria-label="Sign in with" className="grid grid-cols-2 rounded-lg border border-line bg-surface p-1">
          {(
            [
              ['sms', 'Mobile number', MessageSquareText],
              ['email', 'Email', Mail],
            ] as const
          ).map(([value, label, Icon]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={channel === value}
              disabled={sent}
              onClick={() => {
                setChannel(value);
                setDestination('');
              }}
              className={cx(
                'flex items-center justify-center gap-2 rounded-md py-2 text-sm font-medium disabled:opacity-60',
                channel === value ? 'bg-accent-soft text-accent' : 'text-muted hover:text-fg',
              )}
            >
              <Icon className="size-4" /> {label}
            </button>
          ))}
        </div>
        <Field label={channel === 'sms' ? 'Mobile number' : 'Email address'}>
          {(p) =>
            channel === 'sms' ? (
              <Input
                {...p}
                type="tel"
                inputMode="tel"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="0917 123 4567"
                disabled={sent}
                required
              />
            ) : (
              <Input
                {...p}
                type="email"
                autoComplete="email"
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="you@example.com"
                disabled={sent}
                required
              />
            )
          }
        </Field>
        {sent && (
          <Field label="6-digit code" hint={`Sent by ${channel === 'sms' ? 'SMS' : 'email'}. It expires in 10 minutes.`}>
            {(p) => (
              <Input
                {...p}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                className="text-center font-mono text-lg tracking-[0.5em]"
                autoFocus
              />
            )}
          </Field>
        )}
        <Button type="submit" size="lg" className="w-full" loading={busy} disabled={sent ? code.length !== 6 : !destination.trim()}>
          {sent ? 'Sign in' : 'Send me a code'}
        </Button>
        {sent && (
          <button
            type="button"
            className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg"
            onClick={() => {
              setSent(false);
              setCode('');
            }}
          >
            <ArrowLeft className="size-4" /> Change {channel === 'sms' ? 'number' : 'email'}
          </button>
        )}
      </form>
    </div>
  );
}

function PortalLoans() {
  const loans = useQuery({ queryKey: ['portal', 'loans'], queryFn: () => api.get<PortalLoanDto[]>('/portal/loans') });
  if (loans.isError) return <ErrorState error={loans.error} />;
  if (!loans.data) return <Skeleton className="h-32" />;
  if (loans.data.length === 0) return <p className="text-sm text-muted">You have no loans with us yet.</p>;
  return (
    <div className="space-y-4">
      {loans.data.map((l) => (
        <Link key={l.id} to={`/portal/loans/${l.id}`} className="block">
          <Card className="transition-colors hover:border-accent">
            <CardBody className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="font-medium">
                  {l.productName} <span className="font-mono text-xs text-muted">{l.loanNo}</span>
                </p>
                <StatusBadge status={l.status} />
              </div>
              {l.releaseDate && (
                <div className="grid grid-cols-3 gap-3">
                  <Stat label="Balance" value={peso(l.outstanding)} />
                  <Stat label="Due now" value={peso(l.dueNow)} tone={l.dpd ? 'text-bad' : undefined} />
                  <Stat label="Next due" value={formatCivil(l.nextDueDate)} />
                </div>
              )}
            </CardBody>
          </Card>
        </Link>
      ))}
    </div>
  );
}

function PortalLoan() {
  const { id } = useParams();
  const q = useQuery({ queryKey: ['portal', 'loan', id], queryFn: () => api.get<PortalLoanDetailDto>(`/portal/loans/${id}`) });
  if (q.isError) return <ErrorState error={q.error} />;
  const d = q.data;
  if (!d) return <Skeleton className="h-64" />;
  const base = `/api/portal/loans/${d.id}`;
  const link = (href: string, label: string) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-surface-muted"
    >
      <FileText className="size-4" /> {label}
    </a>
  );
  return (
    <div className="space-y-6">
      <Link to="/portal" className="inline-flex items-center gap-1 text-sm text-muted hover:text-fg">
        <ArrowLeft className="size-4" /> My loans
      </Link>
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">
          {d.productName} <span className="font-mono text-sm text-muted">{d.loanNo}</span>
        </h1>
        <StatusBadge status={d.status} />
      </div>
      {d.ledger && (
        <Card>
          <CardBody className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Stat label="Balance" value={peso(d.ledger.outstanding)} />
            <Stat label="Due now" value={peso(d.ledger.dueNow)} tone={d.dpd ? 'text-bad' : undefined} />
            <Stat label="Days past due" value={d.dpd} />
            <Stat label="Pay off today" value={d.payoff ? peso(d.payoff.amount) : '—'} />
          </CardBody>
        </Card>
      )}
      <div className="flex flex-wrap gap-2">
        {d.termsVerifyHash && link(`${base}/documents.pdf`, 'Loan documents')}
        {d.ledger && link(`${base}/statement.pdf`, 'Statement of account')}
        {d.termsVerifyHash && (
          <a
            href={`/verify/${d.termsVerifyHash}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-surface-muted"
          >
            <ShieldCheck className="size-4" /> Verify my terms
          </a>
        )}
      </div>
      {d.ledger && (
        <Card>
          <CardHeader title="Payment schedule" />
          <Table
            rows={d.ledger.installments}
            rowKey={(i) => String(i.number)}
            columns={[
              { header: 'No.', cell: (i) => i.number },
              { header: 'Due', cell: (i) => formatCivil(i.dueDate) },
              { header: 'Amount', align: 'right', cell: (i) => peso(i.amount) },
              {
                header: '',
                cell: (i) =>
                  i.paidOn ? (
                    <Badge tone="ok">Paid</Badge>
                  ) : i.dueDate < d.today ? (
                    <Badge tone="bad">{peso(unpaid(i) + i.penalty - i.penaltyPaid)} overdue</Badge>
                  ) : unpaid(i) < i.amount ? (
                    <Badge tone="warn">{peso(unpaid(i))} left</Badge>
                  ) : null,
              },
            ]}
          />
        </Card>
      )}
      {d.payments.length > 0 && (
        <Card>
          <CardHeader title="Payments" />
          <Table
            rows={[...d.payments].reverse()}
            rowKey={(p) => String(p.index)}
            columns={[
              { header: 'Date', cell: (p) => formatCivil(p.date) },
              { header: 'Amount', align: 'right', cell: (p) => peso(p.amount) },
              {
                header: 'Receipt',
                cell: (p) => (
                  <a
                    className="font-mono text-xs text-accent hover:underline"
                    href={`${base}/payments/${p.index}/receipt.pdf`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {p.receiptNo}
                  </a>
                ),
              },
              {
                header: '',
                cell: (p) =>
                  p.status === 'reversed' ? (
                    <Badge tone="bad">Reversed</Badge>
                  ) : p.verifyHash ? (
                    <a className="text-xs text-accent hover:underline" href={`/verify/${p.verifyHash}`}>
                      Verify
                    </a>
                  ) : null,
              },
            ]}
          />
        </Card>
      )}
      {d.disclosure && (
        <p className="text-xs text-muted">
          Net proceeds {peso(d.disclosure.netProceeds)} · finance charge {peso(d.disclosure.financeCharge)} · effective rate{' '}
          {(d.disclosure.eirMonthly * 100).toFixed(2)}% per month
        </p>
      )}
    </div>
  );
}
