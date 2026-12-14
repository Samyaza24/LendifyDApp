import { Principal } from '@icp-sdk/core/principal';
import { AlertTriangle, BadgeCheck, Search, ShieldOff, Users } from 'lucide-react';
import { useState } from 'react';
import { Navigate } from 'react-router';
import type { AdminUser } from '../../bindings/lendify_backend';
import { useAction, useAdminUsers, useMe } from '../../api/hooks';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/Dialog';
import { Field, Input } from '../../components/ui/Field';
import { Avatar, CopyButton, EmptyState, ErrorState, PageHeader, Skeleton } from '../../components/ui/misc';
import { formatDate, shortPrincipal } from '../../lib/format';
import { call } from '../../lib/result';

export function Admin() {
  const me = useMe();
  const isOwner = me.data?.is_owner ?? false;
  const users = useAdminUsers(isOwner);
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<AdminUser | null>(null);
  const [newOwner, setNewOwner] = useState('');
  const [confirmTransfer, setConfirmTransfer] = useState(false);

  const setVerified = useAction((b, a: { id: Principal; verified: boolean }) => call(b.set_verified(a.id, a.verified)), {
    success: 'Verification updated. The user has been notified.',
    onSuccess: () => setTarget(null),
  });
  const sweep = useAction((b) => call(b.run_overdue_sweep()), {
    success: (moved) => (moved.length ? `${moved.length} loan${moved.length > 1 ? 's' : ''} updated.` : 'Nothing was overdue or expired.'),
  });
  const transfer = useAction((b, p: Principal) => call(b.transfer_ownership(p)), { success: 'Administrator role transferred.', onSuccess: () => setConfirmTransfer(false) });

  if (me.isPending) return <Skeleton className="h-64" />;
  if (!isOwner) return <Navigate to="/" replace />;

  const q = query.trim().toLowerCase();
  const shown = (users.data ?? []).filter(
    (u) => !q || u.display_name.toLowerCase().includes(q) || (u.full_name ?? '').toLowerCase().includes(q) || u.id.toText().includes(q),
  );
  let parsedOwner: Principal | null = null;
  try {
    parsedOwner = newOwner.trim() ? Principal.fromText(newOwner.trim()) : null;
  } catch {
    parsedOwner = null;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Administration"
        description="Verify people after checking their identity outside the app."
        action={
          <Button variant="secondary" size="sm" onClick={() => sweep.mutate(undefined)} loading={sweep.isPending}>
            Run overdue check now
          </Button>
        }
      />

      <Card>
        <CardHeader title="Users" description={users.data ? `${users.data.length} accounts` : undefined} />
        <CardBody className="pb-0">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name or ID" className="pl-9" aria-label="Search users" />
          </div>
        </CardBody>
        {users.error ? (
          <div className="p-5">
            <ErrorState error={users.error} onRetry={() => users.refetch()} />
          </div>
        ) : users.isPending ? (
          <div className="p-5">
            <Skeleton className="h-24" />
          </div>
        ) : shown.length === 0 ? (
          <EmptyState icon={<Users className="size-5" />} title={q ? 'No matches' : 'No accounts yet'} />
        ) : (
          <ul className="mt-4 divide-y divide-line border-t border-line">
            {shown.map((u) => (
              <li key={u.id.toText()} className="flex flex-wrap items-center gap-3 px-5 py-3">
                <Avatar name={u.display_name} />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 truncate text-sm font-medium">
                    {u.full_name ?? u.display_name}
                    {u.verified && <BadgeCheck className="size-4 text-accent" aria-label="Verified" />}
                  </p>
                  <p className="flex items-center gap-1 text-xs text-muted">
                    <span className="font-mono">{shortPrincipal(u.id.toText())}</span>
                    <CopyButton text={u.id.toText()} label="Copy" className="py-0" /> · joined {formatDate(u.created_at)} · score {u.credit_score}
                  </p>
                </div>
                {u.defaulted && <Badge tone="bad">Defaulted</Badge>}
                <Button size="sm" variant={u.verified ? 'ghost' : 'secondary'} onClick={() => setTarget(u)} icon={u.verified ? <ShieldOff className="size-4" /> : <BadgeCheck className="size-4" />}>
                  {u.verified ? 'Remove verification' : 'Verify'}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title="Transfer administrator role" description="The new administrator takes over verification. You lose access to this page." />
        <CardBody>
          <form
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
            onSubmit={(e) => {
              e.preventDefault();
              if (parsedOwner) setConfirmTransfer(true);
            }}
          >
            <div className="flex-1">
              <Field label="New administrator’s ID" error={newOwner.trim() && !parsedOwner ? 'Not a valid principal ID' : null}>
                {(p) => <Input {...p} value={newOwner} onChange={(e) => setNewOwner(e.target.value)} className="font-mono" spellCheck={false} />}
              </Field>
            </div>
            <Button type="submit" variant="secondary" disabled={!parsedOwner}>
              Transfer
            </Button>
          </form>
        </CardBody>
      </Card>

      <ConfirmDialog
        open={target !== null}
        onClose={() => setTarget(null)}
        title={target?.verified ? 'Remove verification?' : 'Verify this person?'}
        body={
          target?.verified ? (
            <p>{target.display_name} will need collateral again and their limit drops to ₱5,000 for new requests.</p>
          ) : (
            <p>Only verify {target?.full_name ?? target?.display_name} after checking a government ID in person or by video call. Verified users can take unsecured loans.</p>
          )
        }
        confirmLabel={target?.verified ? 'Remove verification' : 'Verify'}
        danger={target?.verified}
        loading={setVerified.isPending}
        onConfirm={() => target && setVerified.mutate({ id: target.id, verified: !target.verified })}
      />
      <ConfirmDialog
        open={confirmTransfer}
        onClose={() => setConfirmTransfer(false)}
        title="Transfer the administrator role?"
        body={
          <p className="flex gap-2">
            <AlertTriangle className="size-4 shrink-0 text-warn" />
            {parsedOwner ? shortPrincipal(parsedOwner.toText()) : ''} becomes the administrator immediately. Only they can give the role back.
          </p>
        }
        confirmLabel="Transfer role"
        danger
        loading={transfer.isPending}
        onConfirm={() => parsedOwner && transfer.mutate(parsedOwner)}
      />
    </div>
  );
}
