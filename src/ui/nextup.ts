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
import { OWN_FACTION, PORT } from '../sim/data';
import { OWN_MAX, awaitsWord, canLaunch, canSponsor, cheapestHull, inTheRed, launchCost, ownShips, purse } from '../sim/fleet';
import { flagHouse, houseHomes } from '../sim/flag';
import { daysToFade, patronPledge, patronStep } from '../sim/patron';
import { DEEDS, canDeed } from '../sim/player';
import { weatherAt } from '../sim/sailing';
import type { Ship, Vec2, World } from '../sim/types';
import { foundingOpen } from './flag';
import { ICON } from './icons';
import { L, esc, fmt, portName, t } from './i18n';

export type NudgeKind = 'debt' | 'await' | 'storm' | 'afloat' | 'hull' | 'found' | 'favor' | 'pledge' | 'patron';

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
  /** a storm does a ship harm where it is at least this strong (sim.ts: stormToll) */
  stormHarm: 0.3,
  /** a patron's step that slips within this many days is worth a word (the same days the harbour's own panel warns at) */
  fadeDays: 10,
  /** a purse below this cannot be counted on to bail a ship out (crew.ts: the least a bail-out comes to) */
  thinPurse: 450,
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
    if (weatherAt({ ...w, cells: then }, p).storm > NEXT.stormHarm) return true;
  }
  return false;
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
 * What is worth the player's look now, the most pressing first. Empty for a player who has never had a ship (the
 * guide to the first voyage speaks to them).
 */
