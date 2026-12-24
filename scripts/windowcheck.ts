// Is the sea played in the game's window the sea its journal makes again?
//
//   npm run dev -- --port 5174 &            (the game, in a browser)
//   npx tsx scripts/windowcheck.ts 30 http://127.0.0.1:5174
//
// Opens the real window (no 3D), takes a save, then plays for so many days at the fastest speed while doing what a
// player does (launching ships, turning dials, opening panes) through the window's own gate — and takes a second
// save. Then, with no window at all, the first save is handed the lines the journal wrote in between
// (command.ts `replay`). The two seas must be the same to the letter: if they are not, something in the window
// changes the world without a command (or the window does not step as the tools do), and a game catching up on the
// hours it was shut — or a server — would drift away from what the player saw. Prints the first places they differ.
import { createRequire } from 'node:module';
import { journalSince, replay } from '../src/sim/command';
import { deserialize, serialize } from '../src/sim/save';
import type { JournalLine } from '../src/sim/types';

const days = +(process.argv[2] ?? 30);
const url = (process.argv[3] ?? 'http://127.0.0.1:5173').replace(/\/$/, '') + '/?nogl';
// (Playwright is the container's own, not a dependency of the game: taken loosely, so the game's type check need not know it)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { chromium } = createRequire(import.meta.url)('playwright') as { chromium: { launch(): Promise<any> } };

