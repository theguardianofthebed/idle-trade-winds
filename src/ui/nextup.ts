// "Worth a look now": the handful of things about the player's ships that would repay a touch this hour.
//
// The game is made to be left alone, and a player who comes back after a day has an hour for it: the card that
// meets them says what happened meanwhile (daybook.ts), and this says what they might do about it — a ship waiting
// for word, a storm on a ship's course while there is Favour for a blessing, the money for the next hull lying in
// the purse, Favour about to brim over. Each line leads, at a press, to where the thing is done.
//
// Nothing here is a rule of the world: it reads the world and decides nothing in it. What it says must be true of
// the world as it stands (the tests hold each line against the rule it speaks of), and it must stay short: one
// line for each kind of thing, the most pressing first. A player with nothing to see to is told so — that the ships
// are getting on by themselves is what an idle game is for.
import { BOON, FAVOR_DAILY, blessed, informed } from '../sim/boon';
import { rebuilding, reliefGifts, reliefOpen } from '../sim/calamity';
import { bailNeed } from '../sim/crew';
import { OWN_FACTION, PORT } from '../sim/data';
import { OWN_MAX, OWN_OVERDRAFT, awaitsWord, canLaunch, canSponsor, cheapestHull, inTheRed, launchCost, ownShips, purse } from '../sim/fleet';
import { FLAG, flagHouse, houseHomes } from '../sim/flag';
import { daysToFade, patronPledge, patronStep } from '../sim/patron';
import { DEEDS, canDeed } from '../sim/player';
import { STORM_HARM, weatherAt } from '../sim/sailing';
import { netWorth } from '../sim/world';
import type { Ship, Vec2, World } from '../sim/types';
import { foundingOpen } from './flag';
import { ICON } from './icons';
import { L, esc, fmt, portName, t } from './i18n';

export type NudgeKind = 'debt' | 'await' | 'hurt' | 'storm' | 'afloat' | 'hull' | 'found' | 'favor' | 'pledge' | 'relief' | 'patron';

/** one thing worth a look */
export interface Nudge {
  kind: NudgeKind;
  /** how it is shown: something that will cost the player if left, something to be glad of, or plain news */
  tone: 'warn' | 'good' | '';
  /** the sentence: its key and what fills it */
  key: string;
  params: Record<string, string | number>;
  /** where a press leads: to one of the player's ships … */
  ship?: string;
  /** … to a harbour (`yard`: with its shipyard opened) … */
  port?: string;
  yard?: boolean;
  /** … or, with neither, to the page of the player's ships */
}

export const NEXT = {
  /** a storm the ship will meet within this many hours, if both hold their course, is worth a word */
  stormHours: 24,
  /** a ship in a storm with her hull below this is in danger of her life, and the list says so before anything else.
   *  (Measured, scripts/hullcheck.ts: a ship lost to a storm is nearly always sound when it first strikes and is
   *  beaten down inside that one storm in half a day or a day; of the times a ship's hull falls below this at sea,
   *  one in seven or eight ends in her loss, and below 30 one in four. The dock marks a ship below it as hurt.) */
  hurtHull: 45,
  /** a patron's step that slips within this many days is worth a word (the harbour's own panel warns at the same days: fleet.ts) */
  fadeDays: 10,
  /** for this many days after a fleet of the player's own can first be founded, the list says so; after that the
   *  player has heard it, and staying under a house is a choice the list does not go on questioning */
  foundDays: 10,
  /** how many lines the card that meets a returning player shows (the page of the player's ships shows all) */
  onCard: 4,
};

/** where a ship will be once it has sailed `d` further along its course (null: in harbour by then) */
function along(s: Ship, d: number): Vec2 | null {
  let p = s.pos;
  for (let i = s.pathIdx; i < s.path.length; i++) {
    const q = s.path[i];
    const leg = Math.hypot(q.x - p.x, q.y - p.y);
    if (d <= leg) return leg > 0 ? { x: p.x + ((q.x - p.x) * d) / leg, y: p.y + ((q.y - p.y) * d) / leg } : p;
    d -= leg;
    p = q;
  }
  return d <= 0 ? p : null;
}

/**
 * Will this ship, holding its course, be in a storm's harm within a day (or is it in one now)? Ship and storm are
 * both moved on hour by hour — a storm drifts about as fast as a ship sails — and the harm is the simulation's own
 * (sailing.ts: weatherAt, where sim.ts lets a storm strike). A reckoning, not a promise: winds turn and storms die.
 */
