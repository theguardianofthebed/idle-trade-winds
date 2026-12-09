// Language, name lookup, and turning chronicle events into sentences.
import { FACTION, GOOD, OWN_FACTION, PORT, WATER } from '../sim/data';
import { fleetName } from '../sim/flag';
import type { ChronicleEvent, GoodId, LText, World } from '../sim/types';
import { goodIcon } from './icons';
import { en } from './lang/en';
import { ko } from './lang/ko';

export type Lang = 'en' | 'ko';
const DICT: Record<Lang, Record<string, string>> = { en, ko };
let lang: Lang = 'ko';
let world: World | null = null;

export const getLang = () => lang;
export function setLang(l: Lang) {
  lang = l;
  if (typeof document !== 'undefined') document.documentElement.lang = l; // (tests run without a page)
}
export function bindWorld(w: World) {
  world = w;
}
export const L = (x: LText | undefined | null) => (x ? x[lang] : '');

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export { esc };

// --- Korean particles -------------------------------------------------------
function hasBatchim(ch: string, forRo: boolean): boolean {
  const c = ch.charCodeAt(0);
  if (c >= 0xac00 && c <= 0xd7a3) {
    const j = (c - 0xac00) % 28;
    if (forRo && j === 8) return false; // ㄹ받침 + 로
    return j !== 0;
  }
  if (ch >= '0' && ch <= '9') {
    if (forRo) return '036'.includes(ch);
    return '013678'.includes(ch);
  }
  if (/[a-z]/i.test(ch)) return forRo ? /[mnbkpt]/i.test(ch) : /[lmnrbkpt]/i.test(ch);
  return false;
}
/** resolve [이/가]-style markers against the visible character before them */
export function josa(s: string): string {
  if (s.indexOf('[') < 0) return s;
  return s.replace(/\[([^\]/]*)\/([^\]]*)\]/g, (m, a: string, b: string, off: number) => {
    let i = off - 1;
    // skip closing tags and quotes to find the last visible character
    for (;;) {
      if (i >= 0 && s[i] === '>') {
        const open = s.lastIndexOf('<', i);
        if (open < 0) break;
        i = open - 1;
      } else if (i >= 0 && /[’'”")\s]/.test(s[i])) i--;
      else break;
    }
    if (i < 0) return b;
    return hasBatchim(s[i], a === '으로') ? a : b;
  });
}

export function t(key: string, params?: Record<string, string | number>): string {
  let s = DICT[lang][key] ?? DICT.en[key] ?? key;
  if (params) s = s.replace(/\{(\w+)\}/g, (m, k: string) => (params[k] != null ? String(params[k]) : m));
  return lang === 'ko' ? josa(s) : s;
}
export const has = (key: string) => key in DICT.en;

// --- names -------------------------------------------------------------------
export function shipName(id: string): string {
  const s = world?.ships.find((x) => x.id === id);
  if (s) return L(s.name);
  const g = world?.graveyard.find((x) => x.id === id);
  return g ? L(g.name) : '—';
}
export function captainName(id: string): string {
  const s = world?.ships.find((x) => x.id === id);
  if (s) return L(s.captain.name);
  const g = world?.graveyard.find((x) => x.id === id);
  return g ? L(g.captain) : '—';
}
export const portName = (id: string) => (PORT[id] ? L(PORT[id].name) : id);
export const waterName = (id: string) => (WATER[id] ? L(WATER[id].name) : id);
/** a house's name; the player's own fleet goes by the name they gave it, if they gave it one (sim/flag.ts) */
export const factionName = (id: string) => (id === OWN_FACTION && world && fleetName(world)) || (FACTION[id] ? L(FACTION[id].name) : id);
export const goodName = (id: string) => (GOOD[id as GoodId] ? L(GOOD[id as GoodId].name) : id);

export type EntKind = 'ship' | 'port' | 'water' | 'faction';
/** a clickable name */
export function ent(kind: EntKind, id: string, label?: string): string {
  if (!id) return '';
  const name = label ?? (kind === 'ship' ? shipName(id) : kind === 'port' ? portName(id) : kind === 'water' ? waterName(id) : factionName(id));
  let cls = `ent ent-${kind}`;
  let style = '';
  if (kind === 'ship') {
    const s = world?.ships.find((x) => x.id === id);
    const f = s?.factionId ?? world?.graveyard.find((x) => x.id === id)?.factionId;
    if (f && FACTION[f]) style = ` style="--ent:${FACTION[f].color}"`;
    if (!s) cls += ' ent-gone';
  } else if (kind === 'faction' && FACTION[id]) style = ` style="--ent:${FACTION[id].color}"`;
  return `<a class="${cls}" data-sel="${kind}:${id}"${style}>${esc(name)}</a>`;
}
export function goodChip(id: string, withName = true): string {
  if (!GOOD[id as GoodId]) return '';
  return `<span class="good">${goodIcon(id as GoodId)}${withName ? `<span>${esc(goodName(id))}</span>` : ''}</span>`;
}


