import { defineConfig } from 'vite';

// base './' so the built game also loads from file:// inside Electron
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  server: { host: '127.0.0.1', port: 5173 },
});
