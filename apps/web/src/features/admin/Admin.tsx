import type { AdminUserDto, ContestDto, Role } from '@lendify/api/dto';
import { BadgeCheck, Gavel, Search, ShieldCheck, ShieldOff, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router';
import { useAction, useAudit, useContests, useMe, useAdminUsers, useVerifications } from '../../api/hooks';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card, CardBody, CardHeader } from '../../components/ui/Card';
import { ConfirmDialog, Dialog } from '../../components/ui/Dialog';
import { Field, Input, Select, Textarea } from '../../components/ui/Field';
import { Avatar, EmptyState, ErrorState, PageHeader, Skeleton } from '../../components/ui/misc';
import { api } from '../../lib/api';
import { cx } from '../../lib/cx';
import { formatDate, formatDateTime, peso } from '../../lib/format';

type Tab = 'people' | 'contests' | 'audit';
const TABS: { id: Tab; label: string }[] = [
  { id: 'people', label: 'People' },
  { id: 'contests', label: 'Contested payments' },
  { id: 'audit', label: 'Audit log' },
];

export function Admin() {
  const me = useMe();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find((t) => t.id === params.get('tab'))?.id ?? 'people') as Tab;
  const isStaff = !!me.data && me.data.role !== 'user';
  const contests = useContests(isStaff);

  if (me.isPending) return <Skeleton className="h-64" />;
  if (!isStaff) return <Navigate to="/" replace />;

  return (
    <div className="space-y-6">
      <PageHeader title="Administration" description="Verify people, settle contested payments and review what changed." />
      <div role="tablist" aria-label="Admin sections" className="inline-flex flex-wrap rounded-lg border border-line bg-surface p-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setParams(t.id === 'people' ? {} : { tab: t.id }, { replace: true })}
            className={cx(
              'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium',
              tab === t.id ? 'bg-accent-soft text-accent' : 'text-muted hover:text-fg',
            )}
          >
            {t.label}
            {t.id === 'contests' && !!contests.data?.length && <Badge tone="warn">{contests.data.length}</Badge>}
          </button>
        ))}
      </div>
      {tab === 'people' && <People isAdmin={me.data!.role === 'admin'} myId={me.data!.id} />}
      {tab === 'contests' && <Contests items={contests.data} error={contests.error} loading={contests.isPending} />}
      {tab === 'audit' && <Audit isAdmin={me.data!.role === 'admin'} />}
    </div>
  );
}

// ---------- people ----------

function People({ isAdmin, myId }: { isAdmin: boolean; myId: string }) {
  const [query, setQuery] = useState('');
  const users = useAdminUsers(true, query.trim());
  const [verifying, setVerifying] = useState<AdminUserDto | null>(null);
  const [revoking, setRevoking] = useState<AdminUserDto | null>(null);
  const [history, setHistory] = useState<AdminUserDto | null>(null);
  const setRole = useAction(({ id, role }: { id: string; role: Role }) => api.put(`/admin/users/${id}/role`, { role }), {
    success: 'Role updated.',
  });
  const revoke = useAction(({ id, reason }: { id: string; reason: string }) => api.post(`/admin/users/${id}/revoke`, { reason }), {
    success: 'Verification removed.',
    onSuccess: () => setRevoking(null),
  });

  return (
    <Card>
      <CardHeader title="People" description={users.data ? `${users.data.items.length} shown` : undefined} />
      <CardBody className="pb-0">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name or @handle"
            className="pl-9"
            aria-label="Search people"
          />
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
      ) : users.data.items.length === 0 ? (
        <EmptyState icon={<Users className="size-5" />} title={query ? 'No matches' : 'No accounts yet'} />
      ) : (
        <ul className="mt-4 divide-y divide-line border-t border-line">
          {users.data.items.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <Avatar name={u.displayName} />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 truncate text-sm font-medium">
                  {u.legalName ?? u.displayName}
                  {u.verified && <BadgeCheck className="size-4 text-accent" aria-label="Verified" />}
                </p>
                <p className="text-xs text-muted">
                  {u.handle ? `@${u.handle} · ` : ''}joined {formatDate(u.createdAt)} · score {u.creditScore}
                  {u.verifiedUntil && ` · verified until ${formatDate(u.verifiedUntil)}`}
                </p>
              </div>
              {u.deleted && <Badge>Deleted</Badge>}
              {u.defaulted && <Badge tone="bad">Defaulted</Badge>}
              {u.role !== 'user' && <Badge tone="accent">{u.role}</Badge>}
              <Button size="sm" variant="ghost" onClick={() => setHistory(u)}>
                History
              </Button>
              {!u.deleted && u.id !== myId && (
                <Button
                  size="sm"
                  variant={u.verified ? 'ghost' : 'secondary'}
                  onClick={() => (u.verified ? setRevoking(u) : setVerifying(u))}
                  icon={u.verified ? <ShieldOff className="size-4" /> : <ShieldCheck className="size-4" />}
                >
                  {u.verified ? 'Remove' : 'Verify'}
                </Button>
              )}
              {isAdmin && !u.deleted && (
                <Select
                  aria-label={`Role for ${u.displayName}`}
                  className="h-8 w-28 text-xs"
                  value={u.role}
                  onChange={(e) => setRole.mutate({ id: u.id, role: e.target.value as Role })}
                >
                  <option value="user">User</option>
                  <option value="support">Support</option>
                  <option value="admin">Admin</option>
                </Select>
              )}
            </li>
          ))}
        </ul>
      )}
      <VerifyDialog user={verifying} onClose={() => setVerifying(null)} />
      <HistoryDialog user={history} onClose={() => setHistory(null)} />
      <ConfirmDialog
        open={revoking !== null}
        onClose={() => setRevoking(null)}
        title={`Remove ${revoking?.displayName ?? ''}'s verification?`}
        body="New requests will need collateral and are limited to ₱5,000. The reason is kept in the audit log."
        reason={{ label: 'Reason', required: true, placeholder: 'e.g. ID found to be expired' }}
        confirmLabel="Remove verification"
        danger
        loading={revoke.isPending}
        onConfirm={(reason) => revoking && revoke.mutate({ id: revoking.id, reason })}
      />
    </Card>
  );
}

