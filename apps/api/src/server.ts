import { connect, createFieldCrypto, isPglite, migrateDatabase, openPglite, staff } from '@lendify/db';
import { contactSchema } from '@lendify/domain';
import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import type { Deps } from './context.ts';
import { handleMessage } from './jobs.ts';
import { chainFor, diskStorage, messengerFor, s3Storage, type MessageJob, type Queue } from './ports.ts';
import { bossQueue, startBoss } from './queue.ts';
import { createStaff } from './services/staff.ts';

const config = loadConfig();
// Lite mode (DATABASE_URL=pglite:...): in-process Postgres for local use without Docker.
// No worker: messages are delivered inline and nightly jobs run from Admin › Audit.
const lite = isPglite(config.DATABASE_URL);

let conn;
let queue: Queue;
let stopQueue = async () => undefined as void;
if (lite) {
  if (config.NODE_ENV === 'production') throw new Error('pglite is for local development only');
  conn = await openPglite(config.DATABASE_URL);
  queue = { send: async (_name, data) => void (await handleMessage(deps, data as unknown as MessageJob)) };
} else {
  // Migrations run before serving, so a deploy never serves an old schema
  await migrateDatabase(config.DATABASE_URL);
  conn = connect(config.DATABASE_URL);
  const boss = await startBoss(config.DATABASE_URL);
  queue = bossQueue(boss);
  stopQueue = () => boss.stop();
}

const deps: Deps = {
  config,
  db: conn.db,
  crypto: createFieldCrypto(config.ENCRYPTION_KEY, config.LOOKUP_KEY),
  clock: Date.now,
  messenger: messengerFor(config, console),
  queue,
  storage: config.STORAGE_DRIVER === 's3' ? s3Storage(config) : diskStorage(config.STORAGE_DIR),
  chain: await chainFor(config),
};

// LITE_ADMIN="Full Name|+639171234567" creates the first administrator in an empty lite database
if (lite && process.env.LITE_ADMIN && (await deps.db.select({ id: staff.id }).from(staff).limit(1)).length === 0) {
  const [name = '', destination = ''] = process.env.LITE_ADMIN.split('|');
  const contact = contactSchema.parse({ channel: destination.includes('@') ? 'email' : 'sms', destination });
  await createStaff(deps, null, { name, role: 'admin', branchId: null, approvalLimit: null, contact, active: true });
  console.log(`lite: administrator ${name} created; sign in with ${destination}`);
}

const app = await buildApp(deps, { logger: config.NODE_ENV === 'development' ? { transport: { target: 'pino-pretty' } } : true });

const shutdown = async () => {
  await app.close();
  await stopQueue();
  await conn.close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

await app.listen({ port: config.PORT, host: config.HOST });
