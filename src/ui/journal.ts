// "What I have done": the player's own journal, told. Every command the world took is written down by the
// simulation with the hour it was given at (sim/command.ts, `w.player.journal`); here the lines are put into words —
// one plain sentence for each kind of command, with the names as they stand today. A player who looks in once a day
// can then answer "what did I change, and when?" without remembering it.
//
// Nothing here writes to the journal. A dial dragged across its track is a command at every step: such runs are
// shown as one line (the value the dial came to rest at), and the journal itself keeps them all.
import { FACTION, PORT, WATER } from '../sim/data';
import { DEEDS } from '../sim/player';
import type { Command } from '../sim/command';
import type { JournalLine, World } from '../sim/types';
import { ICON } from './icons';
import { L, clock, dayLabel, ent, esc, has, t, type EntKind } from './i18n';

/** rows shown while the list is unfolded (what is older is only counted) */
export const JOURNAL_SHOWN = 12;

/** one line of the list as it is shown: when, and what was done (HTML, names escaped) */
export interface JournalRow {
  /** the hour of the world it was done at (of a run: the last of it) */
  t: number;
  html: string;
  /** how many lines of the journal it stands for (more than one: a run shown as its last line) */
  n: number;
}

/**
 * What makes two lines next to each other one line on the screen: the same dial of the same ship turned again, a
 * ship or its captain named again, another face tried, the fleet named again. null: the line always stands alone.
 */
function runKey(c: Command): string | null {
  switch (c.do) {
    case 'dial': return `dial|${c.ship}|${c.dial}`;
    case 'nameShip': case 'nameCaptain': case 'face': return `${c.do}|${c.ship}`;
    case 'nameFleet': return 'nameFleet';
    default: return null;
  }
}

/** a ship by the name it has now — or had when it was lost or paid off; of one nobody remembers, a few plain words */
function shipHtml(w: World, id: string | undefined): string {
  if (id && (w.ships.some((s) => s.id === id) || w.graveyard.some((g) => g.id === id))) return ent('ship', id);
  return esc(t('jr.ship.gone'));
}

/** a harbour, a water or a house by its name, to be clicked — or, of one this sea does not know (the gate lets no such
 *  command through, but a save can be written by anybody), the bare word, escaped and leading nowhere */
function placeHtml(kind: Exclude<EntKind, 'ship'>, id: string): string {
  const known = kind === 'port' ? PORT : kind === 'water' ? WATER : FACTION;
  return Object.hasOwn(known, id) ? ent(kind, id) : esc(id);
}

/**
 * A name the player typed, as it is printed. The journal keeps what was typed, the world keeps it cleaned (fleet.ts
 * and flag.ts `cleanName`: no control characters or markup, 24 characters): cleaned the same way here, so the line
 * says the name the ship was given — and escaped all the same, since a save can be written by anybody.
 */
const typed = (name: string) => esc(Array.from(name.replace(/[\u0000-\u001f<>]/g, '').trim()).slice(0, 24).join('').trim());

/** what a deed was done to, by the kind of thing the deed is for ('' when it is no longer there to be named) */
function deedTarget(w: World, c: Extract<Command, { do: 'deed' }>): string {
  const kind = DEEDS[c.deed]?.target;
  if (kind === 'port') return placeHtml('port', c.target);
  if (kind === 'water') return placeHtml('water', c.target);
  if (kind === 'storm') {
    const cell = w.cells.find((x) => String(x.id) === c.target);
    return cell?.name ? esc(L(cell.name)) : '';
  }
  return shipHtml(w, c.target);
}

