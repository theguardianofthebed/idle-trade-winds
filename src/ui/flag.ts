// The flag over the player's ships in the interface: the houses to choose from, what the flag in use gives and
// takes, and founding a fleet of one's own (the rules are in sim/flag.ts).
import { FACTION, FACTIONS, OWN_FACTION } from '../sim/data';
import { FLAG, FLAG_HOUSES, canFound, canJoin, flagCount, flagHouse, flagShare, flagWait, fleetName, hasFlag, houseHomes } from '../sim/flag';
import { ownShips } from '../sim/fleet';
import { relation } from '../sim/relations';
import type { World } from '../sim/types';
import { L, ent, esc, factionName, fmt, ownFounded, t } from './i18n';
import { crestSvg } from './portrait';

/** what the flag's part of the interface remembers between two drawings of the panel */
export interface FlagUi {
  /** the houses to choose from are unfolded (on the fleet page) */
  flags: boolean;
  /** the name of the player's own fleet is being typed */
  founding: boolean;
}

/** a share as a percent without trailing zeros (0.045 → "4.5") */
const pct = (x: number) => String(+(x * 100).toFixed(2));
const gold = (x: number) => `<b>${fmt(Math.round(x))}</b>`;
/** a relation at which a band of pirates lets a house's ships pass (pirates.ts) */
const PACT = 22;

/** the bands of pirates that let this house's ships pass, as things stand */
function pacts(w: World, house: string): string[] {
  return FACTIONS.filter((f) => f.kind === 'pirate' && relation(w, f.id, house) >= PACT).map((f) => f.id);
}

/**
 * The merchant houses a player may sail with, the smallest flag first: where each is at home, how many ships
 * sail under it, and the share it asks.
 */
export function flagChooserHtml(w: World): string {
  const now = flagHouse(w);
  const wait = flagWait(w);
  const houses = [...FLAG_HOUSES].sort((a, b) => flagShare(w, a.id) - flagShare(w, b.id) || a.id.localeCompare(b.id));
  let out = `<div class="flags">`;
  houses.forEach((f, i) => {
    const can = canJoin(w, f.id);
    const on = now === f.id;
    const facts = [
      `<li><span>${t('flag.card.homes')}</span><b>${houseHomes(f.id).map((id) => ent('port', id)).join(', ')}</b></li>`,
      // (the ships the share is reckoned on: with the player's own, as it would be under this flag)
      `<li><span>${t(on ? 'flag.card.ships' : 'flag.card.ships.with')}</span><b>${t('flag.card.ships.n', { n: flagCount(w, f.id) })}</b></li>`,
      `<li><span>${t('flag.card.share')}</span><b>${t('flag.card.share.v', { pct: pct(flagShare(w, f.id)) })}</b></li>`,
    ].join('');
    const pact = pacts(w, f.id).map((band) => `<p class="note">${t('flag.card.pact', { band: esc(factionName(band)) })}</p>`).join('');
    const tip = t('flag.join.tip', { days: FLAG.changeDays }) + (can.ok || on ? '' : ' — ' + t(can.why!, { n: FLAG.foundShips }));
    const btn = on
      ? `<span class="flag-now">${t('flag.join.now')}</span>`
      : `<button class="deed" data-own="flag-join" data-house="${f.id}" ${can.ok ? '' : 'disabled'} title="${esc(tip)}"><span class="deed-name">${t('flag.join')}</span></button>`;
    out += `<div class="flag-card${on ? ' on' : ''}" style="--fc:${f.color}"><div class="flag-head">${crestSvg(f.id, 40)}<div><b>${esc(factionName(f.id))}</b>${i === 0 && flagShare(w, f.id) < flagShare(w, houses[1].id) ? `<em>${t('flag.card.small')}</em>` : ''}<small>“${esc(L(f.motto))}”</small></div></div><ul class="flag-facts">${facts}</ul>${pact}<div class="deeds">${btn}</div></div>`;
  });
  out += `</div>`;
  if (wait > 0) out += `<p class="note">${t('flag.wait', { days: wait })}</p>`;
  return out;
}

/** in a shipyard, before the first ship: the player has no flag yet, and chooses one here */
export function firstFlagHtml(w: World): string {
  return `<div class="flag-first"><h5>${t('flag.choose')}</h5><p class="hint">${t('flag.choose.hint', { n: FLAG.foundShips })}</p>${flagChooserHtml(w)}</div>`;
}

/**
 * May the player found a fleet of their own for the first time, now? (The interface tells them when this turns
 * true — the third ship is afloat and no wait after a change of flag stands in the way — since nothing else does.)
 * Not true of a fleet already founded once: raising its colours again is no news.
 */
export const foundingOpen = (w: World) => !w.player.flag.founded && !!flagHouse(w) && canFound(w).ok;

/**
 * Why a fleet of the player's own cannot be founded just now (or its colours raised again): every reason that
 * stands in the way, each as a sentence — too few ships, and the wait after a change of flag. Empty when nothing does.
 */
export function foundBlocks(w: World): string[] {
  const f = w.player.flag;
  if (!flagHouse(w)) return [];
  const out: string[] = [];
  const have = ownShips(w).length;
  // (a fleet once founded may raise its colours again however few ships are left of it: sim/flag.ts)
  if (!f.founded && have < FLAG.foundShips) out.push(`${t('flag.fewShips', { n: FLAG.foundShips })} ${t('flag.fewShips.now', { have })}`);
  const wait = flagWait(w);
  if (wait > 0) out.push(t(f.founded ? 'flag.again.wait' : 'flag.found.wait', { days: wait }));
  return out;
}