export function stormAhead(w: World, s: Ship): boolean {
  if (!s.alive || s.state === 'docked') return false;
  const storms = w.cells.filter((c) => c.kind === 'storm');
  if (!storms.length) return false;
  for (let h = 0; h <= NEXT.stormHours; h++) {
    const p = along(s, s.baseSpeed * h);
    if (!p) break; // (in harbour by then, and a ship in harbour takes no harm of a storm)
    const then = storms.filter((c) => w.t + h < c.dieT).map((c) => ({ ...c, pos: { x: c.pos.x + c.vel.x * h, y: c.pos.y + c.vel.y * h } }));
    if (!then.length) break;
    if (weatherAt({ ...w, cells: then }, p).storm > STORM_HARM) return true;
  }
  return false;
}

/**
 * Is this ship in a storm's harm this hour with her hull badly hurt? What is left of her may not last the storm
 * out (NEXT.hurtHull); a blessing given now turns most of the blows still to come aside.
 */
export function batteredNow(w: World, s: Ship): boolean {
  return s.alive && s.state !== 'docked' && s.hull < NEXT.hurtHull && weatherAt(w, s.pos).storm > STORM_HARM;
}

export const HOUND = {
  /** robbed this many times or more … */
  raids: 2,
  /** … within this many days (today and the closed days of the daybook before it) */
  days: 7,
};

/** how many times pirates have robbed this ship in the last HOUND.days days, today among them (run down and not
 *  beaten off — the ship's own count: shipbook.ts) */
export function robbedLately(w: World, s: Ship): number {
  if (!s.own) return 0;
  const pages = w.player.book.days;
  const before = pages[pages.length - HOUND.days]?.byShip?.[s.id];
  const tl = s.own.tally;
  return tl.raids - tl.beaten - (before ? before.raids - before.beaten : 0);
}

/**
 * Is this ship being hounded into debt by pirates? In the red, robbed again and again these last days, and not
 * told to go around dangerous waters — the one switch that keeps a ship out of their way (nerve.ts: dangerSeen).
 * The line about a ship in debt then says so, and names the switch.
 * (Measured, scripts/houndcheck.ts — 720 ships of "bold stakes" on 240 seas, their first 60 days: a ship of the
 * player's lost to debt is nearly always this ship, in her first weeks, with no coin behind her to hire guards.
 * With the switch flipped when the line says so she is robbed a quarter to a third less in the two weeks after.
 * Once the purse can no longer cover her it is often too late: of eight such ships, five or six are lost all the
 * same. So the line promises fewer pirates, and not that the ship is saved.)
 */
export function hounded(w: World, s: Ship): boolean {
  return !!s.own && s.alive && !s.own.rules.shunDanger && inTheRed(w, s) && robbedLately(w, s) >= HOUND.raids;
}

/** how far a ship still has to sail to the end of its course (0 in harbour) */
function courseLeft(s: Ship): number {
  if (s.state === 'docked') return 0;
  let d = 0;
  let p = s.pos;
  for (let i = s.pathIdx; i < s.path.length; i++) {
    d += Math.hypot(s.path[i].x - p.x, s.path[i].y - p.y);
    p = s.path[i];
  }
  return d;
}

/** a harbour with a yard to send the player to: where one of their ships lies, else a home of theirs, else a home of their flag's house */
export function yardPort(w: World): string {
  const ok = (id?: string | null): id is string => !!id && canLaunch(w, id, 'gold').why !== 'own.badPort';
  const mine = ownShips(w);
  const lying = mine.find((s) => s.state === 'docked' && ok(s.portId));
  if (lying) return lying.portId!;
  const home = mine.find((s) => ok(s.homePortId));
  if (home) return home.homePortId;
  const house = flagHouse(w);
  const kin = house ? houseHomes(house).find((id) => ok(id)) : undefined;
  return kin ?? 'auremar';
}

/** the first of them by name, and how many more: what fills "{ship}" (or "{port}") and "{n}" in a line about several */
const firstAnd = <T>(list: T[], name: (x: T) => string) => ({ name: name(list[0]), n: list.length - 1 });

