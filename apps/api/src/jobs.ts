// Work done in the background by the worker process (src/worker.ts).

import { userPrivate } from '@lendify/db';
import { eq } from 'drizzle-orm';
import type { Deps } from './context.ts';
import type { MessageJob } from './ports.ts';

export type MessageOutcome = 'sent' | 'no_contact' | 'channel_not_wanted';

/**
 * Send a notification outside the app. A person has one contact (phone or
 * email); it is used only if the notice asked for that channel. Deleted
 * accounts have no contact left, so nothing is sent.
 */
export async function handleMessage(deps: Pick<Deps, 'db' | 'crypto' | 'messenger'>, job: MessageJob): Promise<MessageOutcome> {
  const [p] = await deps.db.select().from(userPrivate).where(eq(userPrivate.userId, job.userId)).limit(1);
  if (!p) return 'no_contact';
  if (!job.channels.includes(p.contactChannel)) return 'channel_not_wanted';
  const to = deps.crypto.decrypt(p.contactEnc);
  if (p.contactChannel === 'sms') {
    // SMS is short: title and body, the link only fits by email
    await deps.messenger.sendSms(to, `Lendify: ${job.subject}. ${job.text.split('\n\n')[0]}`.slice(0, 300));
  } else {
    await deps.messenger.sendEmail(to, job.subject, job.text);
  }
  return 'sent';
}
