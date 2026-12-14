import type { PublicProfileDto } from '@lendify/api/dto';
import { AlertTriangle, BadgeCheck } from 'lucide-react';
import { Badge } from '../../../components/ui/Badge';
import { Card, CardHeader } from '../../../components/ui/Card';
import { Avatar } from '../../../components/ui/misc';
import { formatDate } from '../../../lib/format';

function Person({ role, p, isMe }: { role: string; p: PublicProfileDto; isMe: boolean }) {
  const r = p.record;
  return (
    <div className="flex gap-3 px-5 py-4">
      <Avatar name={p.displayName} />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="font-medium">{p.legalName ?? p.displayName}</p>
          {p.verified && <BadgeCheck className="size-4 text-accent" aria-label="Identity verified" />}
          <span className="text-xs text-muted">
            {role}
            {isMe && ' · you'}
          </span>
        </div>
        {p.handle && <p className="text-xs text-muted">@{p.handle}</p>}
        <div className="flex flex-wrap gap-1.5">
          <Badge tone={p.creditScore >= 600 ? 'ok' : p.creditScore >= 400 ? 'neutral' : 'bad'}>Score {p.creditScore}</Badge>
          <Badge>{r.completedAsBorrower} repaid</Badge>
          {/* How many different verified lenders that record comes from */}
          {r.completedAsBorrower > 0 && (
            <Badge>
              {r.qualifyingLenders} verified lender{r.qualifyingLenders === 1 ? '' : 's'}
            </Badge>
          )}
          {r.activeAsBorrower > 0 && <Badge>{r.activeAsBorrower} borrowing now</Badge>}
          {!p.verified && <Badge tone="info">Unverified</Badge>}
          {p.defaulted && (
            <Badge tone="bad">
              <AlertTriangle className="size-3" /> Has defaulted
            </Badge>
          )}
        </div>
        <p className="text-xs text-muted">Member since {formatDate(p.memberSince)}</p>
      </div>
    </div>
  );
}

export function Parties({ borrower, lender, me }: { borrower: PublicProfileDto; lender: PublicProfileDto; me: string }) {
  return (
    <Card>
      <CardHeader title="People" />
      <div className="divide-y divide-line">
        <Person role="Borrower" p={borrower} isMe={borrower.id === me} />
        <Person role="Lender" p={lender} isMe={lender.id === me} />
      </div>
    </Card>
  );
}
