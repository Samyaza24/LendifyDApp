import { cpSync, rmSync } from 'node:fs';
import { defineConfig } from 'tsup';

// One bundle per entry; workspace packages (TypeScript source) are bundled in,
// npm dependencies stay external and are installed in the image.
export default defineConfig({
  entry: ['src/server.ts', 'src/worker.ts', 'src/cli/create-admin.ts'],
  format: 'esm',
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  noExternal: [/^@lendify\//],
  // The bundled db code looks for ../migrations relative to dist/
  async onSuccess() {
    rmSync('migrations', { recursive: true, force: true });
    cpSync('../../packages/db/migrations', 'migrations', { recursive: true });
  },
});
