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
/** of each pair, the form that follows a final consonant (the other follows a vowel) */
const AFTER_CONSONANT = new Set(['이', '을', '은', '과', '으로', '이나', '아', '이여']);
/**
 * Resolve [이/가]-style markers against the visible character before them. A marker is written with the form
 * that follows a final consonant first — [이/가] [을/를] [은/는] [과/와] [으로/로] — but a pair written the other
 * way round ([와/과] is the one people get wrong) is read just the same: which form follows a consonant is known
 * here, not taken from the order.
 */
export function josa(s: string): string {
  if (s.indexOf('[') < 0) return s;
  return s.replace(/\[([^\]/]*)\/([^\]]*)\]/g, (m, first: string, second: string, off: number) => {
    // a = after a final consonant, b = after a vowel
    const swapped = AFTER_CONSONANT.has(second) && !AFTER_CONSONANT.has(first);
    const a = swapped ? second : first;
    const b = swapped ? first : second;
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

/** has the player founded a fleet of their own? (Until then their ships are not called one: sim/flag.ts) */
export const ownFounded = (w: World | null | undefined) => !!w?.player.flag?.founded;

/**
 * The sentence behind a key. Before the player has founded a fleet, a sentence that speaks of "the fleet" has a
 * sibling ending in ".loose" that speaks of "your ships" instead, and that one is used (tests/text.test.ts sees to
 * it that every such sentence has one).
 */
function text(key: string): string {
  if (world && !ownFounded(world)) {
    const s = DICT[lang][key + '.loose'] ?? DICT.en[key + '.loose'];
    if (s != null) return s;
  }
  return DICT[lang][key] ?? DICT.en[key] ?? key;
}

/**
 * Some sentences read badly with some figures ("fish is -1% against its usual price", "paid 0 gold in tribute"):
 * the simulation leaves one key and the figures, and which wording suits them is chosen here.
 */
function variant(key: string, p: Record<string, string | number>, factions?: string[]): string {
  if (key === 'why.cheapHere' && typeof p.pct === 'number') {
    const pct = p.pct;
    p.pct = Math.abs(pct);
    return pct <= -NEAR_PAR ? key : pct >= NEAR_PAR ? 'why.cheapHere.dear' : 'why.cheapHere.par';
  }
  // …word heard this very day is not "0 days old", nor yesterday's "1 days old"
  if (key === 'why.dearThere' && (p.age === 0 || p.age === 1)) return p.age ? 'why.dearThere.one' : 'why.dearThere.today';
  // …one day from home
  if (key === 'why.longing' && p.days === 1) return 'why.longing.one';
  // …one hand, one road
  if ((key === 'ev.desertion' || key === 'why.shunned') && p.n === 1) return key + '.one';
  // …a ship that came in with less than she set out with (pirates had some of it, or all) did not lose by a fallen price
  if (key === 'ev.tradeLoss' && typeof p.load === 'number' && typeof p.qty === 'number' && p.qty < p.load - 0.5) return 'ev.tradeLoss.short';
  // …and a hold of several goods is not so many crates of the chief one
  if (key === 'ev.trade' && typeof p.kinds === 'number' && p.kinds > 1) return typeof p.profit === 'number' && p.profit < 0 ? 'ev.tradeFlat.mixed' : 'ev.trade.mixed';
  // a small loss reads better as its own sentence than as "a profit of -25"
  if (key === 'ev.trade' && typeof p.profit === 'number' && p.profit < 0) return 'ev.tradeFlat';
  // …a standing that has faded to nothing has no step left to name
  if (key === 'ev.own.patronFade' && !p.step) return 'ev.own.patronFade.gone';
  // …a ship stopped with nothing aboard worth taking paid no "0 gold"
  if ((key === 'ev.tribute' || key === 'ev.plunder') && typeof p.loot === 'number' && p.loot < 0.5) return key + '.none';
  // …a mate who is the old captain's kin, and one year at the helm (succession.ts)
  if (key === 'ev.retire') return key + (p.kin ? '.kin' : '') + (p.years === 1 ? '.one' : '');
  // …the tale of a wanted pirate ends in one of five ways, and the price is now and then a merchantman's (infamy.ts)
  //  — and a captain the sea already had a name for ("Ossian the Widow") was given no second one: no "called X"
  if (key === 'ev.wantedEnd') return `${key}.${WANTED_ENDS[Number(p.how)] ?? 'disbanded'}${p.prize && Number(p.how) === 1 ? '.prize' : ''}${p.byname == null ? '.own' : ''}`;
  if (key === 'ev.wanted' && p.byname == null) return 'ev.wanted.own';
  // …a master who was a captain of the house is told with the ship once commanded; a house that passes another
  //  names it, one that rises where none stood above the rest does not (master.ts)
  if (key === 'ev.master' && p.captain) return 'ev.master.captain';
  if (key === 'ev.houseFirst' && !p.had) return 'ev.houseFirst.none';
  // …a town that has won back the rank a great fire took says so (calamity.ts)
  if (key === 'ev.rankUp' && p.again) return p.relief ? 'ev.rankUp.again.relief' : 'ev.rankUp.again';
  // …and a gift to a town that is winning back what a fire took says what it does there (calamity.ts)
  if ((key === 'ev.own.sponsor' || key === 'ev.own.patron' || key === 'ev.own.pledge') && p.relief) return key + '.relief';
  // …and a ship of the player's is bailed out by the purse, not by a house
  if (key === 'ev.bailout' && factions?.[0] === OWN_FACTION) return 'ev.bailout.own';
  return key;
}
const WANTED_ENDS = ['captured', 'fight', 'storm', 'disbanded', 'mutiny'];
/** the name sailors have for a wanted pirate captain (infamy.ts keeps the number) */
export const bynameOf = (n: number) => DICT[lang]['byname.' + n] ?? DICT.en['byname.' + n] ?? '';
/** the name a wanted pirate captain is known by: the one the sea gave him — or, where it gave none, the one he
 *  had (a captain with an epithet in his name keeps it: infamy.ts) */
export const wantedName = (byname: number | undefined, captain: LText) => (byname == null ? captain[lang] : bynameOf(byname));
/** a price within this many percent of the usual one is "about the usual price" */
const NEAR_PAR = 3;

export function t(key: string, params?: Record<string, string | number>): string {
  let s = text(key);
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
/**
 * A house's name. The player's own fleet goes by the name they gave it, if they gave it one (sim/flag.ts) — and
 * until it is founded it is no fleet and has no name: it is "my ships".
 */
export const factionName = (id: string, inSentence = false) =>
  id === OWN_FACTION && world ? (ownFounded(world) ? fleetName(world) || L(FACTION[id].name) : text(inSentence ? 'own.group.in' : 'own.group')) : FACTION[id] ? L(FACTION[id].name) : id;
export const goodName = (id: string) => (GOOD[id as GoodId] ? L(GOOD[id as GoodId].name) : id);

export type EntKind = 'ship' | 'port' | 'water' | 'faction';
/** a clickable name */
export function ent(kind: EntKind, id: string, label?: string, inSentence = false): string {
  if (!id) return '';
  const name = label ?? (kind === 'ship' ? shipName(id) : kind === 'port' ? portName(id) : kind === 'water' ? waterName(id) : factionName(id, inSentence));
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
export function tx(key: string, given: Record<string, string | number> = {}): string {
  const params = { ...given };
  let s = text(variant(key, params));
  s = s.replace(/\{(\w+)\}/g, (m, k: string) => {
    const v = params[k];
    if (v == null || v === '') return k === 'good' ? '—' : '';
    if (k === 'good') return goodChip(String(v));
    // (inside a sentence the player's ships, not yet a fleet, are "your ships" — the narrator speaks to the player)
    if (ENT_PARAMS[k] && typeof v === 'string') return ent(ENT_PARAMS[k], v, undefined, true);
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
  // (which wording suits the figures: a loss, a toll of nothing, …)
  let s = text(variant(ev.type, p, ev.factions));
  if (typeof p.profit === 'number' && p.profit < 0) p.profit = Math.abs(p.profit);
  if (lang === 'ko') {
    if (p.stormKo) p.storm = p.stormKo;
    if (p.oldKo) p.old = p.oldKo;
    if (p.heirKo) p.heir = p.heirKo;
    if (p.captainKo) p.captain = p.captainKo;
    if (p.helmKo) p.helm = p.helmKo;
  }
  s = s.replace(/\{(\w+)\}/g, (m, k: string) => {
    const sm = /^s(\d)$/.exec(k);
    if (sm) return ev.ships?.[+sm[1]] ? ent('ship', ev.ships[+sm[1]]) : '';
    const fm = /^f(\d)$/.exec(k);
    if (fm) return ev.factions?.[+fm[1]] ? ent('faction', ev.factions[+fm[1]], undefined, true) : '';
    const v = p[k];
    if (v == null || v === '') return k === 'good' ? (lang === 'ko' ? '화물' : 'cargo') : '';
    if (k === 'good') return goodChip(String(v));
    if (ENT_PARAMS[k] && typeof v === 'string') return ent(ENT_PARAMS[k], v, undefined, true);
    // a harbour's rank is stored as a number and spoken as a word
    if ((k === 'rank' || k === 'was') && typeof v === 'number') return esc(DICT[lang]['rank.' + v] ?? DICT.en['rank.' + v] ?? String(v));
    // …and so is a step of patronage
    if (k === 'step' && typeof v === 'number') return esc(DICT[lang]['patron.step.' + v] ?? DICT.en['patron.step.' + v] ?? String(v));
    // …and the temper of a house's master
    if (k === 'temper' && typeof v === 'number') return esc(DICT[lang]['master.temper.' + v] ?? DICT.en['master.temper.' + v] ?? String(v));
    // …and the name sailors have for a wanted pirate
    if (k === 'byname' && typeof v === 'number') return esc(bynameOf(v));
    if (typeof v === 'number') return fmt(v);
    return esc(String(v));
  });
  return lang === 'ko' ? josa(s) : cap(s);
}

/**
 * The day an hour of the world falls on, counted the way `clock` reads its hour: in whole minutes. The world's clock
 * is a sum of tenths of an hour, and midnight can stand at 2519.9999999 — which `clock` rightly prints as 00:00, and
 * which a plain floor would file under the day before (the chronicle listed a "00:00" at the head of yesterday).
 * The simulation's own books (stats, the daybook) turn their page by a plain floor, one step later on such a
 * midnight: that is their affair, and no rule here reads this.
 */
export const dayOf = (t: number): number => Math.floor(Math.round(t * 60) / 1440);
export function dayLabel(t: number): string {
  return t0('ui.day', { n: dayOf(t) + 1 });
}
const t0 = t;
export function clock(t: number): string {
  // whole minutes first: the world's clock is a sum of tenths of an hour, and 7.999999 hours is eight o'clock, not 07:59.
  // (The NEAREST minute: the sum drifts as the world ages — by day 851 midnight stands at 20423.99999998, further
  //  from the hour than the hair that was allowed for here at first, and half the midnights of a long sea read 23:59.)
  const min = Math.round(t * 60);
  const hh = Math.floor(min / 60) % 24;
  const mm = min % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
export function agoLabel(now: number, then: number): string {
  const d = now - then;
  if (d < 1) return t('ui.justNow');
  if (d < 24) return t('ui.ago', { t: Math.round(d) + t('ui.hours') });
  return t('ui.ago', { t: Math.round(d / 24) + t('ui.daysShort') });
}