/**
 * Can the purse bail out every one of these ships? As crew.ts settles it: a ship's debts are settled in harbour
 * with its hold sold out, each takes what `bailNeed` says of the coin it then has, and the purse may run as far
 * into the red as the harbour lenders allow. (What a cargo will fetch is reckoned as the ship's worth is.)
 */
export function purseCovers(w: World, red: Ship[]): boolean {
  let left = purse(w);
  for (const s of red) left -= bailNeed(netWorth(w, s) + s.debt);
  return left >= -OWN_OVERDRAFT;
}

/** since when a fleet of the player's own could be founded: the hour the third ship took the water, or the wait after a change of flag ran out */
function foundOpenSince(w: World): number {
  const born = ownShips(w).map((s) => s.bornT).sort((a, b) => a - b);
  const f = w.player.flag;
  return Math.max(born[FLAG.foundShips - 1] ?? w.t, f.since ? f.since + FLAG.changeDays * 24 : 0);
}

/**
 * What is worth the player's look now. First what will cost them if it is left (a ship being beaten down by a
 * storm, a ship the purse cannot save, a ship waiting, a storm ahead, a pledge the purse cannot keep), then what has its day (a hull the purse can pay
 * for, a patron's step about to slip), then what is merely on offer. Empty for a player who has never had a ship
 * (the guide to the first voyage speaks to them).
 */
