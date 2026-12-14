import type { NotificationDto } from '@lendify/api/dto';
import {
  AlertTriangle,
  BadgeCheck,
  Bell,
  CheckCheck,
  CheckCircle2,
  FileSignature,
  Gavel,
  HandCoins,
  MessageSquare,
  ReceiptText,
  XCircle,
} from 'lucide-react';
import type { ComponentType } from 'react';
import { useNavigate } from 'react-router';
import { useAction, useNotifications } from '../../api/hooks';
import { toneText } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState, ErrorState, PageHeader, Skeleton } from '../../components/ui/misc';
import { api } from '../../lib/api';
import { cx } from '../../lib/cx';
import { relativeTime } from '../../lib/format';
import type { Tone } from '../../lib/labels';

type Look = { icon: ComponentType<{ className?: string }>; tone: Tone };

const LOOK: Record<string, Look> = {
  loan_requested: { icon: HandCoins, tone: 'accent' },
  loan_accepted: { icon: FileSignature, tone: 'accent' },
  signature_needed: { icon: FileSignature, tone: 'warn' },
  loan_activated: { icon: CheckCircle2, tone: 'ok' },
  loan_declined: { icon: XCircle, tone: 'neutral' },
  loan_cancelled: { icon: XCircle, tone: 'neutral' },
  loan_expired: { icon: XCircle, tone: 'neutral' },
  repayment_logged: { icon: ReceiptText, tone: 'info' },
  repayment_confirmed: { icon: CheckCircle2, tone: 'ok' },
  repayment_rejected: { icon: XCircle, tone: 'bad' },
  repayment_questioned: { icon: AlertTriangle, tone: 'warn' },
  contest_opened: { icon: Gavel, tone: 'warn' },
  contest_resolved: { icon: Gavel, tone: 'info' },
  loan_completed: { icon: CheckCircle2, tone: 'ok' },
  loan_overdue: { icon: AlertTriangle, tone: 'bad' },
  loan_defaulted: { icon: AlertTriangle, tone: 'bad' },
  collateral_claimed: { icon: AlertTriangle, tone: 'bad' },
  note_added: { icon: MessageSquare, tone: 'neutral' },
  verified: { icon: BadgeCheck, tone: 'accent' },
};
const FALLBACK: Look = { icon: Bell, tone: 'neutral' };

export function Notifications() {
  const list = useNotifications();
  const navigate = useNavigate();
  const markRead = useAction((id: number) => api.post(`/notifications/${id}/read`));
  const markAll = useAction(() => api.post('/notifications/read-all'), { success: 'All caught up.' });
  const items = list.data?.items ?? [];
  const unread = items.filter((n) => !n.read).length;

  const open = (n: NotificationDto) => {
    if (!n.read) markRead.mutate(n.id);
    navigate(n.loanId ? `/loans/${n.loanId}` : '/profile');
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title="Notifications"
        description={unread ? `${unread} unread` : undefined}
        action={
          unread > 0 && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => markAll.mutate(undefined)}
              loading={markAll.isPending}
              icon={<CheckCheck className="size-4" />}
            >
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
            <EmptyState
              icon={<Bell className="size-5" />}
              title="No notifications yet"
              body="You will hear about requests, signatures and payments here."
            />
          ) : (
            <ul className="divide-y divide-line">
              {items.map((n) => {
                const look = LOOK[n.kind] ?? FALLBACK;
                return (
                  <li key={n.id}>
                    <button
                      onClick={() => open(n)}
                      className={cx(
                        'flex w-full gap-3 px-5 py-4 text-left transition-colors hover:bg-surface-muted/60',
                        !n.read && 'bg-accent-soft/40',
                      )}
                    >
                      <look.icon className={cx('mt-0.5 size-5 shrink-0', toneText[look.tone])} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className={cx('text-sm', n.read ? 'font-medium' : 'font-semibold')}>{n.title}</span>
                          {!n.read && <span className="size-2 rounded-full bg-accent" aria-label="Unread" />}
                        </span>
                        <span className="mt-0.5 block text-sm text-muted">{n.body}</span>
                        <span className="mt-1 block text-xs text-muted">{relativeTime(n.createdAt)}</span>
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
