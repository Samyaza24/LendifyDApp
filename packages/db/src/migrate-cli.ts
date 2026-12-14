// Apply pending migrations: DATABASE_URL=postgres://... npm run db:migrate
import { migrateDatabase } from './client.ts';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}
await migrateDatabase(url);
console.log('Migrations applied');
