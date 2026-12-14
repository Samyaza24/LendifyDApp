import { HandCoins, Inbox } from 'lucide-react';
import { LoanStatus, Viewer } from '../../bindings/lendify_backend';
import { useMyLoans } from '../../api/hooks';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { CopyButton, EmptyState, ErrorState, Mono, PageHeader, Skeleton } from '../../components/ui/misc';
import { useSession } from '../../lib/auth';
import { LoanRow } from '../loans/LoanRow';

export function Lend() {
  const loans = useMyLoans();
  const { principal } = useSession();
  const asLender = (loans.data ?? []).filter((l) => l.viewer === Viewer.Lender);
  const requests = asLender.filter((l) => l.status === LoanStatus.Pending);
  const active = asLender.filter((l) => [LoanStatus.Funded, LoanStatus.Active, LoanStatus.Incomplete].includes(l.status));

  return (
    <div className="space-y-6">
      <PageHeader title="Lend" description="Requests sent to you, and the loans you are funding." />

      <Card>
        <CardBody className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">Your lender ID</p>
            <Mono className="mt-1 block bg-transparent px-0">{principal.toText()}</Mono>
          </div>
          <CopyButton text={principal.toText()} label="Copy ID" className="self-start border border-line sm:self-center" />
        </CardBody>
      </Card>

      {loans.error ? (
        <ErrorState error={loans.error} onRetry={() => loans.refetch()} />
      ) : (
        <>
          <Card>
            <CardHeader title="Requests for you" description="Open one to see the borrower’s record before you decide." />
            {loans.isPending ? (
              <div className="p-5">
                <Skeleton className="h-12" />
              </div>
            ) : requests.length ? (
              <div className="divide-y divide-line">
                {requests.map((l) => (
                  <LoanRow key={l.id.toString()} loan={l} />
                ))}
              </div>
            ) : (
              <EmptyState icon={<Inbox className="size-5" />} title="No requests right now" body="When someone sends a request to your lender ID, it appears here and you get a notification." />
            )}
          </Card>

          <Card>
            <CardHeader title="Loans you are funding" />
            {active.length ? (
              <div className="divide-y divide-line">
                {active.map((l) => (
                  <LoanRow key={l.id.toString()} loan={l} />
                ))}
              </div>
            ) : (
              <EmptyState icon={<HandCoins className="size-5" />} title="Nothing funded yet" body="Loans you accept show up here until they are repaid." />
            )}
          </Card>
        </>
      )}
    </div>
  );
}
