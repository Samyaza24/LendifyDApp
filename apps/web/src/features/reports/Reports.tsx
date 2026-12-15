import type { CashReportDto, CollectionsReportDto, DisbursementsReportDto, PortfolioReportDto, StaffDto } from '@lendify/api/dto';
import { useState } from 'react';
import { useApi } from '../../api/hooks';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { Field, Input } from '../../components/ui/Field';
import { PageHeader, Stat } from '../../components/ui/misc';
import { Rows, Table } from '../../components/ui/Table';
import { formatCivil, peso, todayManila } from '../../lib/format';
import { PAYMENT_METHOD, PAYMENT_STATUS } from '../../lib/labels';

const pct = (x: number | null) => (x === null ? '—' : `${(x * 100).toFixed(1)}%`);

export function Reports() {
  const today = todayManila();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const [day, setDay] = useState(today);
  const portfolio = useApi<PortfolioReportDto>('/reports/portfolio');
  const coll = useApi<CollectionsReportDto>(`/reports/collections?from=${from}&to=${to}`);
  const disb = useApi<DisbursementsReportDto>(`/reports/disbursements?from=${from}&to=${to}`);
  const cash = useApi<CashReportDto>(`/reports/cash?date=${day}`);
  const staff = useApi<StaffDto[]>('/staff');
  const name = (id: string) => staff.data?.find((s) => s.id === id)?.name ?? id.slice(0, 8);
  const p = portfolio.data;

  return (
    <div className="space-y-6">
      <PageHeader title="Reports" />
      {p && (
        <Card>
          <CardHeader title="Portfolio" description={`As of ${formatCivil(p.asOf)}`} />
          <CardBody className="space-y-4">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
              <Stat label="Active loans" value={p.activeLoans} />
              <Stat label="Principal outstanding" value={peso(p.principalOutstanding)} />
              <Stat label="PAR 30" value={pct(p.par30)} />
              <Stat label="PAR 60" value={pct(p.par60)} />
              <Stat label="PAR 90" value={pct(p.par90)} />
            </div>
            <Table
              rows={p.aging}
              rowKey={(a) => a.bucket}
              columns={[
                { header: 'Days past due', cell: (a) => a.bucket },
                { header: 'Loans', align: 'right', cell: (a) => a.loans },
                { header: 'Principal', align: 'right', cell: (a) => peso(a.principal) },
              ]}
            />
            <p className="text-sm text-muted">
              Written off: {p.writtenOff.loans} loans, {peso(p.writtenOff.outstanding)} outstanding
            </p>
          </CardBody>
        </Card>
      )}

      <Card>
        <CardHeader title="Period" />
        <CardBody className="space-y-4">
          <div className="grid max-w-md grid-cols-2 gap-3">
            <Field label="From">{(f) => <Input {...f} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
            <Field label="To">{(f) => <Input {...f} type="date" value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            {coll.data && (
              <div>
                <h3 className="mb-2 text-sm font-semibold">Collections</h3>
                <Rows
                  items={[
                    ['Scheduled due', peso(coll.data.due)],
                    ['Collected', peso(coll.data.collected)],
                    ['Collection efficiency', pct(coll.data.efficiency)],
                  ]}
                />
              </div>
            )}
            {disb.data && (
              <div>
                <h3 className="mb-2 text-sm font-semibold">Disbursements</h3>
                <Rows
                  items={[
                    ['Loans released', disb.data.loans],
                    ['Principal', peso(disb.data.principal)],
                    ['Fees', peso(disb.data.fees)],
                    ['Net proceeds', peso(disb.data.netProceeds)],
                    ...disb.data.byProduct.map((b): [string, string] => [b.productName, `${b.loans} · ${peso(b.principal)}`]),
                  ]}
                />
              </div>
            )}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Daily cash" />
        <CardBody className="space-y-4">
          <div className="max-w-48">
            <Field label="Date">{(f) => <Input {...f} type="date" value={day} onChange={(e) => setDay(e.target.value)} />}</Field>
          </div>
          {cash.data && (
            <>
              <Table
                rows={cash.data.collections}
                rowKey={(c) => `${c.staffId}-${c.method}-${c.status}`}
                empty={<p className="text-sm text-muted">No collections.</p>}
                columns={[
                  { header: 'Received by', cell: (c) => name(c.staffId) },
                  { header: 'Method', cell: (c) => PAYMENT_METHOD[c.method] },
                  { header: 'Status', cell: (c) => PAYMENT_STATUS[c.status].label },
                  { header: 'Count', align: 'right', cell: (c) => c.count },
                  { header: 'Amount', align: 'right', cell: (c) => peso(c.amount) },
                ]}
              />
              <Table
                rows={cash.data.releases}
                rowKey={(r) => `${r.staffId}-${r.method}`}
                empty={<p className="text-sm text-muted">No releases.</p>}
                columns={[
                  { header: 'Released by', cell: (r) => name(r.staffId) },
                  { header: 'Method', cell: (r) => PAYMENT_METHOD[r.method] },
                  { header: 'Loans', align: 'right', cell: (r) => r.count },
                  { header: 'Net proceeds', align: 'right', cell: (r) => peso(r.netProceeds) },
                ]}
              />
            </>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
