// Create the first administrator (no branch, full access):
//   npm run create-admin -- "Maria Santos" +639171234567
import { connect, createFieldCrypto } from '@lendify/db';
import { contactSchema } from '@lendify/domain';
import { loadConfig } from '../config.ts';
import type { Deps } from '../context.ts';
import { consoleMessenger, memoryStorage, type Queue } from '../ports.ts';
import { createStaff } from '../services/staff.ts';

const [name, destination] = process.argv.slice(2);
const contact = contactSchema.safeParse({ channel: destination?.includes('@') ? 'email' : 'sms', destination });
if (!name || !contact.success) {
  console.error('Usage: create-admin "<full name>" <+639XXXXXXXXX or email>');
  process.exit(1);
}
const config = loadConfig();
const { db, close } = connect(config.DATABASE_URL, { max: 1 });
const noQueue: Queue = { send: async () => undefined };
const deps: Deps = {
  config,
  db,
  crypto: createFieldCrypto(config.ENCRYPTION_KEY, config.LOOKUP_KEY),
  clock: Date.now,
  messenger: consoleMessenger(console),
  queue: noQueue,
  storage: memoryStorage(),
  chain: null,
};
try {
  const admin = await createStaff(deps, null, {
    name,
    role: 'admin',
    branchId: null,
    approvalLimit: null,
    contact: contact.data,
    active: true,
  });
  console.log(`Administrator ${admin.name} created (${admin.id}). Sign in with ${contact.data.destination}.`);
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
} finally {
  await close();
}
