import { AlertTriangle, BadgeCheck } from 'lucide-react';
import type { PublicProfile } from '../../../bindings/lendify_backend';
import { Badge } from '../../../components/ui/Badge';
import { Card, CardHeader } from '../../../components/ui/Card';
import { Avatar, CopyButton } from '../../../components/ui/misc';
import { formatDate, shortPrincipal } from '../../../lib/format';

function Person({ role, p, isMe }: { role: string; p: PublicProfile; isMe: boolean }) {
  const s = p.stats;
  return (
    <div className="flex gap-3 px-5 py-4">
      <Avatar name={p.display_name} />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="font-medium">{p.full_name ?? p.display_name}</p>
          {p.verified && <BadgeCheck className="size-4 text-accent" aria-label="Identity verified" />}
          <span className="text-xs text-muted">
            {role}
            {isMe && ' · you'}
          </span>
        </div>
        <div className="flex items-center gap-1 text-xs text-muted">
          <span className="font-mono" title={p.id.toText()}>
            {shortPrincipal(p.id.toText())}
          </span>
          <CopyButton text={p.id.toText()} label="Copy" className="py-0.5" />
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Badge tone={p.credit_score >= 600 ? 'ok' : p.credit_score >= 400 ? 'neutral' : 'bad'}>Score {p.credit_score}</Badge>
          <Badge>{s.completed_as_borrower} repaid</Badge>
          {s.active_as_borrower > 0 && <Badge>{s.active_as_borrower} borrowing now</Badge>}
          {!p.verified && <Badge tone="info">Unverified</Badge>}
          {p.defaulted && (
            <Badge tone="bad">
              <AlertTriangle className="size-3" /> Has defaulted
            </Badge>
          )}
        </div>
        {p.member_since && <p className="text-xs text-muted">Member since {formatDate(p.member_since)}</p>}
      </div>
    </div>
  );
}

export function Parties({ borrower, lender, me }: { borrower: PublicProfile; lender: PublicProfile; me: string }) {
  return (
    <Card>
      <CardHeader title="People" />
      <div className="divide-y divide-line">
        <Person role="Borrower" p={borrower} isMe={borrower.id.toText() === me} />
        <Person role="Lender" p={lender} isMe={lender.id.toText() === me} />
      </div>
    </Card>
  );
}