/** capitalise the first visible letter (names inside a sentence may start with "the") */
function cap(s: string): string {
  const m = /^((?:<[^>]+>)*)([a-z])/.exec(s);
  return m ? m[1] + m[2].toUpperCase() + s.slice(m[0].length) : s;
}

const ENT_PARAMS: Record<string, EntKind> = { port: 'port', from: 'port', target: 'port', dest: 'port', rival: 'port', mother: 'port', site: 'port', water: 'water', ship: 'ship', faction: 'faction' };

/** format a keyed sentence whose params may name entities; returns HTML */
export function tx(key: string, params: Record<string, string | number> = {}): string {
  let s = DICT[lang][key] ?? DICT.en[key] ?? key;
  s = s.replace(/\{(\w+)\}/g, (m, k: string) => {
    const v = params[k];
    if (v == null || v === '') return k === 'good' ? '—' : '';
    if (k === 'good') return goodChip(String(v));
    if (ENT_PARAMS[k] && typeof v === 'string') return ent(ENT_PARAMS[k], v);
    if (typeof v === 'number') return fmt(v);
    return esc(String(v));
  });
  return lang === 'ko' ? josa(s) : cap(s);
}

export function fmt(n: number): string {
  if (!isFinite(n)) return '—';
  const r = Math.abs(n) >= 100 ? Math.round(n) : Math.round(n * 10) / 10;
  return r.toLocaleString(lang === 'ko' ? 'ko-KR' : 'en-US');
}

/** one chronicle event as an HTML sentence */
export function eventHtml(ev: ChronicleEvent): string {
  const p: Record<string, string | number> = { ...ev.data };
  if (ev.portId) p.port = ev.portId;
  if (ev.waterId) p.water = ev.waterId;
  // a small loss reads better as its own sentence than as "a profit of -25"
  // …and a standing that has faded to nothing has no step left to name
  const key = ev.type === 'ev.trade' && typeof p.profit === 'number' && p.profit < 0 ? 'ev.tradeFlat'
    : ev.type === 'ev.own.patronFade' && !p.step ? 'ev.own.patronFade.gone' : ev.type;
  let s = DICT[lang][key] ?? DICT.en[key] ?? key;
  if (typeof p.profit === 'number' && p.profit < 0) p.profit = Math.abs(p.profit);
  if (lang === 'ko') {
    if (p.stormKo) p.storm = p.stormKo;
    if (p.oldKo) p.old = p.oldKo;
    if (p.captainKo) p.captain = p.captainKo;
  }
  s = s.replace(/\{(\w+)\}/g, (m, k: string) => {
    const sm = /^s(\d)$/.exec(k);
    if (sm) return ev.ships?.[+sm[1]] ? ent('ship', ev.ships[+sm[1]]) : '';
    const fm = /^f(\d)$/.exec(k);
    if (fm) return ev.factions?.[+fm[1]] ? ent('faction', ev.factions[+fm[1]]) : '';
    const v = p[k];
    if (v == null || v === '') return k === 'good' ? (lang === 'ko' ? '화물' : 'cargo') : '';
    if (k === 'good') return goodChip(String(v));
    if (ENT_PARAMS[k] && typeof v === 'string') return ent(ENT_PARAMS[k], v);
    // a harbour's rank is stored as a number and spoken as a word
    if (k === 'rank' && typeof v === 'number') return esc(DICT[lang]['rank.' + v] ?? DICT.en['rank.' + v] ?? String(v));
    // …and so is a step of patronage
    if (k === 'step' && typeof v === 'number') return esc(DICT[lang]['patron.step.' + v] ?? DICT.en['patron.step.' + v] ?? String(v));
    if (typeof v === 'number') return fmt(v);
    return esc(String(v));
  });
  return lang === 'ko' ? josa(s) : cap(s);
}

export function dayLabel(t: number): string {
  return t0('ui.day', { n: Math.floor(t / 24) + 1 });
}
const t0 = t;
export function clock(t: number): string {
  const h = t - Math.floor(t / 24) * 24;
  const hh = Math.floor(h);
  const mm = Math.floor((h - hh) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
export function agoLabel(now: number, then: number): string {
  const d = now - then;
  if (d < 1) return t('ui.justNow');
  if (d < 24) return t('ui.ago', { t: Math.round(d) + t('ui.hours') });
  return t('ui.ago', { t: Math.round(d / 24) + t('ui.daysShort') });
}
