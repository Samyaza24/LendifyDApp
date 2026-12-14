// In-app notifications are written in the same transaction as the change they
// describe. Email and SMS are queued only after that transaction commits, so a
// rolled-back change never sends a message.

import { notifications, type Db } from '@lendify/db';
import type { Deps } from '../context.ts';
import type { MessageJob } from '../ports.ts';

export interface Notice {
  userId: string;
  kind: string;
  loanId: string | null;
  title: string;
  body: string;
  /** Also send outside the app */
  channels?: ('sms' | 'email')[];
}

export async function insertNotices(tx: Db, notices: Notice[], now: number): Promise<void> {
  if (notices.length === 0) return;
  await tx
    .insert(notifications)
    .values(
      notices.map((n) => ({ userId: n.userId, kind: n.kind, loanId: n.loanId, title: n.title, body: n.body, createdAt: new Date(now) })),
    );
}

export async function queueMessages(deps: Deps, notices: Notice[]): Promise<void> {
  for (const n of notices) {
    if (!n.channels?.length) continue;
    const job: MessageJob = {
      userId: n.userId,
      subject: n.title,
      text: `${n.body}\n\nOpen Lendify: ${deps.config.APP_ORIGIN}${n.loanId ? `/loans/${n.loanId}` : ''}`,
      channels: n.channels,
    };
    await deps.queue.send('message.send', { ...job });
  }
}