function VerifyDialog({ user, onClose }: { user: AdminUserDto | null; onClose: () => void }) {
  const [method, setMethod] = useState('Government ID checked in person');
  const [evidence, setEvidence] = useState('');
  const [months, setMonths] = useState('12');
  const verify = useAction(
    () => api.post(`/admin/users/${user!.id}/verify`, { method, evidenceNote: evidence.trim(), validMonths: Number(months) }),
    {
      success: 'Verified. They have been notified.',
      onSuccess: () => {
        setEvidence('');
        onClose();
      },
    },
  );
  return (
    <Dialog open={user !== null} onClose={onClose} title={`Verify ${user?.legalName ?? user?.displayName ?? ''}`}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          verify.mutate(undefined);
        }}
      >
        <p className="text-sm text-muted">
          Only verify after seeing a valid government ID that matches this person. Your name is recorded with the verification.
        </p>
        <Field label="How you checked">
          {(p) => (
            <Select {...p} value={method} onChange={(e) => setMethod(e.target.value)}>
              <option>Government ID checked in person</option>
              <option>Government ID on a live video call</option>
              <option>PhilSys ID verified</option>
            </Select>
          )}
        </Field>
        <Field label="What you saw" hint="ID type and its last 4 digits. Never the full number.">
          {(p) => (
            <Textarea
              {...p}
              value={evidence}
              onChange={(e) => setEvidence(e.target.value)}
              maxLength={1000}
              placeholder="UMID ending 1234, photo matches"
              required
            />
          )}
        </Field>
        <Field label="Valid for">
          {(p) => (
            <Select {...p} value={months} onChange={(e) => setMonths(e.target.value)}>
              <option value="6">6 months</option>
              <option value="12">12 months</option>
              <option value="24">24 months</option>
            </Select>
          )}
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={verify.isPending} disabled={evidence.trim().length < 3}>
            Verify
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function HistoryDialog({ user, onClose }: { user: AdminUserDto | null; onClose: () => void }) {
  const list = useVerifications(user?.id ?? null);
  return (
    <Dialog open={user !== null} onClose={onClose} title={`Verification history: ${user?.displayName ?? ''}`}>
      {list.isPending ? (
        <Skeleton className="h-20" />
      ) : !list.data?.length ? (
        <p className="text-sm text-muted">Never verified.</p>
      ) : (
        <ul className="space-y-3 text-sm">
          {list.data.map((v) => (
            <li key={v.id} className="rounded-lg border border-line p-3">
              <p className="font-medium">{v.method}</p>
              <p className="text-muted">{v.evidenceNote}</p>
              <p className="mt-1 text-xs text-muted">
                By {v.verifiedBy.displayName} on {formatDate(v.verifiedAt)} · expires {formatDate(v.expiresAt)}
                {v.revokedAt && ` · removed ${formatDate(v.revokedAt)}`}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}

// ---------- contests ----------

function Contests({ items, error, loading }: { items?: ContestDto[]; error: unknown; loading: boolean }) {
  const [deciding, setDeciding] = useState<ContestDto | null>(null);
  const [outcome, setOutcome] = useState<'borrower' | 'lender'>('borrower');
  const [note, setNote] = useState('');
  const resolve = useAction(
    () => api.post(`/admin/loans/${deciding!.loanId}/repayments/${deciding!.index}/resolve`, { outcome, note: note.trim() }),
    {
      success: 'Decision recorded. Both people have been told.',
      onSuccess: () => {
        setDeciding(null);
        setNote('');
      },
    },
  );

  if (error) return <ErrorState error={error} />;
  return (
    <Card>
      <CardHeader
        title="Contested payments"
        description="A borrower says they paid; the lender rejected it. Read both sides on the loan page, then decide."
      />
      {loading ? (
        <div className="p-5">
          <Skeleton className="h-20" />
        </div>
      ) : !items?.length ? (
        <EmptyState icon={<Gavel className="size-5" />} title="Nothing to review" />
      ) : (
        <ul className="divide-y divide-line">
          {items.map((c) => (
            <li key={`${c.loanId}-${c.index}`} className="space-y-2 px-5 py-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">
                  {peso(c.amount)} by {c.method} · {c.borrower.displayName} → {c.lender.displayName}
                </p>
                <span className="text-xs text-muted">opened {formatDateTime(c.openedAt)}</span>
              </div>
              <p>
                <span className="text-muted">Lender rejected it: </span>
                {c.rejectionReason ?? '—'}
              </p>
              <p>
                <span className="text-muted">Borrower says: </span>
                {c.reason}
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Link to={`/loans/${c.loanId}`} className="inline-flex h-8 items-center rounded-lg px-3 text-sm text-info hover:underline">
                  Open loan and receipt
                </Link>
                <Button size="sm" onClick={() => setDeciding(c)}>
                  Decide
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={deciding !== null} onClose={() => setDeciding(null)} title="Decide this contested payment">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            resolve.mutate(undefined);
          }}
        >
          <fieldset className="space-y-2 text-sm">
            <legend className="mb-1 font-medium">Outcome</legend>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="outcome"
                checked={outcome === 'borrower'}
                onChange={() => setOutcome('borrower')}
                className="accent-[var(--accent)]"
              />
              The payment was made: count it as confirmed
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="outcome"
                checked={outcome === 'lender'}
                onChange={() => setOutcome('lender')}
                className="accent-[var(--accent)]"
              />
              Not proven: keep the rejection
            </label>
          </fieldset>
          <Field label="Reason (both people see it)">
            {(p) => (
              <Textarea
                {...p}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={2000}
                placeholder="e.g. Bank statement shows the transfer on Jan 5"
                required
              />
            )}
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeciding(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={resolve.isPending} disabled={note.trim().length < 3}>
              Record decision
            </Button>
          </div>
        </form>
      </Dialog>
    </Card>
  );
}

// ---------- audit ----------

function Audit({ isAdmin }: { isAdmin: boolean }) {
  const [entity, setEntity] = useState('');
  const audit = useAudit(true, entity.trim());
  const check = useAction(() => api.get<{ ok: boolean; checked: number; brokenAt: number | null }>('/admin/audit/verify'), {
    success: (r) =>
      r.ok ? `Audit log intact: ${r.checked} entries verified.` : `Audit log broken at entry ${r.brokenAt}. Investigate immediately.`,
  });
  const sweep = useAction(() => api.post<{ expired: number; overdue: number }>('/admin/sweep'), {
    success: (r) => `Sweep done: ${r.expired} expired, ${r.overdue} moved to overdue.`,
  });

  return (
    <Card>
      <CardHeader
        title="Audit log"
        description="Every change, in order. Each entry is chained to the one before, so edits are detectable."
        action={
          isAdmin && (
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => check.mutate(undefined)} loading={check.isPending}>
                Check integrity
              </Button>
              <Button size="sm" variant="ghost" onClick={() => sweep.mutate(undefined)} loading={sweep.isPending}>
                Run overdue check
              </Button>
            </div>
          )
        }
      />
      <CardBody className="pb-0">
        <Input
          value={entity}
          onChange={(e) => setEntity(e.target.value)}
          placeholder="Filter by loan or user ID"
          aria-label="Filter by loan or user ID"
          className="font-mono"
        />
      </CardBody>
      {audit.isPending ? (
        <div className="p-5">
          <Skeleton className="h-40" />
        </div>
      ) : audit.error ? (
        <div className="p-5">
          <ErrorState error={audit.error} />
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto border-t border-line">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-muted">
              <tr>
                <th className="px-5 py-2 font-medium">When</th>
                <th className="px-3 py-2 font-medium">Who</th>
                <th className="px-3 py-2 font-medium">What</th>
                <th className="px-5 py-2 font-medium">On</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {audit.data.items.map((a) => (
                <tr key={a.id}>
                  <td className="px-5 py-2 whitespace-nowrap text-muted">{formatDateTime(a.at)}</td>
                  <td className="px-3 py-2">{a.actor?.displayName ?? 'System'}</td>
                  <td className="px-3 py-2 font-mono text-xs">{a.action}</td>
                  <td className="px-5 py-2">
                    {a.entityType === 'loan' ? (
                      <Link to={`/loans/${a.entityId}`} className="font-mono text-xs text-info hover:underline">
                        {a.entityId.slice(0, 8)}
                      </Link>
                    ) : (
                      <span className="font-mono text-xs text-muted">
                        {a.entityType} {a.entityId.slice(0, 8)}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
