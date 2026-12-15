import { connect, createFieldCrypto, migrateDatabase } from '@lendify/db';
import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { chainFor, consoleMessenger, diskStorage, liveMessenger, s3Storage } from './ports.ts';
import { bossQueue, startBoss } from './queue.ts';

const config = loadConfig();
// Migrations run before serving, so a deploy never serves an old schema
await migrateDatabase(config.DATABASE_URL);
const { db, close } = connect(config.DATABASE_URL);
const boss = await startBoss(config.DATABASE_URL);

const app = await buildApp(
  {
    config,
    db,
    crypto: createFieldCrypto(config.ENCRYPTION_KEY, config.LOOKUP_KEY),
    clock: Date.now,
    messenger: config.MESSENGER === 'live' ? liveMessenger(config) : consoleMessenger(console),
    queue: bossQueue(boss),
    storage: config.STORAGE_DRIVER === 's3' ? s3Storage(config) : diskStorage(config.STORAGE_DIR),
    chain: await chainFor(config),
  },
  { logger: config.NODE_ENV === 'development' ? { transport: { target: 'pino-pretty' } } : true },
);

const shutdown = async () => {
  await app.close();
  await boss.stop();
  await close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

await app.listen({ port: config.PORT, host: config.HOST });
