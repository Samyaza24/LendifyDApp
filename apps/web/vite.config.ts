import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 3000,
    strictPort: true,
    // Reachable from phones on the same Wi-Fi (http://<this computer's IP>:3000)
    host: true,
    // Same origin for the browser, so the session cookie and CSRF check just work
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: false,
        // A phone's same-origin request carries http://<LAN IP>:3000; present it as the app's origin.
        // Cross-site requests keep their own origin and are still refused by the API.
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq, req) => {
            const origin = req.headers.origin;
            if (origin && URL.canParse(origin) && new URL(origin).host === req.headers.host) {
              proxyReq.setHeader('origin', 'http://localhost:3000');
            }
          });
        },
      },
    },
  },
  build: {
    sourcemap: true,
  },
});