export function nextUp(w: World): Nudge[] {
  if (w.player.launched <= 0) return [];
  const out: Nudge[] = [];
  const mine = ownShips(w);
  const gold = purse(w);
  const favor = Math.floor(w.player.favor + 1e-6);
  const shipName = (s: Ship) => L(s.name);

  // ships that cannot clear what they owe: the purse keeps them afloat while it can (crew.ts). With a thin purse
  // that is the loss of a ship coming; with a full one it is a strategy that does not pay.
  const red = mine.filter((s) => inTheRed(w, s));
  const thin = gold < NEXT.thinPurse;
  const debt = (): Nudge => {
    const f = firstAnd(red, shipName);
    return { kind: 'debt', tone: thin ? 'warn' : '', key: `next.debt${thin ? '.thin' : ''}${f.n ? '.more' : ''}`, params: { ship: f.name, n: f.n }, ship: red[0].id };
  };
  if (red.length && thin) out.push(debt());

  // ships waiting in harbour for the player's word
  const waiting = mine.filter((s) => awaitsWord(s));
  if (waiting.length) {
    const f = firstAnd(waiting, shipName);
    out.push({ kind: 'await', tone: 'warn', key: f.n ? 'next.await.more' : 'next.await', params: { ship: f.name, n: f.n, port: portName(waiting[0].portId ?? '') }, ship: waiting[0].id });
  }

  // a storm on a ship's course, and Favour enough to bless the ship: the one moment a blessing is plainly worth giving
  const stormy = mine.filter((s) => !blessed(w, s) && stormAhead(w, s) && canDeed(w, 'bless', s.id).ok);
  if (stormy.length) {
    const f = firstAnd(stormy, shipName);
    out.push({ kind: 'storm', tone: 'warn', key: f.n ? 'next.storm.more' : 'next.storm', params: { ship: f.name, n: f.n, cost: DEEDS.bless.cost, deed: t('deed.bless') }, ship: stormy[0].id });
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

  // three ships afloat under a house's flag: a fleet of the player's own can be founded
  if (foundingOpen(w)) out.push({ kind: 'found', tone: 'good', key: 'flag.next.found', params: { n: mine.length } });

  // Favour that could be given now. Tidings first (they are what earns); the ship whose captain will next choose a
  // course soonest, and one that chooses for himself before one the player steers. A blessing is only pressed on
  // the player when Favour is about to brim over and every captain has been told the prices already.
  const brimming = w.player.favor + FAVOR_DAILY > w.player.favorMax;
  const soonest = (a: Ship, b: Ship) => Number(!a.own!.auto) - Number(!b.own!.auto) || courseLeft(a) - courseLeft(b);
  const untold = mine.filter((s) => !informed(w, s) && canDeed(w, 'whisper', s.id).ok).sort(soonest);
  const unblessed = mine.filter((s) => !blessed(w, s) && canDeed(w, 'bless', s.id).ok && !stormy.includes(s)).sort(soonest);
  if (untold.length) {
    const s = untold[0];
    out.push(brimming
      ? { kind: 'favor', tone: 'good', key: 'next.favor.full', params: { favor, max: w.player.favorMax, ship: shipName(s), deed: t('deed.whisper') }, ship: s.id }
      : { kind: 'favor', tone: 'good', key: 'next.favor', params: { favor, ship: shipName(s), deed: t('deed.whisper'), cost: DEEDS.whisper.cost, days: BOON.tidings.days }, ship: s.id });
  } else if (brimming && unblessed.length && !stormy.length) {
    const s = unblessed[0];
    out.push({ kind: 'favor', tone: 'good', key: 'next.favor.full', params: { favor, max: w.player.favorMax, ship: shipName(s), deed: t('deed.bless') }, ship: s.id });
  }

  // harbours the fleet is a patron of: a pledge the purse cannot keep, and a step about to slip that one more gift would hold
  const ports = Object.values(w.ports).filter((p) => !!PORT[p.id]);
  const slipping = (id: string) => daysToFade(w.ports[id], OWN_FACTION) <= NEXT.fadeDays;
  const broken = ports.filter((p) => {
    const keep = patronPledge(p, OWN_FACTION);
    return keep > 0 && canSponsor(w, p.id).why === 'own.noGold' && (keep > patronStep(p, OWN_FACTION) || slipping(p.id));
  });
  if (broken.length) {
    const f = firstAnd(broken, (p) => portName(p.id));
    out.push({ kind: 'pledge', tone: 'warn', key: f.n ? 'next.pledge.more' : 'next.pledge', params: { port: f.name, n: f.n }, port: broken[0].id });
  }
  const fading = ports
    .filter((p) => patronStep(p, OWN_FACTION) > 0 && !patronPledge(p, OWN_FACTION) && slipping(p.id) && canSponsor(w, p.id).ok)
    .sort((a, b) => daysToFade(a, OWN_FACTION) - daysToFade(b, OWN_FACTION) || a.id.localeCompare(b.id));
  if (fading.length) {
    const f = firstAnd(fading, (p) => portName(p.id));
    const days = Math.max(1, daysToFade(fading[0], OWN_FACTION));
    out.push({ kind: 'patron', tone: '', key: f.n ? 'next.patron.more' : days > 1 ? 'next.patron' : 'next.patron.one', params: { port: f.name, n: f.n, step: t('patron.step.' + patronStep(fading[0], OWN_FACTION)), days }, port: fading[0].id });
  }

  if (red.length && !thin) out.push(debt());
  return out;
}

/** the picture beside each kind of line */
const NUDGE_ICON: Record<NudgeKind, string> = {
  debt: ICON.coin, await: ICON.lantern, storm: ICON.storm, afloat: ICON.ship, hull: ICON.ship, found: ICON.faction, favor: ICON.spark, pledge: ICON.port, patron: ICON.port,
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
 * Beside the heading of the player's ships in the dock: how many things are worth a look, as a small figure that
 * makes no sound and opens nothing by itself (a press on the heading opens the page, where they are listed).
 * Nothing when there is nothing — the figure goes when the things are seen to.
 */
export function nextBadgeHtml(w: World): string {
  const n = nextUp(w).length;
  return n ? `<i class="fd-todo" title="${esc(t('next.badge', { n }))}">${n}</i>` : '';
}