/** on the fleet page: the flag the ships fly, what it gives and takes, and the ways to change it */
export function flagHtml(w: World, ui: FlagUi): string {
  const f = w.player.flag;
  const house = flagHouse(w);
  const wait = flagWait(w);
  let out = `<div class="ensign"><h5>${t('flag.title')}</h5>`;
  if (!hasFlag(w)) {
    return out + `<p class="flag-line">${t('flag.now.none')}</p><p class="hint">${t('flag.choose.hint', { n: FLAG.foundShips })}</p>${flagChooserHtml(w)}</div>`;
  }
  if (house) {
    const def = FACTION[house];
    const share = flagShare(w, house);
    out += `<p class="flag-line" style="--fc:${def.color}">${crestSvg(house, 30)}<span>${t('flag.now.house', { house: ent('faction', house) })}</span></p>`;
    out += `<ul class="checks perks flag-perks">`;
    out += `<li class="ok"><i>✓</i><span>${esc(t('flag.perk.name'))}</span></li>`;
    out += `<li class="ok"><i>✓</i><span>${t('flag.perk.kin', { ports: houseHomes(house).map((id) => ent('port', id)).join(', '), edge: pct(FLAG.edge), pct: pct(1 - FLAG.repair) })}</span></li>`;
    out += `<li class="ok"><i>✓</i><span>${esc(t('flag.perk.pact'))}</span></li>`;
    out += `<li class="no"><i>−</i><span>${esc(t('flag.perk.share', { pct: pct(share), n: flagCount(w, house), per: pct(FLAG.share.perShip) }))}</span></li>`;
    out += `</ul>`;
  } else {
    out += `<p class="flag-line" style="--fc:${FACTION[OWN_FACTION].color}">${crestSvg(OWN_FACTION, 30)}<span>${t(fleetName(w) ? 'flag.now.own' : 'flag.now.own.plain', { name: `<b>${esc(factionName(OWN_FACTION))}</b>` })}</span></p>`;
    out += `<ul class="checks perks flag-perks"><li class="ok"><i>✓</i><span>${esc(t('flag.own.perk'))}</span></li></ul>`;
  }
  // the ledger: what the houses have taken, and what their name has been worth (so the player can judge the flag).
  // These are sums over the whole game: said so, and under the player's own colours told as a thing of the past
  // (or "no share to anyone" just above would seem to be contradicted).
  const books = house ? '' : '.past';
  if (f.dues > 0 || f.gain > 0) out += `<p class="patron-books"><span>${t('flag.books.dues' + books, { gold: gold(f.dues) })}</span><span>${t('flag.books.gain' + books, { gold: gold(f.gain) })}</span></p>`;
  if (ui.founding) {
    // (a fleet already founded is only being renamed; one being founded is asked its name first)
    const naming = f.founded && !house;
    out += `<div class="own-captain"><p class="note">${t(naming ? 'flag.rename.ask' : 'flag.found.ask', { days: FLAG.changeDays })}</p><div class="own-rename"><input type="text" maxlength="24" value="${esc(f.name ?? L(FACTION[OWN_FACTION].name))}" data-own-fleet aria-label="${esc(t('flag.rename.ask'))}"><button class="btn" data-own="found-ok">${t(naming ? 'own.rename.ok' : 'flag.found.ok')}</button><button class="btn ghost" data-own="found-no">${t('ui.cancel')}</button></div></div>`;
  } else {
    out += `<div class="deeds">`;
    if (house) {
      const can = canFound(w);
      const tip = t('flag.found.tip', { n: FLAG.foundShips }) + (can.ok ? '' : ' — ' + t(can.why!, { n: FLAG.foundShips }));
      out += `<button class="deed" data-own="found" ${can.ok ? '' : 'disabled'} title="${esc(tip)}"><span class="deed-name">${t(f.founded ? 'flag.found.again' : 'flag.found')}</span></button>`;
    } else out += `<button class="deed" data-own="found"><span class="deed-name">${t('flag.rename')}</span></button>`;
    out += `<button class="deed ${ui.flags ? 'on' : ''}" data-own="flags" aria-expanded="${ui.flags}"><span class="deed-name">${t(house ? 'flag.choose.change' : 'flag.choose.join')}</span></button></div>`;
    // (when the flag may be changed again: the chooser says it itself when it is open)
    if (wait > 0 && !ui.flags) out += `<p class="note">${t('flag.wait', { days: wait })}</p>`;
    // why the fleet cannot be founded yet is said in words, not only in a tip that needs the mouse — every reason, not only the first
    for (const why of foundBlocks(w)) out += `<p class="hint found-why">${esc(why)}</p>`;
  }
  if (ui.flags && !ui.founding) out += flagChooserHtml(w);
  return out + `</div>`;
}

/** beside the house of one of the player's ships: whose flag it flies ('' under its own) */
export function flagKicker(w: World): string {
  const house = flagHouse(w);
  return house ? ` · ${t('flag.under', { house: ent('faction', house) })}` : '';
}

/**
 * The small line above the title of the player's own page (and beside it in lists), in place of "merchant house ·
 * home: …", which is true of the houses and not of the player: a fleet once it is founded, and whose flag the ships
 * fly. `link`: the house's name can be clicked.
 */
export function ownKicker(w: World, link = true): string {
  const house = flagHouse(w);
  const name = (id: string) => (link ? ent('faction', id) : esc(factionName(id)));
  const under = house ? t('flag.under', { house: name(house) }) : '';
  return ownFounded(w) ? t('own.kicker.fleet') + (under ? ` · ${under}` : '') : under;
}
