import { AlertTriangle, BadgeCheck, Send } from 'lucide-react';
import { useParams } from 'react-router';
import { useMe, usePublicProfile } from '../../api/hooks';
import { Badge } from '../../components/ui/Badge';
import { ButtonLink } from '../../components/ui/Button';
import { Card, CardBody } from '../../components/ui/Card';
import { Avatar, ErrorState, Skeleton } from '../../components/ui/misc';
import { formatDate } from '../../lib/format';

/** Where an invite link lands: who this person is, and a way to ask them for a loan */
export function Invite() {
  const { handle = '' } = useParams();
  const profile = usePublicProfile(handle);
  const me = useMe().data;

  if (profile.isPending) return <Skeleton className="mx-auto h-56 max-w-md" />;
  if (profile.error) return <ErrorState error={profile.error} />;
  const p = profile.data;
  const isMe = me?.id === p.id;

  return (
    <Card className="mx-auto max-w-md">
      <CardBody className="flex flex-col items-center gap-3 py-8 text-center">
        <Avatar name={p.displayName} className="size-16 text-xl" />
        <div>
          <h1 className="flex items-center justify-center gap-1.5 text-xl font-semibold">
            {p.legalName ?? p.displayName}
            {p.verified && <BadgeCheck className="size-5 text-accent" aria-label="Identity verified" />}
          </h1>
          <p className="text-sm text-muted">
            @{p.handle} · member since {formatDate(p.memberSince)}
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-1.5">
          {p.verified ? <Badge tone="ok">Verified</Badge> : <Badge tone="info">Not verified</Badge>}
          <Badge>{p.record.activeAsLender} loans funding now</Badge>
          {p.defaulted && (
            <Badge tone="bad">
              <AlertTriangle className="size-3" /> Has defaulted
            </Badge>
          )}
        </div>
        {isMe ? (
          <p className="mt-2 text-sm text-muted">This is your own invite page. Share its link so people can request loans from you.</p>
        ) : (
          <ButtonLink to={`/borrow?lender=${encodeURIComponent(p.handle ?? '')}`} size="lg" className="mt-3 w-full">
            <Send className="size-4" /> Request a loan from {p.displayName.split(' ')[0]}
          </ButtonLink>
        )}
      </CardBody>
    </Card>
  );
}