/** one command as a sentence (HTML). `made`: the ship a launch made. */
export function journalSentence(w: World, c: Command, made?: string): string {
  switch (c.do) {
    case 'deed': {
      const target = deedTarget(w, c);
      return t(target ? 'jr.deed' : 'jr.deed.plain', { target, deed: esc(t('deed.' + c.deed)) });
    }
    case 'petition':
      if (c.choice === 'decline') return t('jr.petition.decline');
      return has('pet.choice.' + c.choice) ? t('jr.petition', { choice: esc(t('pet.choice.' + c.choice)) }) : t('jr.petition.plain');
    case 'launch':
      return t(c.pay === 'gold' ? 'jr.launch.gold' : 'jr.launch.favor', { ship: shipHtml(w, made), port: placeHtml('port', c.port), design: esc(t('own.design.' + (c.design ?? 'trader'))) });
    case 'retire': return t('jr.retire', { ship: shipHtml(w, c.ship) });
    case 'strategy': return t('jr.strategy', { ship: shipHtml(w, c.ship), strategy: esc(t('own.strat.' + c.strategy)) });
    // (as the dial itself shows it: 0 to 100)
    case 'dial': return t('jr.dial', { ship: shipHtml(w, c.ship), dial: esc(t('trait.' + c.dial)), value: Math.round(Math.max(0, Math.min(1, c.value)) * 100) });
    case 'rule': return t(c.on ? 'jr.rule.on' : 'jr.rule.off', { ship: shipHtml(w, c.ship), rule: esc(t('own.rule.' + c.rule)) });
    case 'like': return t('jr.like', { ship: shipHtml(w, c.ship), from: shipHtml(w, c.from) });
    case 'auto': return t('jr.auto', { ship: shipHtml(w, c.ship), mode: esc(t(c.on ? 'own.mode.auto' : 'own.mode.manual')) });
    // (a ship sent without a word about its cargo loads one: fleet.ts `orderSail`)
    case 'sail': return t(c.load === false ? 'jr.sail.asis' : 'jr.sail', { ship: shipHtml(w, c.ship), port: placeHtml('port', c.port) });
    case 'hold': return t('jr.hold', { ship: shipHtml(w, c.ship) });
    case 'cancel': return t('jr.cancel', { ship: shipHtml(w, c.ship) });
    case 'nameShip': return t('jr.nameShip', { ship: shipHtml(w, c.ship), name: typed(c.name) });
    case 'nameCaptain': return t('jr.nameCaptain', { ship: shipHtml(w, c.ship), name: typed(c.name) });
    case 'face': return t(c.face === null ? 'jr.face.back' : 'jr.face', { ship: shipHtml(w, c.ship) });
    case 'sponsor': return t('jr.sponsor', { port: placeHtml('port', c.port) });
    case 'pledge': return t(c.on ? 'jr.pledge.on' : 'jr.pledge.off', { port: placeHtml('port', c.port), pledge: esc(t('own.pledge')) });
    case 'join': return t('jr.join', { house: placeHtml('faction', c.house) });
    case 'found': {
      const name = typed(c.name ?? '');
      return t(name ? 'jr.found.named' : 'jr.found', { name });
    }
    case 'nameFleet': {
      const name = typed(c.name);
      return t(name ? 'jr.nameFleet' : 'jr.nameFleet.none', { name });
    }
  }
}

/**
 * The journal's lines as rows to show, the newest first. Lines that follow one another and only set the same thing
 * again (runKey) within a day of one another are one row: the last of them. The journal is not touched.
 */
/** how many rows the lines last read made in all (before any were left out) */
let rowsIn = 0;

/** lines that set the same thing again are one row only when no more than this many hours lie between them */
const RUN_HOURS = 24;

export function journalRows(w: World, lines: JournalLine[] = w.player.journal.lines, most = Infinity): JournalRow[] {
  rowsIn = 0;
  const kept: { line: JournalLine; n: number }[] = [];
  let last: string | null = null;
  for (const line of lines) {
    const key = runKey(line.cmd);
    // (only what was done in one sitting: the same dial set again days later is another row)
    if (key !== null && key === last && line.t - kept[kept.length - 1].line.t <= RUN_HOURS) {
      const run = kept[kept.length - 1];
      run.line = line;
      run.n++;
    } else kept.push({ line, n: 1 });
    last = key;
  }
  rowsIn = kept.length;
  // (a sentence only for the rows asked for: the panel is redrawn as the sea runs, and folded it shows one)
  return kept.reverse().slice(0, most).map(({ line, n }) => ({ t: line.t, html: journalSentence(w, line.cmd, line.ship), n }));
}

const rowHtml = (r: JournalRow) => `<li><span class="jr-when">${dayLabel(r.t)} ${clock(r.t)}</span><span class="jr-txt">${r.html}</span></li>`;

/** does the fleet's panel show the list? (Not to a newcomer who has neither done anything nor ever had a ship.) */
export const journalShown = (w: World) => w.player.journal.lines.length > 0 || w.player.launched > 0;

/**
 * In the fleet's panel: what the player has done, with the day and the hour. Folded, only the newest line; unfolded,
 * the newest dozen and a count of what came before (rows not shown, and lines the journal has let go).
 */
export function journalHtml(w: World, open: boolean): string {
  if (!journalShown(w)) return '';
  const j = w.player.journal;
  let out = `<div class="jr-sec"><h5>${t('jr.title')}</h5>`;
  if (!j.lines.length) return out + `<p class="muted">${t('jr.none')}</p></div>`;
  const shown = journalRows(w, j.lines, open ? JOURNAL_SHOWN : 1);
  const all = rowsIn;
  if (all > 1) {
    out += `<button class="link tune-toggle" data-own="journal" aria-expanded="${open}">${t(open ? 'jr.less' : 'jr.more')}<span class="caret">${open ? ICON.up : ICON.down}</span></button>`;
  }
  out += `<ol class="jr${open ? '' : ' jr-one'}">${shown.map(rowHtml).join('')}</ol>`;
  const earlier = all - shown.length + j.lost;
  if (open && earlier > 0) out += `<p class="hint jr-earlier">${t('jr.earlier', { n: earlier })}</p>`;
  return out + '</div>';
}
