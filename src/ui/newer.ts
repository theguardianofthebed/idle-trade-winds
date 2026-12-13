// Two small things about "which game is this" (Issue 23):
//  - the line that says the version, in the menu and on the first screen;
//  - the screen shown instead of the game when the slot must not be played: it holds a world written by a newer
//    game, or the saves could not be read just now.
import type { SlotMeta } from '../saves';
import type { Build } from '../version';
import { esc, t } from './i18n';

/** "v0.6.0" · "테스트 빌드 2026-12-13 13:10 (0.6.0 · 49f131f)" · "v0.6.0 · 소스에서 실행" */
export function versionLine(b: Build): string {
  if (b.channel === 'test') return t('ver.test', { day: (b.day || '?') + (b.time ? ' ' + b.time : ''), v: b.version, sha: b.sha || '?' });
  if (b.channel === 'release') return t('ver.release', { v: b.version });
  return t('ver.dev', { v: b.version });
}

/**
 * Shown instead of the game when the slot being opened is held (saves.ts, Booted.held):
 *  'newer'  — it was written by a newer game. This game cannot read it, and must not begin a new world over it
 *             (older games did).
 *  'unread' — the saves could not be read just now. Nothing is gone, and nothing must be written over them.
 * It says so, and offers the ways on: another slot, a new world in an empty one, or leaving — only leaving when
 * no slot can be trusted (`stuck`). The held world itself is never offered for deletion here.
 */
export function heldScreenHtml(why: 'newer' | 'unread', slots: (SlotMeta | null)[], active: number, b: Build, stuck = false): string {
  const others = stuck
    ? ''
    : slots
        .map((m, i) => ({ m, i }))
        .filter((x) => x.i !== active)
        .map(({ m, i }) =>
          m
            ? `<button class="btn" data-held-load="${i}">${esc(t('held.load', { n: i + 1, name: m.name || t('save.name', { n: i + 1 }), day: m.day + 1 }))}</button>`
            : `<button class="btn" data-held-fresh="${i}">${esc(t('held.fresh', { n: i + 1 }))}</button>`,
        )
        .join('');
  return `<div class="ltw-ui"><div class="overlay intro open held"><div class="intro-card">
    <h1>${esc(t(why + '.title'))}</h1>
    <p>${esc(t(why + (stuck ? '.body.all' : '.body'), { n: active + 1 }))}</p>
    <p>${esc(t(why + '.what'))}</p>
    <p class="held-ver">${esc(t('held.this', { ver: versionLine(b) }))}</p>
    <div class="intro-btns">${others}<button class="btn primary" data-held-quit>${esc(t('held.quit'))}</button></div>
    <p class="held-note held-stay" hidden>${esc(t('held.stay'))}</p>
    <p class="held-note held-done" hidden>${esc(t('held.closed'))}</p>
  </div></div></div>`;
}
