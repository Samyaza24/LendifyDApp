import type { LoanDetailDto } from '@lendify/api/dto';
import { can, unpaid } from '@lendify/domain';
import { Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useAction, useApi, useMe } from '../../api/hooks';
import { Badge, StatusBadge, toneText } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { Select } from '../../components/ui/Field';
import { ErrorState, Mono, PageHeader, Skeleton, Stat } from '../../components/ui/misc';
import { Rows, Table, Tabs } from '../../components/ui/Table';
import { api } from '../../lib/api';
import { cx } from '../../lib/cx';
import { formatCivil, formatDateTime, peso } from '../../lib/format';
import { COLLATERAL_KIND, COLLATERAL_STATUS, PAYMENT_METHOD, PAYMENT_STATUS, describeEvent, eventTone } from '../../lib/labels';
import { LoanActions } from './LoanActions';

type Tab = 'schedule' | 'payments' | 'documents' | 'history' | 'details';
const FREQ = { weekly: 'Weekly', semi_monthly: 'Semi-monthly', monthly: 'Monthly' } as const;

export function LoanDetailPage() {
  const { id } = useParams();
  const q = useApi<LoanDetailDto>(`/loans/${id}`, { poll: true });
  const [tab, setTab] = useState<Tab>('schedule');
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const d = q.data;
  if (!d) return <Skeleton className="h-96" />;
  const { loan } = d;
  const l = d.ledger;
  return (
    <>
      <PageHeader
        title={d.loanNo}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={loan.status} />
            <Link to={`/clients/${d.client.id}`} className="text-accent hover:underline">
              {d.client.name}
            </Link>
            · {loan.terms.productName}
            {loan.restructureOf && (
              <Link to={`/loans/${loan.restructureOf}`} className="text-accent hover:underline">
                · restructure of an earlier loan
              </Link>
            )}
          </span>
        }
      />
      <Card className="mb-6">
        <CardBody className="space-y-4">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
            <Stat label="Principal" value={peso(loan.terms.principal)} />
            <Stat label="Outstanding" value={l ? peso(l.outstanding) : '—'} />
            <Stat label="Due now" value={l ? peso(l.dueNow) : '—'} tone={l?.dueNow ? 'text-warn' : undefined} />
            <Stat label="Days past due" value={l?.dpd ?? '—'} tone={l?.dpd ? 'text-bad' : undefined} />
            <Stat
              label="Release"
              value={formatCivil(loan.releaseDate)}
              hint={loan.release ? 'released' : loan.releaseDate ? 'planned' : undefined}
            />
          </div>
          <LoanActions d={d} />
        </CardBody>
      </Card>

      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        items={[
          ['schedule', 'Schedule'],
          ['payments', `Payments (${loan.payments.length})`],
          ['documents', `Documents (${d.documents.length})`],
          ['history', 'History'],
          ['details', 'Details'],
        ]}
      />
      <Card>
        {tab === 'schedule' && <Schedule d={d} />}
        {tab === 'payments' && <Payments d={d} />}
        {tab === 'documents' && <Documents d={d} />}
        {tab === 'history' && <History d={d} />}
        {tab === 'details' && <Details d={d} />}
      </Card>
    </>
  );
}

function Schedule({ d }: { d: LoanDetailDto }) {
  if (!d.loan.schedule.length)
    return <p className="p-4 text-sm text-muted">The schedule is generated when documents are prepared for a release date.</p>;
  const states = d.ledger?.installments;
  return (
    <Table
      rows={d.loan.schedule}
      rowKey={(i) => String(i.number)}
      columns={[
        { header: 'No.', cell: (i) => i.number },
        { header: 'Due', cell: (i) => formatCivil(i.dueDate) },
        { header: 'Principal', align: 'right', cell: (i) => peso(i.principal) },
        { header: 'Interest', align: 'right', cell: (i) => peso(i.interest) },
        { header: 'Amount', align: 'right', cell: (i) => peso(i.amount) },
        { header: 'Penalty', align: 'right', cell: (i) => (states?.[i.number - 1]?.penalty ? peso(states[i.number - 1]!.penalty) : '—') },
        {
          header: 'Status',
          cell: (i) => {
            const s = states?.[i.number - 1];
            if (!s) return '—';
            if (s.paidOn) return <Badge tone="ok">Paid {formatCivil(s.paidOn)}</Badge>;
            const open = unpaid(s);
            if (i.dueDate < d.today) return <Badge tone="bad">{peso(open)} overdue</Badge>;
            return open < i.amount ? <Badge tone="warn">{peso(open)} left</Badge> : null;
          },
        },
      ]}
    />
  );
}

