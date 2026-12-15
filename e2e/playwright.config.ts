// End-to-end: the web app (Vite) against the API in lite mode (in-process Postgres, file messenger,
// fake chain). Run with `npm run e2e`.

import { randomBytes } from 'node:crypto';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

export const MESSAGE_LOG = path.resolve(import.meta.dirname, '../.data/e2e-messages.jsonl');
export const ADMIN_PHONE = '+639170000001';
rmSync(MESSAGE_LOG, { force: true });

const key = () => randomBytes(32).toString('base64');

export default defineConfig({
  testDir: '.',
  timeout: 120_000,
  expect: { timeout: 10_000 },
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:3000', trace: 'retain-on-failure' },
  webServer: [
    {
      command: 'npm run dev:lite --workspace @lendify/api',
      cwd: path.resolve(import.meta.dirname, '..'),
      url: 'http://localhost:4000/api/health',
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        NODE_ENV: 'test',
        PORT: '4000',
        DATABASE_URL: 'pglite://memory',
        APP_ORIGIN: 'http://localhost:3000',
        ENCRYPTION_KEY: key(),
        LOOKUP_KEY: key(),
        OTP_PEPPER: key(),
        MESSENGER: 'file',
        MESSAGE_LOG,
        CHAIN_DRIVER: 'fake',
        STORAGE_DIR: path.resolve(import.meta.dirname, '../.data/e2e-uploads'),
        LITE_ADMIN: `Ana Admin|${ADMIN_PHONE}`,
      },
    },
    {
      command: 'npm run dev --workspace @lendify/web',
      cwd: path.resolve(import.meta.dirname, '..'),
      url: 'http://localhost:3000',
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
