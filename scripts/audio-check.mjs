// Measures the music and sound effects without anyone listening:  npm run audio-check [-- quick]
// Renders every season/weather variation and a worst-case pile-up of effects offline in
// headless Chromium and prints peak level, loudness, clipped samples and clicks.
// Fails (exit 1) if anything clips. Needs Playwright (installed globally on the dev container).
import { createRequire } from 'node:module';
import { createServer } from 'vite';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = await import('playwright')); }

const server = await createServer({ server: { port: 5188, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch();
let failed = false;
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('[pageerror]', e.message));
  await page.goto(`http://127.0.0.1:5188/audio-check.html${process.argv.includes('quick') ? '?quick' : ''}`);
  await page.waitForFunction(() => window.__audioReport || window.__audioError, null, { timeout: 600000 });
  const err = await page.evaluate(() => window.__audioError);
  if (err) throw new Error(err);
  const report = await page.evaluate(() => window.__audioReport);
  console.log('variation'.padEnd(40), 'peak  ', 'avg dB', 'quiet/loud 1s dB', 'clipped', 'max jump');
  for (const r of report) {
    const bad = r.clipped > 0 || r.peak >= 0.99;
    if (bad && !r.name.includes('before limiter')) failed = true;
    console.log(r.name.padEnd(40), r.peak.toFixed(3).padEnd(6), String(r.rmsDb).padEnd(6), `${r.quietDb} / ${r.loudDb}`.padEnd(16), String(r.clipped).padEnd(7), r.maxJump.toFixed(3), bad ? '  <-- too hot' : '');
  }
} finally {
  await browser.close();
  await server.close();
}
if (failed) {
  console.error('\nSomething clips. Lower the levels in src/ui/audio/.');
  process.exit(1);
}
console.log('\nNo clipping.');