function Payments({ d }: { d: LoanDetailDto }) {
  const me = useMe().data;
  const path = `/loans/${d.loan.id}`;
  const [reverse, setReverse] = useState<number | null>(null);
  const remit = useAction((i: number) => api.post(`${path}/payments/${i}/remit`), { success: 'Remittance received' });
  const rev = useAction((a: { i: number; reason: string }) => api.post(`${path}/payments/${a.i}/reverse`, { reason: a.reason }), {
    success: 'Payment reversed',
    onSuccess: () => setReverse(null),
  });
  const name = (id: string | null) => (id ? (d.staffNames[id] ?? '—') : '—');
  return (
    <>
      <Table
        rows={[...d.loan.payments].reverse()}
        rowKey={(p) => String(p.index)}
        empty={<p className="p-4 text-sm text-muted">No payments yet.</p>}
        columns={[
          { header: 'Date', cell: (p) => formatCivil(p.date) },
          {
            header: 'Receipt',
            cell: (p) => (
              <a
                href={`/api${path}/payments/${p.index}/receipt.pdf`}
                target="_blank"
                rel="noreferrer"
                className="font-mono text-xs text-accent hover:underline"
              >
                {p.receiptNo}
              </a>
            ),
          },
          { header: 'Amount', align: 'right', cell: (p) => peso(p.amount) },
          { header: 'Method', cell: (p) => PAYMENT_METHOD[p.method] + (p.reference ? ` · ${p.reference}` : '') },
          { header: 'By', cell: (p) => name(p.postedBy) },
          { header: 'Status', cell: (p) => <Badge tone={PAYMENT_STATUS[p.status].tone}>{PAYMENT_STATUS[p.status].label}</Badge> },
          {
            header: '',
            cell: (p) => (
              <div className="flex justify-end gap-2">
                {p.status === 'for_remittance' && me && can(me.role, 'payment.remit') && me.id !== p.postedBy && (
                  <Button size="sm" loading={remit.isPending} onClick={() => remit.mutate(p.index)}>
                    Receive
                  </Button>
                )}
                {p.status !== 'reversed' && me && can(me.role, 'payment.reverse') && (
                  <Button size="sm" variant="ghost" onClick={() => setReverse(p.index)}>
                    Reverse
                  </Button>
                )}
              </div>
            ),
          },
        ]}
      />
      <ConfirmDialog
        open={reverse !== null}
        onClose={() => setReverse(null)}
        title="Reverse this payment?"
        body="It stays on record as reversed and no longer counts toward the balance."
        confirmLabel="Reverse"
        danger
        loading={rev.isPending}
        reason={{ label: 'Reason', required: true }}
        onConfirm={(reason) => rev.mutate({ i: reverse!, reason })}
      />
    </>
  );
}

const DOC_KINDS = [
  ['signed_documents', 'Signed documents'],
  ['government_id', 'Government ID'],
  ['payslip', 'Payslip / proof of income'],
  ['collateral', 'Collateral document'],
  ['other', 'Other'],
] as const;

function Documents({ d }: { d: LoanDetailDto }) {
  const input = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<(typeof DOC_KINDS)[number][0]>('signed_documents');
  const upload = useAction((file: File) => api.upload(`/loans/${d.loan.id}/files?kind=${kind}`, file), { success: 'File uploaded' });
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
        <Select aria-label="Document kind" className="w-auto" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          {DOC_KINDS.map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </Select>
        <input
          ref={input}
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) upload.mutate(f);
            e.target.value = '';
          }}
        />
        <Button
          size="sm"
          variant="secondary"
          loading={upload.isPending}
          icon={<Upload className="size-4" />}
          onClick={() => input.current?.click()}
        >
          Upload
        </Button>
      </div>
      <Table
        rows={d.documents}
        rowKey={(x) => x.id}
        empty={<p className="p-4 text-sm text-muted">No files uploaded.</p>}
        columns={[
          {
            header: 'File',
            cell: (x) => (
              <a href={`/api/files/${x.id}`} target="_blank" rel="noreferrer" className="text-accent hover:underline">
                {DOC_KINDS.find(([k]) => k === x.kind)?.[1] ?? x.kind}
              </a>
            ),
          },
          { header: 'Uploaded', cell: (x) => `${formatDateTime(x.createdAt)} · ${d.staffNames[x.uploadedBy] ?? ''}` },
          { header: 'SHA-256', cell: (x) => <Mono>{x.sha256.slice(0, 16)}…</Mono> },
        ]}
      />
    </>
  );
}

