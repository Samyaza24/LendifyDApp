// Make an existing account an administrator, found by the phone or email it signs in with:
//   npm run create-admin --workspace @lendify/api -- +639171234567
import { connect, createFieldCrypto, userPrivate, users, writeAudit } from '@lendify/db';
import { eq } from 'drizzle-orm';
import { loadConfig } from '../config.ts';

const contact = process.argv[2];
if (!contact) {
  console.error('Usage: create-admin <phone or email the person signs in with>');
  process.exit(1);
}
const config = loadConfig();
const { db, close } = connect(config.DATABASE_URL, { max: 1 });
const crypto = createFieldCrypto(config.ENCRYPTION_KEY, config.LOOKUP_KEY);
const [row] = await db
  .select({ userId: userPrivate.userId })
  .from(userPrivate)
  .where(eq(userPrivate.contactLookup, crypto.lookup(contact)))
  .limit(1);
if (!row) {
  console.error('No account signs in with that contact. Ask the person to sign up first.');
  await close();
  process.exit(1);
}
await db.transaction(async (tx) => {
  await tx.update(users).set({ role: 'admin' }).where(eq(users.id, row.userId));
  await writeAudit(
    tx,
    [{ actorId: null, action: 'user.role_changed', entityType: 'user', entityId: row.userId, data: { role: 'admin', via: 'cli' } }],
    new Date(),
  );
});
console.log(`User ${row.userId} is now an administrator.`);
await close();