export function nextUp(w: World): Nudge[] {
  if (w.player.launched <= 0) return [];
  const out: Nudge[] = [];
  const mine = ownShips(w);
  const gold = purse(w);
  const favor = Math.floor(w.player.favor + 1e-6);
  const shipName = (s: Ship) => L(s.name);

  // ships that cannot clear what they owe: the purse keeps them afloat while it can (crew.ts). If it cannot cover
  // them all, that is the loss of a ship coming; if it can, it is a strategy that does not pay.
  const red = mine.filter((s) => inTheRed(w, s));
  const lost = red.length > 0 && !purseCovers(w, red);
  const debt = (): Nudge => {
    // (robbed into it by pirates, and not told to go around them: the line says what has happened and which switch helps)
    const dogged = red.find((s) => hounded(w, s));
    if (dogged) return { kind: 'debt', tone: lost ? 'warn' : '', key: `next.debt${lost ? '.thin' : ''}.hound`, params: { ship: shipName(dogged), n: robbedLately(w, dogged), days: HOUND.days, rule: t('own.rule.shunDanger') }, ship: dogged.id };
    const f = firstAnd(red, shipName);
    return { kind: 'debt', tone: lost ? 'warn' : '', key: `next.debt${lost ? '.thin' : ''}${f.n ? '.more' : ''}`, params: { ship: f.name, n: f.n }, ship: red[0].id };
  };
  // a ship in a storm now with her hull badly hurt, and Favour enough to bless her: a matter of hours, so it is said first
  const canBless = (s: Ship) => !blessed(w, s) && canDeed(w, 'bless', s.id).ok;
  const battered = mine.filter((s) => batteredNow(w, s) && canBless(s));
  if (battered.length) {
    const f = firstAnd(battered, shipName);
    out.push({ kind: 'hurt', tone: 'warn', key: f.n ? 'next.hurt.more' : 'next.hurt', params: { ship: f.name, n: f.n, cost: DEEDS.bless.cost, deed: t('deed.bless') }, ship: battered[0].id });
  }

  if (lost) out.push(debt());

  // ships waiting in harbour for the player's word
  const waiting = mine.filter((s) => awaitsWord(s));
  if (waiting.length) {
    const f = firstAnd(waiting, shipName);
    out.push({ kind: 'await', tone: 'warn', key: f.n ? 'next.await.more' : 'next.await', params: { ship: f.name, n: f.n, port: portName(waiting[0].portId ?? '') }, ship: waiting[0].id });
  }

  // a storm a ship will meet, and Favour enough to bless the ship: the one moment a blessing is plainly worth giving
  // (a ship named above as badly hurt is not named again here)
  const stormy = mine.filter((s) => !battered.includes(s) && stormAhead(w, s) && canBless(s));
  if (stormy.length) {
    const f = firstAnd(stormy, shipName);
    out.push({ kind: 'storm', tone: 'warn', key: f.n ? 'next.storm.more' : 'next.storm', params: { ship: f.name, n: f.n, cost: DEEDS.bless.cost, deed: t('deed.bless') }, ship: stormy[0].id });
  }

  // a pledge to a harbour that the purse cannot keep (told when the step is lost already or about to be, as the harbour's own panel does)
  const ports = Object.values(w.ports).filter((p) => !!PORT[p.id]);
  const slipping = (id: string) => daysToFade(w.ports[id], OWN_FACTION) <= NEXT.fadeDays;
  const broken = ports.filter((p) => {
    const keep = patronPledge(p, OWN_FACTION);
    return keep > 0 && canSponsor(w, p.id).why === 'own.noGold' && (keep > patronStep(p, OWN_FACTION) || slipping(p.id));
  });
  if (broken.length) {
    const f = firstAnd(broken, (p) => portName(p.id));
    out.push({ kind: 'pledge', tone: 'warn', key: f.n ? 'next.pledge.more' : 'next.pledge', params: { port: f.name, n: f.n, pledge: t('own.pledge') }, port: broken[0].id });
  }

  if (!mine.length) {
    // no ship afloat: Favour launches a plain trader again, or the purse builds one — or there is a wait, and how long
    const cost = launchCost(w);
    const port = yardPort(w);
    if (favor >= cost.favor) out.push({ kind: 'afloat', tone: 'good', key: 'next.afloat', params: { favor: cost.favor }, port, yard: true });
    else if (gold >= cheapestHull(w)) out.push({ kind: 'afloat', tone: 'good', key: 'next.afloat.gold', params: { gold: fmt(cheapestHull(w)) }, port, yard: true });
    else {
      const days = Math.max(1, Math.ceil((cost.favor - w.player.favor) / FAVOR_DAILY));
      out.push({ kind: 'afloat', tone: '', key: days > 1 ? 'next.afloat.wait' : 'next.afloat.wait.one', params: { favor: cost.favor, days }, port, yard: true });
    }
  } else if (mine.length < OWN_MAX && gold >= cheapestHull(w)) {
    out.push({ kind: 'hull', tone: 'good', key: 'next.hull', params: { n: mine.length + 1, gold: fmt(cheapestHull(w)) }, port: yardPort(w), yard: true });
  }

  // a harbour of the player's own (a ship's home, one the fleet is patron of, a home of the flag's house) has burnt,
  // and a gift now would bring its people home sooner (calamity.ts). Said in the weeks the town is spoken of as
  // rebuilding and until the first gift: after that the player knows, and the harbour's own panel goes on saying it.
  const kin = new Set<string>(flagHouse(w) ? houseHomes(flagHouse(w)!) : []);
  const burnt = ports
    .filter((p) => reliefOpen(p) && rebuilding(w, p) && !reliefGifts(p) && canSponsor(w, p.id).ok)
    .map((p) => ({ p, ships: mine.filter((s) => s.homePortId === p.id) }))
    .filter((x) => x.ships.length > 0 || patronStep(x.p, OWN_FACTION) > 0 || kin.has(x.p.id))
    .sort((a, b) => b.ships.length - a.ships.length || a.p.id.localeCompare(b.p.id));
  if (burnt.length) {
    const b = burnt[0];
    const key = b.ships.length ? 'next.relief.home' : patronStep(b.p, OWN_FACTION) > 0 ? 'next.relief.patron' : 'next.relief.kin';
    out.push({ kind: 'relief', tone: '', key, params: { port: portName(b.p.id), ship: b.ships.length ? shipName(b.ships[0]) : '', sponsor: t('own.sponsor') }, port: b.p.id });
  }

  // a patron's step about to slip that one more gift would hold (a pledged step is the purse's own care)
  const fading = ports
    .filter((p) => patronStep(p, OWN_FACTION) > 0 && !patronPledge(p, OWN_FACTION) && slipping(p.id) && canSponsor(w, p.id).ok)
    .sort((a, b) => daysToFade(a, OWN_FACTION) - daysToFade(b, OWN_FACTION) || a.id.localeCompare(b.id));
  if (fading.length) {
    const f = firstAnd(fading, (p) => portName(p.id));
    const days = Math.max(1, daysToFade(fading[0], OWN_FACTION));
    out.push({ kind: 'patron', tone: '', key: f.n ? 'next.patron.more' : days > 1 ? 'next.patron' : 'next.patron.one', params: { port: f.name, n: f.n, step: t('patron.step.' + patronStep(fading[0], OWN_FACTION)), days }, port: fading[0].id });
  }

  // Favour that could be given now. Tidings first (they are what earns); the ship whose captain will next choose a
  // course soonest, and one that chooses for himself before one the player steers. A blessing is only pressed on
  // the player when Favour is about to brim over, every captain has been told the prices already, and no storm
  // line has offered one above.
  const brimming = w.player.favor + FAVOR_DAILY > w.player.favorMax;
  const soonest = (a: Ship, b: Ship) => Number(!a.own!.auto) - Number(!b.own!.auto) || courseLeft(a) - courseLeft(b);
  const untold = mine.filter((s) => !informed(w, s) && canDeed(w, 'whisper', s.id).ok).sort(soonest);
  if (untold.length) {
    const s = untold[0];
    out.push(brimming
      ? { kind: 'favor', tone: 'good', key: 'next.favor.full', params: { favor, max: w.player.favorMax, ship: shipName(s), deed: t('deed.whisper') }, ship: s.id }
      : { kind: 'favor', tone: 'good', key: 'next.favor', params: { favor, ship: shipName(s), cost: DEEDS.whisper.cost, days: BOON.tidings.days }, ship: s.id });
  } else if (brimming && !stormy.length && !battered.length) {
    const unblessed = mine.filter((s) => !blessed(w, s) && canDeed(w, 'bless', s.id).ok).sort(soonest);
    if (unblessed.length) out.push({ kind: 'favor', tone: 'good', key: 'next.favor.full', params: { favor, max: w.player.favorMax, ship: shipName(unblessed[0]), deed: t('deed.bless') }, ship: unblessed[0].id });
  }

  // three ships afloat under a house's flag: a fleet of the player's own can be founded — said for some days, not for ever
  if (foundingOpen(w) && w.t - foundOpenSince(w) < NEXT.foundDays * 24) out.push({ kind: 'found', tone: 'good', key: 'flag.next.found', params: { n: mine.length } });

  if (red.length && !lost) out.push(debt());
  return out;
}

