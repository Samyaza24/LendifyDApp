import { defineConfig } from 'vitest/config';

// Each test gets a fresh in-process Postgres with migrations applied
export default defineConfig({
  test: { testTimeout: 30_000, hookTimeout: 30_000 },
});
