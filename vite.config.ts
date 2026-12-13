import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// which game this is, shown in the menu and on the first screen (src/version.ts). The workflows that build the
// Windows files say what they are making: LTW_CHANNEL = test | release, LTW_BUILD = 2026-12-13-1310_49f131f.
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

// base './' so the built game also loads from file:// inside Electron
export default defineConfig({
  base: './',
  define: {
    __LTW_VERSION__: JSON.stringify(pkg.version),
    __LTW_CHANNEL__: JSON.stringify(process.env.LTW_CHANNEL ?? ''),
    __LTW_BUILD__: JSON.stringify(process.env.LTW_BUILD ?? ''),
  },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  server: { host: '127.0.0.1', port: 5173 },
  // several tests run the world for months or years; the Windows build server is slower than a desk machine
  test: { testTimeout: 60000 },
});
