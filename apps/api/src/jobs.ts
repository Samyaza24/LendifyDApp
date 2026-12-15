// Background job handlers run by the worker (src/worker.ts).

import { clients, staff } from '@lendify/db';
import { eq } from 'drizzle-orm';
import type { Deps } from './context.ts';
import type { MessageJob } from './ports.ts';

export type MessageOutcome = 'sent' | 'no_contact' | 'channel_not_wanted';

/** Sends to the recipient's stored contact, only on a channel the job allows. */
export async function handleMessage(deps: Pick<Deps, 'db' | 'crypto' | 'messenger'>, job: MessageJob): Promise<MessageOutcome> {
  const contact =
    job.to.type === 'staff'
      ? (
          await deps.db.select({ channel: staff.contactChannel, enc: staff.contactEnc }).from(staff).where(eq(staff.id, job.to.id)).limit(1)
        )[0]
      : (
          await deps.db
            .select({ channel: clients.contactChannel, enc: clients.contactEnc })
            .from(clients)
            .where(eq(clients.id, job.to.id))
            .limit(1)
        )[0];
  if (!contact?.channel || !contact.enc) return 'no_contact';
  if (!job.channels.includes(contact.channel)) return 'channel_not_wanted';
  const to = deps.crypto.decrypt(contact.enc);
  if (contact.channel === 'sms') {
    await deps.messenger.sendSms(to, `${job.subject}. ${job.text.split('\n\n')[0]}`.slice(0, 300));
  } else {
    await deps.messenger.sendEmail(to, job.subject, job.text);
  }
  return 'sent';
}