/** the picture beside each kind of line */
const NUDGE_ICON: Record<NudgeKind, string> = {
  debt: ICON.coin, await: ICON.lantern, hurt: ICON.storm, storm: ICON.storm, afloat: ICON.ship, hull: ICON.ship, found: ICON.faction, favor: ICON.spark, pledge: ICON.port, relief: ICON.port, patron: ICON.port,
};

/**
 * The lines as buttons under a small heading: each is pressed as a whole and leads to where the thing is done
 * (app.ts: a ship's panel, a harbour's — its yard opened — or the page of the player's ships). `limit`: how many
 * lines at most; what is left over is said in one more line. With nothing to see to, one quiet line says so.
 * Empty for a player who has never had a ship.
 */
export function nextUpHtml(w: World, limit = Infinity): string {
  if (w.player.launched <= 0) return '';
  const all = nextUp(w);
  let out = `<h5 class="nx-h">${t('next.title')}</h5>`;
  if (!all.length) return out + `<p class="nx-none">${t('next.none')}</p>`;
  const shown = all.slice(0, limit);
  out += `<div class="nx">${shown.map((n) =>
    `<button class="nudge${n.tone ? ' ' + n.tone : ''}" data-nudge="${n.kind}"${n.ship ? ` data-ship="${esc(n.ship)}"` : ''}${n.port ? ` data-port="${esc(n.port)}"` : ''}${n.yard ? ' data-yard="1"' : ''}>${NUDGE_ICON[n.kind]}<span>${esc(t(n.key, n.params))}</span><i class="nx-go">→</i></button>`).join('')}</div>`;
  if (all.length > shown.length) out += `<p class="nx-more">${esc(t('next.more', { n: all.length - shown.length, open: t('away.open') }))}</p>`;
  return out;
}

/**
 * Beside the heading of the player's ships in the dock: how many things will cost the player if they are left (a
 * ship waiting, a storm ahead, a ship or a pledge the purse cannot keep) — a small amber figure that makes no
 * sound and opens nothing by itself (a press on the heading opens the page, where they are listed). What is merely
 * on offer (Favour to give, a hull to build) is not counted: the figure is there when something is amiss, and
 * gone when it is seen to.
 */
export function nextBadgeHtml(w: World): string {
  const n = nextUp(w).filter((x) => x.tone === 'warn').length;
  if (!n) return '';
  const say = esc(t('next.badge', { n }));
  return `<i class="fd-todo" title="${say}" aria-label="${say}">${n}</i>`;
}
