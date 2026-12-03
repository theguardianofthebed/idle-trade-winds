import { defineConfig } from 'vitest/config';

// base './' so the built game also loads from file:// inside Electron
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  server: { host: '127.0.0.1', port: 5173 },
  // several tests run the world for months or years; the Windows build server is slower than a desk machine
  test: { testTimeout: 60000 },
});
