import { cpSync, readFileSync, rmSync } from 'node:fs';
import { defineConfig } from 'tsup';

// npm dependencies of the bundled workspace packages (e.g. pg) must stay external too:
// bundled CommonJS fails in ESM output with "Dynamic require of ... is not supported".
const workspaceDeps = ['../../packages/db/package.json', '../../packages/domain/package.json'].flatMap((file) =>
  Object.keys((JSON.parse(readFileSync(file, 'utf8')) as { dependencies?: Record<string, string> }).dependencies ?? {}).filter(
    (name) => !name.startsWith('@lendify/'),
  ),
);

// One bundle per entry; workspace packages (TypeScript source) are bundled in,
// npm dependencies stay external and are installed in the image.
export default defineConfig({
  external: workspaceDeps,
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
