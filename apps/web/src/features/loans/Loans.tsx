import type { LoanSummaryDto, Page } from '@lendify/api/dto';
import type { LoanStatus } from '@lendify/domain';
import { LayoutList } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useApi } from '../../api/hooks';
import { StatusBadge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { EmptyState, ErrorState, PageHeader, Skeleton } from '../../components/ui/misc';
import { Table, Tabs } from '../../components/ui/Table';
import { formatCivil, peso } from '../../lib/format';

const VIEWS: Record<string, { label: string; status: LoanStatus[] }> = {
  pipeline: { label: 'Applications', status: ['draft', 'submitted', 'approved', 'for_release'] },
  active: { label: 'Active', status: ['active'] },
  closed: { label: 'Closed', status: ['closed', 'restructured', 'written_off', 'rejected', 'cancelled'] },
};

export function LoanTable({ rows }: { rows: LoanSummaryDto[] }) {
  const navigate = useNavigate();
  return (
    <Table
      rows={rows}
      rowKey={(l) => l.id}
      onRow={(l) => navigate(`/loans/${l.id}`)}
      empty={<EmptyState icon={<LayoutList className="size-5" />} title="No loans here" />}
      columns={[
        { header: 'Loan', cell: (l) => <span className="font-mono text-xs">{l.loanNo}</span> },
        { header: 'Client', cell: (l) => l.client.name },
        { header: 'Product', cell: (l) => l.productName, className: 'hidden md:table-cell' },
        { header: 'Principal', align: 'right', cell: (l) => peso(l.principal) },
        { header: 'Outstanding', align: 'right', cell: (l) => (l.releaseDate ? peso(l.outstanding) : '—') },
        { header: 'Next due', cell: (l) => formatCivil(l.nextDueDate), className: 'hidden md:table-cell' },
        { header: 'DPD', align: 'right', cell: (l) => (l.dpd ? <span className="font-medium text-bad">{l.dpd}</span> : '—') },
        { header: 'Status', cell: (l) => <StatusBadge status={l.status} /> },
      ]}
    />
  );
}

export function Loans() {
  const [view, setView] = useState<keyof typeof VIEWS>('pipeline');
  const page = useApi<Page<LoanSummaryDto>>(`/loans?status=${VIEWS[view]!.status.join(',')}&limit=200`, { poll: true });
  return (
    <>
      <PageHeader title="Loans" />
      <Tabs value={view} onChange={setView} items={Object.entries(VIEWS).map(([k, v]) => [k, v.label])} />
      <Card>
        {page.isError ? (
          <ErrorState error={page.error} />
        ) : page.data ? (
          <LoanTable rows={page.data.items} />
        ) : (
          <Skeleton className="m-4 h-24" />
        )}
      </Card>
    </>
  );
}
