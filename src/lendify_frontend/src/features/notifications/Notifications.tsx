import { AlertTriangle, BadgeCheck, Bell, CheckCheck, CheckCircle2, FileSignature, HandCoins, ReceiptText, XCircle } from 'lucide-react';
import type { ComponentType } from 'react';
import { useNavigate } from 'react-router';
import { NotificationKind as K, type Notification } from '../../bindings/lendify_backend';
import { useAction, useNotifications } from '../../api/hooks';
import { toneText } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState, ErrorState, PageHeader, Skeleton } from '../../components/ui/misc';
import { cx } from '../../lib/cx';
import { relativeTime } from '../../lib/format';
import type { Tone } from '../../lib/labels';
import { call } from '../../lib/result';

const LOOK: Record<K, { icon: ComponentType<{ className?: string }>; tone: Tone }> = {
  [K.LoanRequested]: { icon: HandCoins, tone: 'accent' },
  [K.LoanAccepted]: { icon: FileSignature, tone: 'accent' },
  [K.LoanActivated]: { icon: CheckCircle2, tone: 'ok' },
  [K.LoanDeclined]: { icon: XCircle, tone: 'neutral' },
  [K.LoanCancelled]: { icon: XCircle, tone: 'neutral' },
  [K.LoanExpired]: { icon: XCircle, tone: 'neutral' },
  [K.RepaymentLogged]: { icon: ReceiptText, tone: 'info' },
  [K.RepaymentConfirmed]: { icon: CheckCircle2, tone: 'ok' },
  [K.RepaymentRejected]: { icon: XCircle, tone: 'bad' },
  [K.RepaymentDisputed]: { icon: AlertTriangle, tone: 'warn' },
  [K.LoanCompleted]: { icon: CheckCircle2, tone: 'ok' },
  [K.LoanOverdue]: { icon: AlertTriangle, tone: 'bad' },
  [K.LoanDefaulted]: { icon: AlertTriangle, tone: 'bad' },
  [K.CollateralClaimed]: { icon: AlertTriangle, tone: 'bad' },
  [K.VerificationChanged]: { icon: BadgeCheck, tone: 'accent' },
};

export function Notifications() {
  const list = useNotifications();
  const navigate = useNavigate();
  const markRead = useAction((b, id: bigint) => call(b.mark_read(id)));
  const markAll = useAction((b) => call(b.mark_all_read()), { success: 'All caught up.' });
  const items = list.data ?? [];
  const unread = items.filter((n) => !n.read).length;

  const open = (n: Notification) => {
    if (!n.read) markRead.mutate(n.id);
    navigate(n.loan_id !== undefined ? `/loans/${n.loan_id}` : '/profile');
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title="Notifications"
        description={unread ? `${unread} unread` : undefined}
        action={
          unread > 0 && (
            <Button size="sm" variant="secondary" onClick={() => markAll.mutate(undefined)} loading={markAll.isPending} icon={<CheckCheck className="size-4" />}>
              Mark all read
            </Button>
          )
        }
      />
      {list.error ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : (
        <Card>
          {list.isPending ? (
            <div className="space-y-3 p-5">
              <Skeleton className="h-14" />
              <Skeleton className="h-14" />
            </div>
          ) : items.length === 0 ? (
            <EmptyState icon={<Bell className="size-5" />} title="No notifications yet" body="You will hear about requests, signatures and payments here." />
          ) : (
            <ul className="divide-y divide-line">
              {items.map((n) => {
                const look = LOOK[n.kind];
                return (
                  <li key={n.id.toString()}>
                    <button onClick={() => open(n)} className={cx('flex w-full gap-3 px-5 py-4 text-left transition-colors hover:bg-surface-muted/60', !n.read && 'bg-accent-soft/40')}>
                      <look.icon className={cx('mt-0.5 size-5 shrink-0', toneText[look.tone])} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className={cx('text-sm', n.read ? 'font-medium' : 'font-semibold')}>{n.title}</span>
                          {!n.read && <span className="size-2 rounded-full bg-accent" aria-label="Unread" />}
                        </span>
                        <span className="mt-0.5 block text-sm text-muted">{n.message}</span>
                        <span className="mt-1 block text-xs text-muted">{relativeTime(n.at)}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
