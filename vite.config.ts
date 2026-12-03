import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev: Vite on :5173 proxies /api to the Hono server on :8787.
// Production: `vite build` emits the static client to dist/; the API is served
// by src/server/node.ts locally and by the api/ functions on Vercel.
export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: { '/api': { target: 'http://127.0.0.1:8787', changeOrigin: true } },
  },
  preview: { host: '0.0.0.0', port: 4173 },
  build: { outDir: 'dist', emptyOutDir: true },
});
