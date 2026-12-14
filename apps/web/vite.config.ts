import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  // `dfx deploy` writes canister ids to the repo root .env (CANISTER_ID_*, DFX_NETWORK)
  envDir: '../..',
  envPrefix: ['CANISTER_ID_', 'DFX_'],
  plugins: [react(), tailwindcss()],
  server: {
    port: 3000,
    strictPort: true,
    // The replica does not answer CORS preflights, so the dev server relays its API
    proxy: { '/api': { target: 'http://127.0.0.1:4943', changeOrigin: true } },
  },
  build: {
    sourcemap: false,
    // The ICP SDK (agent, candid, auth) is most of the bundle and is needed on first load
    chunkSizeWarningLimit: 700,
  },
});
