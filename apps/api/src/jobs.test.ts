import { afterEach, beforeEach, expect, it } from 'vitest';
import { handleMessage } from './jobs.ts';
import { createHarness, signUp, type Harness } from './testing.ts';

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
});
afterEach(() => h.close());

function recordingMessenger() {
  const sent: { channel: 'sms' | 'email'; to: string; text: string }[] = [];
  return {
    sent,
    messenger: {
      async sendSms(to: string, text: string) {
        sent.push({ channel: 'sms', to, text });
      },
      async sendEmail(to: string, subject: string, text: string) {
        sent.push({ channel: 'email', to, text: `${subject}\n${text}` });
      },
    },
  };
}

it('sends to the person’s own channel only when the notice asked for it', async () => {
  const alice = await signUp(h, 'Alice', '+639171111111');
  const { sent, messenger } = recordingMessenger();
  const deps = { ...h.deps, messenger };

  const job = {
    userId: alice.id,
    subject: 'Payment overdue',
    text: 'Your loan is past due.\n\nOpen Lendify: http://x',
    channels: ['sms', 'email'] as ('sms' | 'email')[],
  };
  expect(await handleMessage(deps, job)).toBe('sent');
  expect(sent).toEqual([{ channel: 'sms', to: '+639171111111', text: 'Lendify: Payment overdue. Your loan is past due.' }]);

  expect(await handleMessage(deps, { ...job, channels: ['email'] })).toBe('channel_not_wanted');
  expect(sent).toHaveLength(1);
});

it('sends nothing to a deleted account', async () => {
  const alice = await signUp(h, 'Alice', '+639171111111');
  await alice.del('/me');
  const { sent, messenger } = recordingMessenger();
  expect(await handleMessage({ ...h.deps, messenger }, { userId: alice.id, subject: 's', text: 't', channels: ['sms'] })).toBe(
    'no_contact',
  );
  expect(sent).toHaveLength(0);
});
