import type { CollectionItemDto, LoanSummaryDto, Page, PortfolioReportDto, RemittanceDto } from '@lendify/api/dto';
import { can } from '@lendify/domain';
import { useApi, useMe } from '../../api/hooks';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { PageHeader, Stat } from '../../components/ui/misc';
import { peso } from '../../lib/format';
import { LoanTable } from '../loans/Loans';

/** Work queues for the signed-in role */
export function Home() {
  const me = useMe().data;
  const role = me?.role;
  const approvals = useApi<Page<LoanSummaryDto>>(role && can(role, 'loan.approve') ? '/loans?status=submitted' : null, { poll: true });
  const drafts = useApi<Page<LoanSummaryDto>>(role && can(role, 'loan.prepare') ? '/loans?status=draft,approved' : null, { poll: true });
  const release = useApi<Page<LoanSummaryDto>>(role && can(role, 'loan.release') ? '/loans?status=for_release' : null, { poll: true });
  const collections = useApi<CollectionItemDto[]>(role && can(role, 'collections.work') ? '/collections' : null, { poll: true });
  const remittances = useApi<RemittanceDto[]>(role && can(role, 'payment.remit') ? '/remittances' : null, { poll: true });
  const portfolio = useApi<PortfolioReportDto>(role && can(role, 'reports.view') ? '/reports/portfolio' : null);
  if (!me) return null;

  const queue = (title: string, rows: LoanSummaryDto[] | undefined) =>
    rows && rows.length > 0 ? (
      <Card>
        <CardHeader title={`${title} (${rows.length})`} />
        <LoanTable rows={rows} />
      </Card>
    ) : null;

  return (
    <div className="space-y-6">
      <PageHeader title={`Good day, ${me.name.split(' ')[0]}`} />
      {portfolio.data && (
        <Card>
          <CardBody className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Stat label="Active loans" value={portfolio.data.activeLoans} />
            <Stat label="Principal outstanding" value={peso(portfolio.data.principalOutstanding)} />
            <Stat
              label="PAR 30"
              value={`${(portfolio.data.par30 * 100).toFixed(1)}%`}
              tone={portfolio.data.par30 > 0.05 ? 'text-bad' : undefined}
            />
            <Stat label="Past due" value={portfolio.data.aging.filter((a) => a.bucket !== 'current').reduce((n, a) => n + a.loans, 0)} />
          </CardBody>
        </Card>
      )}
      {queue('Waiting for your approval', approvals.data?.items)}
      {queue('Ready for release', release.data?.items)}
      {queue('Drafts and approved, to prepare', drafts.data?.items)}
      {remittances.data && remittances.data.length > 0 && (
        <Card>
          <CardHeader
            title={`Remittances to receive (${remittances.data.length})`}
            description={peso(remittances.data.reduce((a, r) => a + r.amount, 0))}
          />
        </Card>
      )}
      {queue('Due or past due', collections.data)}
    </div>
  );
}
