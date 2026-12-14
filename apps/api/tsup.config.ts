import { defineConfig } from 'tsup';

// One bundle per entry; workspace packages (TypeScript source) are bundled in,
// npm dependencies stay external and are installed in the image.
export default defineConfig({
  entry: ['src/server.ts', 'src/cli/create-admin.ts'],
  format: 'esm',
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  noExternal: [/^@lendify\//],
});
