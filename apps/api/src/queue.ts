// pg-boss: a job queue stored in the same Postgres, so no extra infrastructure.

import { PgBoss } from 'pg-boss';
import type { JobName, Queue } from './ports.ts';

export const QUEUES: JobName[] = ['message.send'];

export async function startBoss(databaseUrl: string): Promise<PgBoss> {
  const boss = new PgBoss(databaseUrl);
  await boss.start();
  for (const name of QUEUES) await boss.createQueue(name, { retryLimit: 5, retryBackoff: true });
  return boss;
}

export function bossQueue(boss: PgBoss): Queue {
  return {
    async send(name, data, options) {
      await boss.send(name, data, options?.startAfter ? { startAfter: options.startAfter } : undefined);
    },
  };
}
