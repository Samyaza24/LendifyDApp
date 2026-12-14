import { HandCoins, Inbox } from 'lucide-react';
import { useLoans, useMe } from '../../api/hooks';
import { InviteCard } from '../../components/InviteCard';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { EmptyState, ErrorState, PageHeader, Skeleton } from '../../components/ui/misc';
import { LoanRow } from '../loans/LoanRow';

export function Lend() {
  const loans = useLoans('lending');
  const me = useMe().data;
  const mine = loans.data?.items ?? [];
  const requests = mine.filter((l) => l.status === 'pending');
  const funding = mine.filter((l) => l.status === 'funded' || l.status === 'active' || l.status === 'overdue');

  return (
    <div className="space-y-6">
      <PageHeader title="Lend" description="Requests sent to you, and the loans you are funding." />

      {me?.handle && (
        <Card>
          <CardBody>
            <InviteCard handle={me.handle} />
          </CardBody>
        </Card>
      )}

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
                  <LoanRow key={l.id} loan={l} />
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<Inbox className="size-5" />}
                title="No requests right now"
                body="When someone uses your invite link, their request appears here and you get a message."
              />
            )}
          </Card>

          <Card>
            <CardHeader title="Loans you are funding" />
            {funding.length ? (
              <div className="divide-y divide-line">
                {funding.map((l) => (
                  <LoanRow key={l.id} loan={l} />
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<HandCoins className="size-5" />}
                title="Nothing funded yet"
                body="Loans you accept show up here until they are repaid."
              />
            )}
          </Card>
        </>
      )}
    </div>
  );
}
