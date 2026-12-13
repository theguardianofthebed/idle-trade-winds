// Two small things about "which game is this" (Issue 23):
//  - the line that says the version, in the menu and on the first screen;
//  - the screen shown instead of the game when the slot holds a world written by a newer game.
import type { SlotMeta } from '../saves';
import type { Build } from '../version';
import { esc, t } from './i18n';

/** "v0.6.0" · "테스트 빌드 2026-12-13 (0.6.0 · 49f131f)" · "v0.6.0 · 개발판" */
export function versionLine(b: Build): string {
  if (b.channel === 'test') return t('ver.test', { day: b.day || '?', v: b.version, sha: b.sha || '?' });
  if (b.channel === 'release') return t('ver.release', { v: b.version });
  return t('ver.dev', { v: b.version });
}

/**
 * The slot being opened was written by a newer game. This game cannot read it, and must not begin a new world over
 * it (older games did). It says so, and offers the ways on: another slot, a new world in an empty one, or leaving.
 * The newer world itself is not offered for deletion here.
 */
export function newerScreenHtml(slots: (SlotMeta | null)[], active: number, b: Build): string {
  const others = slots
    .map((m, i) => ({ m, i }))
    .filter((x) => x.i !== active)
    .map(({ m, i }) =>
      m
        ? `<button class="btn" data-newer-load="${i}">${esc(t('newer.load', { n: i + 1, name: m.name || t('save.name', { n: i + 1 }), day: m.day + 1 }))}</button>`
        : `<button class="btn" data-newer-fresh="${i}">${esc(t('newer.fresh', { n: i + 1 }))}</button>`,
    )
    .join('');
  return `<div class="ltw-ui"><div class="overlay intro open newer"><div class="intro-card">
    <h1>${esc(t('newer.title'))}</h1>
    <p>${esc(t('newer.body', { n: active + 1 }))}</p>
    <p>${esc(t('newer.what'))}</p>
    <p class="newer-ver">${esc(t('newer.this', { ver: versionLine(b) }))}</p>
    <div class="intro-btns">${others}<button class="btn primary" data-newer-quit>${esc(t('newer.quit'))}</button></div>
    <p class="newer-done" hidden>${esc(t('newer.closed'))}</p>
  </div></div></div>`;
}
