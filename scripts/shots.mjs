// Capture renderer screenshots:  node scripts/shots.mjs name "query" [waitMs] [name2 "query2" ...]
// Needs `npx vite --port 5199` running. Output goes to .shots/ (git-ignored).
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch { ({ chromium } = await import('playwright')); }
const args = process.argv.slice(2);
const jobs = [];
for (let i = 0; i < args.length;) {
  const name = args[i++], query = args[i++] ?? '';
  let wait = 6000;
  if (args[i] && /^\d+$/.test(args[i])) wait = Number(args[i++]);
  jobs.push({ name, query, wait });
}
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const job of jobs) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text().slice(0, 1500)}`); });
  page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
  await page.goto(`http://127.0.0.1:5199/render-demo.html?${job.query}`);
  await page.waitForTimeout(job.wait);
  await page.screenshot({ path: `.shots/${job.name}.png` });
  const hud = await page.evaluate(() => document.getElementById('hud')?.textContent ?? '');
  const stats = await page.evaluate(() => { try { return JSON.stringify(window.__ltw.renderer.stats()); } catch (e) { return String(e); } });
  console.log(`${job.name}: ${hud} ${stats}`);
  if (process.env.EVAL) console.log('   eval:', await page.evaluate(process.env.EVAL));
  for (const e of [...new Set(errors)].slice(0, 12)) console.log('   ', e);
  await page.close();
}
await browser.close();
