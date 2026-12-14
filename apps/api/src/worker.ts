// The worker process: sends queued email/SMS and runs the daily sweep.
// Same code and image as the API, started with `node dist/worker.js`.
// Run as many copies as needed; pg-boss hands each job to exactly one.

import { connect, createFieldCrypto } from '@lendify/db';
import { loadConfig } from './config.ts';
import type { Deps } from './context.ts';
import { handleMessage } from './jobs.ts';
import { consoleMessenger, diskStorage, liveMessenger, s3Storage, type MessageJob } from './ports.ts';
import { bossQueue, startBoss } from './queue.ts';
import { runSweep } from './services/sweep.ts';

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
};

await boss.createQueue('sweep', { retryLimit: 3 });
// 00:05 Manila time daily; pg-boss runs a schedule once even with several workers
await boss.schedule('sweep', '5 0 * * *', null, { tz: 'Asia/Manila' });

await boss.work<MessageJob>('message.send', { batchSize: 10 }, async (jobs) => {
  // A thrown error fails the batch and pg-boss retries it with backoff
  for (const job of jobs) await handleMessage(deps, job.data);
});

await boss.work('sweep', async () => {
  const result = await runSweep(deps);
  console.log(`sweep done: ${result.expired} expired, ${result.overdue} moved to overdue`);
});

console.log('worker started');

const shutdown = async () => {
  await boss.stop({ graceful: true });
  await close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