/** the places two plain values differ, as paths (the first few) */
function differ(a: unknown, b: unknown, path = '', out: string[] = []): string[] {
  if (out.length >= 12) return out;
  if (a === b) return out;
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) differ((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`, out);
  } else out.push(`${path}: ${JSON.stringify(a)?.slice(0, 60)} ≠ ${JSON.stringify(b)?.slice(0, 60)}`);
  return out;
}

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors: string[] = [];
  page.on('pageerror', (e: unknown) => errors.push(String(e)));
  page.on('console', (m: { type(): string; text(): string }) => { if (m.type() === 'error') errors.push(m.text()); });
  // (a sea of its own, not whatever this browser was last playing)
  await page.goto(url);
  await page.evaluate(() => { localStorage.clear(); indexedDB.databases?.().then((l) => l.forEach((d) => d.name && indexedDB.deleteDatabase(d.name))); });
  await page.goto(url);
  await page.waitForFunction(() => !!(window as never as { __ltw?: unknown }).__ltw);

  type Win = { __ltw: { world: { t: number; ships: { id: string; own?: unknown }[]; player: { journal: { n: number } } }; app: Record<string, never> & { issue(c: unknown): { ok: boolean; ship?: string }; select(s: unknown): void; setSpeed(i: number): void } } };
  const snap = (): Promise<string> => page.evaluate(() => {
    const g = (window as never as Win).__ltw;
    (g.app as never as { paused: boolean }).paused = true;
    return (g.app as never as { host: { saves: { exportText(): string } } }).host.saves.exportText();
  });
  const say = (cmd: unknown): Promise<{ ok: boolean; ship?: string }> => page.evaluate((c: unknown) => (window as never as Win).__ltw.app.issue(c), cmd);
  const run = async (d: number) => {
    const until = await page.evaluate((dd: number) => {
      const g = (window as never as Win).__ltw;
      (g.app as never as { introOpen: boolean }).introOpen = false;
      g.app.setSpeed(3);
      return g.world.t + dd * 24;
    }, d);
    // (the window slows itself when a ship waits for orders, and a card may pause it: keep it going)
    await page.waitForFunction((u: number) => {
      const g = (window as never as Win).__ltw;
      const a = g.app as never as { paused: boolean; introOpen: boolean; speedIdx: number };
      if (a.paused || a.introOpen || a.speedIdx !== 3) { a.introOpen = false; g.app.setSpeed(3); }
      return g.world.t >= u;
    }, until, { timeout: 600000, polling: 200 });
  };

  await page.evaluate(() => { (window as never as Win).__ltw.app.introOpen = false as never; });
  const first = await snap();
  const w0 = JSON.parse(first);
  const part = days / 6;
  // (everything below is done while the sea is running, as a player would: nothing waits for a tidy hour)
  const a = (await say({ do: 'launch', port: 'auremar', pay: 'favor' })).ship;
  await run(part);
  await page.evaluate((id: string) => (window as never as Win).__ltw.app.select({ kind: 'ship', id }), a);
  await say({ do: 'dial', ship: a, dial: 'honor', value: 0.9 });
  await say({ do: 'rule', ship: a, rule: 'shunDanger', on: true });
  await run(part);
  await say({ do: 'sponsor', port: 'auremar' });
  await say({ do: 'nameCaptain', ship: a, name: 'Wren' });
  await page.keyboard.press('Tab'); // (the almanac)
  await run(part);
  await page.keyboard.press('Escape');
  await page.evaluate(() => (window as never as Win).__ltw.app.select({ kind: 'port', id: 'corran' }));
  await say({ do: 'sail', ship: a, port: 'corran', load: true });
  await say({ do: 'deed', deed: 'bless', target: a });
  await run(part);
  await say({ do: 'strategy', ship: a, strategy: 'daring' });
  await say({ do: 'launch', port: 'corran', pay: 'gold' }); // (refused if the purse is too thin: then nothing is written)
  await run(part);
  await page.evaluate(() => (window as never as Win).__ltw.app.select(null));
  // (the fleet's panel with "what I have done" unfolded, redrawn as the sea runs)
  await page.evaluate(() => (window as never as Win).__ltw.app.select({ kind: 'faction', id: 'keeper' }));
  await page.waitForTimeout(400);
  const unfolded = await page.evaluate(() => { const b = document.querySelector('[data-own="journal"]') as HTMLElement | null; b?.click(); return !!b; });
  if (!unfolded) console.log('(the fleet\'s panel did not show "what I have done")');
  await say({ do: 'auto', ship: a, on: false });
  await run(part / 2);
  await say({ do: 'auto', ship: a, on: true });
  await run(part / 2);
  const second = await snap();
  // the same replay done inside the browser, by the browser's own arithmetic (the game's modules, as the dev server
  // serves them): tells a window that drifts from an engine that rounds another way
  const inPage = await page.evaluate(async ([one, two]: string[]) => {
    // (no helper functions in here: what the script runner wraps them in does not exist in the page)
    const paths = ['/src/sim/command.ts', '/src/sim/save.ts'];
    const { replay: rp } = await import(/* @vite-ignore */ paths[0]);
    const { deserialize: de, serialize: se } = await import(/* @vite-ignore */ paths[1]);
    const x = JSON.parse(one), y = JSON.parse(two);
    const ls = y.player.journal.lines.filter((l: { i: number }) => l.i >= x.player.journal.n);
    const b = de(one);
    rp(b, ls, y.t - x.t);
    return se(b) as string;
  }, [first, second]).catch((e: unknown) => `could not: ${e}`) as string;
  await browser.close();

  const w1 = JSON.parse(second);
  const since = journalSince(deserialize(second)!, w0.player.journal.n);
  if (!since) throw new Error('more was done than the journal keeps: the lines since the first save are not all there');
  const lines: JournalLine[] = since;
  const b = deserialize(first)!;
  const hours = w1.t - w0.t;
  const out = replay(b, lines, hours);
  const again = serialize(b);
  const same = again === serialize(deserialize(second)!);
  console.log(`window: day ${Math.floor(w0.t / 24)} → day ${Math.floor(w1.t / 24)} (${(hours / 24).toFixed(1)} days), ${lines.length} commands written (${lines.map((l) => l.cmd.do).join(' ')})`);
  console.log(`replayed without a window: ${out.filter((o) => o.ok).length}/${out.length} taken again`);
  console.log(same ? 'THE SAME SEA, to the letter.' : 'NOT the same sea. First differences (window ≠ replayed):');
  if (!same) for (const d of differ(JSON.parse(serialize(deserialize(second)!)), JSON.parse(again))) console.log('  ' + d);
  const sameIn = inPage === serialize(deserialize(second)!);
  console.log(inPage.startsWith('could not') ? `replay inside the browser ${inPage}` : sameIn ? 'Replayed inside the browser: THE SAME SEA, to the letter.' : 'Replayed inside the browser: NOT the same sea:');
  if (!sameIn && !inPage.startsWith('could not')) for (const d of differ(JSON.parse(serialize(deserialize(second)!)), JSON.parse(inPage))) console.log('  ' + d);
  if (!same && sameIn) console.log('(so the window is true to its journal; this machine\'s Node and the browser round some sums differently)');
  if (errors.length) console.log(`errors in the window: ${errors.slice(0, 5).join(' | ')}`);
  process.exit(same || sameIn ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(2); });
