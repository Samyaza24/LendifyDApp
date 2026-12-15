import type { CollectionItemDto, RemittanceDto, StaffDto } from '@lendify/api/dto';
import { Banknote, PhoneCall } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useAction, useApi } from '../../api/hooks';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Dialog } from '../../components/ui/Dialog';
import { Field, Input, Select } from '../../components/ui/Field';
import { EmptyState, ErrorState, PageHeader, Skeleton } from '../../components/ui/misc';
import { Table } from '../../components/ui/Table';
import { api } from '../../lib/api';
import { formatCivil, formatDateTime, parsePeso, peso, todayManila } from '../../lib/format';
import { PAYMENT_METHOD } from '../../lib/labels';

export function Collections() {
  const list = useApi<CollectionItemDto[]>('/collections', { poll: true });
  const [log, setLog] = useState<CollectionItemDto | null>(null);
  if (list.isError) return <ErrorState error={list.error} />;
  return (
    <>
      <PageHeader title="Collections" description="Active loans due today or past due, worst first." />
      <Card>
        {!list.data ? (
          <Skeleton className="m-4 h-24" />
        ) : (
          <Table
            rows={list.data}
            rowKey={(l) => l.id}
            empty={<EmptyState icon={<PhoneCall className="size-5" />} title="Nothing due" body="No active loans are due or past due." />}
            columns={[
              {
                header: 'Loan',
                cell: (l) => (
                  <Link className="font-mono text-xs text-accent hover:underline" to={`/loans/${l.id}`}>
                    {l.loanNo}
                  </Link>
                ),
              },
              { header: 'Client', cell: (l) => l.client.name },
              { header: 'Due now', align: 'right', cell: (l) => peso(l.dueNow) },
              { header: 'DPD', align: 'right', cell: (l) => (l.dpd ? <span className="font-medium text-bad">{l.dpd}</span> : 'today') },
              {
                header: 'Last contact',
                cell: (l) =>
                  l.lastActivity ? (
                    `${formatDateTime(l.lastActivity.at)} · ${l.lastActivity.outcome}`
                  ) : (
                    <span className="text-muted">None</span>
                  ),
              },
              {
                header: 'Promise',
                cell: (l) =>
                  l.openPromise ? (
                    <Badge tone="info">{`${peso(l.openPromise.amount)} by ${formatCivil(l.openPromise.promisedDate)}`}</Badge>
                  ) : (
                    '—'
                  ),
              },
              {
                header: '',
                cell: (l) => (
                  <Button size="sm" variant="secondary" onClick={() => setLog(l)}>
                    Log contact
                  </Button>
                ),
              },
            ]}
          />
        )}
      </Card>
      <ContactDialog loan={log} onClose={() => setLog(null)} />
    </>
  );
}

function ContactDialog({ loan, onClose }: { loan: CollectionItemDto | null; onClose: () => void }) {
  const [kind, setKind] = useState<'call' | 'sms' | 'visit' | 'other'>('call');
  const [outcome, setOutcome] = useState('');
  const [promiseDate, setPromiseDate] = useState('');
  const [promiseAmount, setPromiseAmount] = useState('');
  const save = useAction(
    async () => {
      await api.post(`/loans/${loan!.id}/activities`, { kind, outcome });
      const amount = parsePeso(promiseAmount);
      if (promiseDate && amount) await api.post(`/loans/${loan!.id}/promises`, { promisedDate: promiseDate, amount });
    },
    {
      success: 'Contact logged',
      onSuccess: () => {
        setOutcome('');
        setPromiseDate('');
        setPromiseAmount('');
        onClose();
      },
    },
  );
  return (
    <Dialog open={loan !== null} onClose={onClose} title={`Log contact · ${loan?.loanNo ?? ''}`}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <p className="text-xs text-muted">
          Contact clients only between 8am and 9pm, without threats or disclosure to third parties (SEC fair collection rules).
        </p>
        <Field label="How">
          {(p) => (
            <Select {...p} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
              <option value="call">Call</option>
              <option value="sms">SMS</option>
              <option value="visit">Visit</option>
              <option value="other">Other</option>
            </Select>
          )}
        </Field>
        <Field label="Outcome">{(p) => <Input {...p} value={outcome} onChange={(e) => setOutcome(e.target.value)} required />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Promised date" optional>
            {(p) => <Input {...p} type="date" min={todayManila()} value={promiseDate} onChange={(e) => setPromiseDate(e.target.value)} />}
          </Field>
          <Field label="Promised amount" optional>
            {(p) => (
              <Input {...p} prefix="₱" inputMode="decimal" value={promiseAmount} onChange={(e) => setPromiseAmount(e.target.value)} />
            )}
          </Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={save.isPending} disabled={!outcome.trim()}>
            Save
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

export function Remittances() {
  const list = useApi<RemittanceDto[]>('/remittances', { poll: true });
  const staff = useApi<StaffDto[]>('/staff');
  const remit = useAction((r: RemittanceDto) => api.post(`/loans/${r.loanId}/payments/${r.index}/remit`), { success: 'Received' });
  const name = (id: string) => staff.data?.find((s) => s.id === id)?.name ?? '';
  if (list.isError) return <ErrorState error={list.error} />;
  return (
    <>
      <PageHeader
        title="Remittances"
        description={
          list.data ? `Field collections waiting to be received: ${peso(list.data.reduce((a, r) => a + r.amount, 0))}` : undefined
        }
      />
      <Card>
        {!list.data ? (
          <Skeleton className="m-4 h-24" />
        ) : (
          <Table
            rows={list.data}
            rowKey={(r) => `${r.loanId}-${r.index}`}
            empty={<EmptyState icon={<Banknote className="size-5" />} title="Nothing to receive" />}
            columns={[
              { header: 'Collector', cell: (r) => name(r.postedBy) },
              { header: 'Receipt', cell: (r) => <span className="font-mono text-xs">{r.receiptNo}</span> },
              {
                header: 'Loan',
                cell: (r) => (
                  <Link className="text-accent hover:underline" to={`/loans/${r.loanId}`}>
                    {r.loanNo} · {r.clientName}
                  </Link>
                ),
              },
              { header: 'Paid', cell: (r) => `${formatCivil(r.date)} · ${PAYMENT_METHOD[r.method]}` },
              { header: 'Amount', align: 'right', cell: (r) => peso(r.amount) },
              {
                header: '',
                cell: (r) => (
                  <Button size="sm" loading={remit.isPending} onClick={() => remit.mutate(r)}>
                    Receive
                  </Button>
                ),
              },
            ]}
          />
        )}
      </Card>
    </>
  );
}