function History({ d }: { d: LoanDetailDto }) {
  return (
    <ol className="divide-y divide-line">
      {[...d.loan.events].reverse().map((e, i) => (
        <li key={i} className="flex gap-3 px-4 py-2.5 text-sm">
          <span className={cx('mt-1.5 size-2 shrink-0 rounded-full bg-current', toneText[eventTone(e.kind)])} aria-hidden />
          <div className="flex-1">{describeEvent(e.kind)}</div>
          <div className="text-right text-xs text-muted">
            {formatDateTime(e.at)}
            <br />
            {d.staffNames[e.by] ?? ''}
          </div>
        </li>
      ))}
    </ol>
  );
}

function Details({ d }: { d: LoanDetailDto }) {
  const t = d.loan.terms;
  const c = d.loan.collateral;
  const disc = d.disclosure;
  return (
    <div className="grid gap-6 p-4 lg:grid-cols-2">
      <div>
        <CardHeader title="Terms" />
        <Rows
          items={[
            ['Rate', `${(t.ratePerMonthBp / 100).toFixed(2)}% per month, ${t.method === 'flat' ? 'add-on' : 'diminishing'}`],
            ['Installments', `${t.installments} · ${FREQ[t.frequency]}`],
            ['Fees', t.fees.map((f) => f.name).join(', ') || 'None'],
            [
              'Penalty',
              `${(t.penalty.rateBp / 100).toFixed(2)}%/mo after ${t.penalty.graceDays} days, cap ${(t.penalty.capBp / 100).toFixed(0)}%`,
            ],
            ['Early payoff', t.payoffRule === 'full_interest' ? 'All interest due' : 'Future interest waived'],
            ...(disc
              ? ([
                  ['Net proceeds', peso(disc.netProceeds)],
                  ['Finance charge', peso(disc.financeCharge)],
                  ['Effective rate', `${(disc.eirMonthly * 100).toFixed(2)}%/mo`],
                ] as [string, string][])
              : []),
            ['Purpose', d.loan.purpose || '—'],
            ['Prepared by', d.staffNames[d.loan.preparedBy] ?? '—'],
            ['Approved by', d.loan.approvedBy ? (d.staffNames[d.loan.approvedBy] ?? '—') : '—'],
            ['Collector', d.collectorId ? (d.staffNames[d.collectorId] ?? '—') : '—'],
          ]}
        />
      </div>
      <div className="space-y-6">
        {c && (
          <div>
            <CardHeader
              title="Collateral"
              action={<Badge tone={COLLATERAL_STATUS[c.status].tone}>{COLLATERAL_STATUS[c.status].label}</Badge>}
            />
            <Rows
              items={[
                ['Kind', COLLATERAL_KIND[c.kind]],
                ['Description', c.description],
                ['Document', c.documentRef || '—'],
                ['Appraised', c.appraisedValue === null ? 'Not yet' : peso(c.appraisedValue)],
              ]}
            />
          </div>
        )}
        {d.coMakers.length > 0 && (
          <div>
            <CardHeader title="Co-makers" />
            <ul className="text-sm">
              {d.coMakers.map((m) => (
                <li key={m.id}>
                  <Link className="text-accent hover:underline" to={`/clients/${m.id}`}>
                    {m.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        {d.loan.creditNotes && (
          <div>
            <CardHeader title="Credit notes" />
            <p className="text-sm whitespace-pre-wrap">{d.loan.creditNotes}</p>
          </div>
        )}
        {d.loan.termsHash && (
          <div>
            <CardHeader title="Terms fingerprint" />
            <Mono>{d.loan.termsHash}</Mono>
          </div>
        )}
      </div>
    </div>
  );
}
