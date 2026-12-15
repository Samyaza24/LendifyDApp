// Worker process: queued messages and the scheduled jobs (Manila time).
// Same image as the API, started with `node dist/worker.js`; pg-boss hands each job to one worker.

import { connect, createFieldCrypto } from '@lendify/db';
import { loadConfig } from './config.ts';
import type { Deps } from './context.ts';
import { handleMessage } from './jobs.ts';
import { chainFor, consoleMessenger, diskStorage, liveMessenger, s3Storage, type MessageJob } from './ports.ts';
import { bossQueue, startBoss } from './queue.ts';
import { runAnchor } from './services/anchor.ts';
import { runReminders, runSweep } from './services/sweep.ts';

const config = loadConfig();
const { db, close } = connect(config.DATABASE_URL, { max: 5 });
const boss = await startBoss(config.DATABASE_URL);

const deps: Deps = {
  config,
  db,
  crypto: createFieldCrypto(config.ENCRYPTION_KEY, config.LOOKUP_KEY),
  clock: Date.now,
  messenger: config.MESSENGER === 'live' ? liveMessenger(config) : consoleMessenger(console),
  queue: bossQueue(boss),
  storage: config.STORAGE_DRIVER === 's3' ? s3Storage(config) : diskStorage(config.STORAGE_DIR),
  chain: await chainFor(config),
};

for (const [name, cron] of [
  ['sweep', '5 0 * * *'],
  ['anchor', '30 0 * * *'],
  ['reminders', '0 8 * * *'],
] as const) {
  await boss.createQueue(name, { retryLimit: 3 });
  await boss.schedule(name, cron, null, { tz: 'Asia/Manila' });
}

await boss.work<MessageJob>('message.send', { batchSize: 10 }, async (jobs) => {
  for (const job of jobs) await handleMessage(deps, job.data);
});

await boss.work('sweep', async () => {
  const r = await runSweep(deps);
  console.log(`sweep: ${r.loans} loans refreshed, promises ${r.promisesKept} kept / ${r.promisesBroken} broken`);
});

await boss.work('anchor', async () => {
  const id = await runAnchor(deps);
  console.log(id === null ? 'anchor: nothing to anchor' : `anchor: #${id} published`);
});

await boss.work('reminders', async () => {
  console.log(`reminders: ${await runReminders(deps)} queued`);
});

console.log('worker started');

const shutdown = async () => {
  await boss.stop({ graceful: true });
  await close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
