// Create .env from .env.example with fresh random keys. Never overwrites an existing .env.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

if (existsSync('.env')) {
  console.log('.env already exists; leaving it alone.');
  process.exit(0);
}
const key = () => randomBytes(32).toString('base64');
const env = readFileSync('.env.example', 'utf8')
  .replace(/^ENCRYPTION_KEY=$/m, `ENCRYPTION_KEY=${key()}`)
  .replace(/^LOOKUP_KEY=$/m, `LOOKUP_KEY=${key()}`)
  .replace(/^OTP_PEPPER=$/m, `OTP_PEPPER=${key()}`);
writeFileSync('.env', env);
console.log('Wrote .env with new local keys.');
