// Everything the player does to the world, as one list of plain commands going through one gate.
//
// The screen used to call twenty different functions (set a dial, launch a ship, sponsor a harbour ...). They are
// all still here and still do the work, but the screen now reaches them only through `issue(w, cmd)`. A command is
// plain JSON: it can be written down, sent over a wire, and played again. When a server keeps the world one day
// (docs/multiplayer-plan.md), this gate is where what a player sends arrives — so it trusts nothing:
//
//  - anything that is not a well-formed command is refused (`cmd.bad`) before it can touch the world;
//  - a refused command changes nothing at all (tests/command.test.ts compares the save letter for letter);
//  - `issue` never throws, whatever it is handed;
//  - a command changes only what is the player's own — ships, purse, flag (the functions behind it see to that:
//    fleet.ts `own`). The one exception is Favour, which is spent on the world by design: a deed may bless
//    another house's ship, curse a pirate or turn the wind over a water (player.ts);
//  - the same world given the same commands at the same hours, stepped by the same step, becomes the same world
//    (`replay`). The window steps by TICK too (pace.ts), so what is done there can be played again to the letter.
//
// Every command the world takes is written into the player's journal (`w.player.journal`, kept in the save) with
// the hour it was given at: a copy of the world from some earlier hour and the lines written since make, by `replay`,
// the world as it is now — journal and all (tests/journal.test.ts). That is the ground a game catching up on the
// hours it was shut, or a server, will stand on. A refused command is not written: it changed nothing.
//
// A new thing the player can do: write its function where it belongs (fleet.ts, flag.ts, player.ts), add a
// command for it here, and add the function's name to the list in tests/command.test.ts that keeps the screen from
// calling it directly.
import { DESIGNS } from './yard';
import { DEEDS, answerPetition, canDeed, doDeed, type DeedId, type PetitionResult } from './player';
import {
  DIALS, RULE_IDS, STRATEGIES, canLaunch, canOrderSail, canSponsor, cancelOrder, copyStrategy, launchOwn, orderHold, orderSail, renameCaptain, renameOwn,
  retireOwn, setAuto, setCaptainFace, setDial, setPledge, setRule, setStrategy, sponsor, type Pay,
} from './fleet';
import { canFound, canJoin, foundFleet, joinHouse, nameFleet } from './flag';
import { stepWorld, TICK } from './sim';
import type { DesignId, Journal, JournalLine, OwnDial, OwnPreset, OwnRules, World } from './types';

export type Command =
  // Favour
  | { do: 'deed'; deed: DeedId; target: string }
  | { do: 'petition'; id: number; choice: string }
  // ships
  | { do: 'launch'; port: string; pay: Pay; design?: DesignId; strategy?: OwnPreset }
  | { do: 'retire'; ship: string }
  // how a ship trades
  | { do: 'strategy'; ship: string; strategy: OwnPreset }
  | { do: 'dial'; ship: string; dial: OwnDial; value: number }
  | { do: 'rule'; ship: string; rule: keyof OwnRules; on: boolean }
  | { do: 'like'; ship: string; from: string }
  // orders
  | { do: 'auto'; ship: string; on: boolean }
  | { do: 'sail'; ship: string; port: string; load?: boolean }
  | { do: 'hold'; ship: string }
  | { do: 'cancel'; ship: string }
  // names and faces
  | { do: 'nameShip'; ship: string; name: string }
  | { do: 'nameCaptain'; ship: string; name: string }
  | { do: 'face'; ship: string; face: number | null }
  // the purse and the harbours
  | { do: 'sponsor'; port: string }
  | { do: 'pledge'; port: string; on: boolean }
  // flags
  | { do: 'join'; house: string }
  | { do: 'found'; name?: string }
  | { do: 'nameFleet'; name: string };

export type CommandKind = Command['do'];

/** what came of a command. `why` is a text key (the screen may say it); `ship` is the ship a launch made. */
export interface Outcome {
  ok: boolean;
  why?: string;
  ship?: string;
  petition?: PetitionResult;
}

/** not a command at all (wrong shape, unknown word): refused before anything is looked at */
export const BAD = 'cmd.bad';
/** a well-formed command the world would not take (not the player's ship, nothing to change, not now) */
export const REFUSED = 'cmd.refused';

const str = (v: unknown): v is string => typeof v === 'string' && v.length <= 200;
/** the name of a ship, harbour, water, storm or house. Never a word every object answers to ('constructor',
 *  '__proto__' ...): the tables behind are plain objects, and such a word would find something in any of them. */
const id = (v: unknown): v is string => str(v) && v.length <= 64 && !(v in Object.prototype);
const bool = (v: unknown): v is boolean => typeof v === 'boolean';
const has = (table: object, k: unknown): boolean => typeof k === 'string' && Object.hasOwn(table, k);
const done = (ok: boolean): Outcome => (ok ? { ok } : { ok, why: REFUSED });
const asked = (can: { ok: boolean; why?: string }, act: () => boolean): Outcome => (can.ok ? done(act()) : { ok: false, why: can.why ?? REFUSED });

/** every kind of command, with the check of its shape. (The rules of the game are checked by the functions behind.) */
const SHAPE: { [K in CommandKind]: (c: Record<string, unknown>) => boolean } = {
  deed: (c) => has(DEEDS, c.deed) && id(c.target),
  petition: (c) => Number.isInteger(c.id) && str(c.choice),
  launch: (c) => id(c.port) && (c.pay === 'favor' || c.pay === 'gold') && (c.design === undefined || has(DESIGNS, c.design)) && (c.strategy === undefined || has(STRATEGIES, c.strategy)),
  retire: (c) => id(c.ship),
  strategy: (c) => id(c.ship) && has(STRATEGIES, c.strategy),
  dial: (c) => id(c.ship) && DIALS.includes(c.dial as OwnDial) && typeof c.value === 'number' && Number.isFinite(c.value),
  rule: (c) => id(c.ship) && RULE_IDS.includes(c.rule as keyof OwnRules) && bool(c.on),
  like: (c) => id(c.ship) && id(c.from),
  auto: (c) => id(c.ship) && bool(c.on),
  sail: (c) => id(c.ship) && id(c.port) && (c.load === undefined || bool(c.load)),
  hold: (c) => id(c.ship),
  cancel: (c) => id(c.ship),
  nameShip: (c) => id(c.ship) && str(c.name),
  nameCaptain: (c) => id(c.ship) && str(c.name),
  face: (c) => id(c.ship) && (c.face === null || Number.isInteger(c.face)),
  sponsor: (c) => id(c.port),
  pledge: (c) => id(c.port) && bool(c.on),
  join: (c) => id(c.house),
  found: (c) => c.name === undefined || str(c.name),
  nameFleet: (c) => str(c.name),
};

export const COMMAND_KINDS = Object.keys(SHAPE) as CommandKind[];

/** what each kind of command is made of. Anything else handed in with it is dropped at the gate: it is neither
 *  carried out nor written down (a journal that kept whatever came along could be made to hold anything). */
const FIELDS: { [K in CommandKind]: string[] } = {
  deed: ['deed', 'target'], petition: ['id', 'choice'], launch: ['port', 'pay', 'design', 'strategy'], retire: ['ship'],
  strategy: ['ship', 'strategy'], dial: ['ship', 'dial', 'value'], rule: ['ship', 'rule', 'on'], like: ['ship', 'from'],
  auto: ['ship', 'on'], sail: ['ship', 'port', 'load'], hold: ['ship'], cancel: ['ship'],
  nameShip: ['ship', 'name'], nameCaptain: ['ship', 'name'], face: ['ship', 'face'],
  sponsor: ['port'], pledge: ['port', 'on'], join: ['house'], found: ['name'], nameFleet: ['name'],
};

/** a well-formed command with nothing in it but what its kind is made of */
function bare(c: Command): Command {
  const from = c as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = { do: c.do };
  for (const k of FIELDS[c.do]) if (from[k] !== undefined) out[k] = from[k];
  return out as unknown as Command;
}

/** is this a well-formed command? (Says nothing of whether the world will take it.) */
export function isCommand(cmd: unknown): cmd is Command {
  if (!cmd || typeof cmd !== 'object' || Array.isArray(cmd)) return false;
  const c = cmd as Record<string, unknown>;
  return has(SHAPE, c.do) && SHAPE[c.do as CommandKind](c);
}

function carry(w: World, c: Command): Outcome {
  switch (c.do) {
    case 'deed': return asked(canDeed(w, c.deed, c.target), () => doDeed(w, c.deed, c.target));
    case 'petition': {
      // (a petition already answered or withdrawn: nothing to do, nothing changed)
      if (!w.petitions.some((p) => p.id === c.id)) return { ok: false, why: 'pet.tooLate', petition: 'gone' };
      // (only an answer the petition itself offers; to decline is always open)
      const pet = w.petitions.find((p) => p.id === c.id)!;
      if (c.choice !== 'decline' && !pet.choices.some((x) => x.key === c.choice)) return { ok: false, why: REFUSED };
      const petition = answerPetition(w, c.id, c.choice);
      // too little Favour: the petition stays, the world is as it was. Anything else has answered it — also 'gone',
      // when the moment had passed (the storm blown out, the ship lost) and the petition was put away
      return petition === 'noFavor' ? { ok: false, why: 'deed.noFavor', petition } : { ok: true, petition };
    }
    case 'launch': {
      const can = canLaunch(w, c.port, c.pay, c.design);
      if (!can.ok) return { ok: false, why: can.why ?? REFUSED };
      const s = launchOwn(w, c.port, c.pay, c.strategy, c.design);
      return s ? { ok: true, ship: s.id } : { ok: false, why: REFUSED };
    }
    case 'retire': return done(retireOwn(w, c.ship));
    case 'strategy': return done(setStrategy(w, c.ship, c.strategy));
    case 'dial': return done(setDial(w, c.ship, c.dial, c.value));
    case 'rule': return done(setRule(w, c.ship, c.rule, c.on));
    case 'like': return done(copyStrategy(w, c.from, c.ship));
    case 'auto': return done(setAuto(w, c.ship, c.on));
    case 'sail': return asked(canOrderSail(w, c.ship, c.port), () => orderSail(w, c.ship, c.port, c.load ?? true));
    case 'hold': return done(orderHold(w, c.ship));
    case 'cancel': return done(cancelOrder(w, c.ship));
    case 'nameShip': return done(renameOwn(w, c.ship, c.name));
    case 'nameCaptain': return done(renameCaptain(w, c.ship, c.name));
    case 'face': return done(setCaptainFace(w, c.ship, c.face));
    case 'sponsor': return asked(canSponsor(w, c.port), () => sponsor(w, c.port));
    case 'pledge': return done(setPledge(w, c.port, c.on));
    case 'join': return asked(canJoin(w, c.house), () => joinHouse(w, c.house));
    case 'found': return asked(canFound(w), () => foundFleet(w, c.name ?? ''));
    case 'nameFleet': return done(nameFleet(w, c.name));
  }
}

/**
 * The one gate: carry out a command of the player's, or refuse it. Never throws; a refusal leaves the world as it
 * was. (Throws no dice of its own: what the functions behind it throw, they threw before.)
 */
export function issue(w: World, cmd: unknown): Outcome {
  // (read once, as plain data: what is checked is then exactly what is carried out, whatever was handed in)
  let plain: unknown;
  try {
    plain = JSON.parse(JSON.stringify(cmd));
  } catch {
    return { ok: false, why: BAD };
  }
  if (!isCommand(plain)) return { ok: false, why: BAD };
  const taken = bare(plain);
  const out = carry(w, taken);
  if (out.ok) note(w, taken, out);
  return out;
}

export const JOURNAL = {
  /** the most lines the journal keeps (the oldest are let go; `n` still counts them) */
  keep: 400,
};

/**
 * Write a command the world took into the player's journal (a refused one is never written: it changed nothing).
 * A dial turned again in the same hour — a slider dragged sends a command at every notch — takes the place of the
 * line before it: nothing happened in between, so the last word is all there is to tell, and one long drag does
 * not push a month of other doings out of the journal.
 */
function note(w: World, cmd: Command, out: Outcome): void {
  const j = w.player.journal;
  const last = j.lines[j.lines.length - 1];
  if (last && last.t === w.t && cmd.do === 'dial' && last.cmd.do === 'dial' && last.cmd.ship === cmd.ship && last.cmd.dial === cmd.dial) {
    last.cmd = cmd;
    last.i = j.n++;
    return;
  }
  const line: JournalLine = { t: w.t, cmd, i: j.n++ };
  if (out.ship !== undefined) line.ship = out.ship;
  j.lines.push(line);
  if (j.lines.length > JOURNAL.keep) {
    const gone = j.lines.splice(0, j.lines.length - JOURNAL.keep);
    j.lost = gone[gone.length - 1].i + 1;
  }
}

/**
 * The lines written since the journal stood at `n` commands (what `w.player.journal.n` read at that moment), or
 * null when some of them have already been let go — then what was done since cannot be told in full.
 */
export function journalSince(w: World, n: number): JournalLine[] | null {
  const j = w.player.journal;
  if (!Number.isInteger(n) || n < j.lost || n > j.n) return null;
  return j.lines.filter((l) => l.i >= n);
}

/**
 * A journal as read from a save, made sound: a save can be written by anybody, and what reads the journal (the
 * gate, the screen) must not meet a thing that is no journal. Lines that are no command at an hour are dropped;
 * if anything had to be dropped or mended, the journal says its beginning is lost (so nothing is replayed from it).
 */
export function soundJournal(j: unknown): Journal {
  const empty = (): Journal => ({ n: 0, lost: 0, lines: [] });
  if (!j || typeof j !== 'object') return empty();
  const from = j as Partial<Journal>;
  if (!Array.isArray(from.lines)) return empty();
  const whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
  const lines: JournalLine[] = [];
  let mended = !whole(from.n) || !whole(from.lost) || from.lines.length > JOURNAL.keep;
  let at = -1;
  for (const l of from.lines.slice(-JOURNAL.keep) as Partial<JournalLine>[]) {
    const ok = !!l && typeof l === 'object' && typeof l.t === 'number' && Number.isFinite(l.t) && whole(l.i) && l.i > at && isCommand(l.cmd) && (l.ship === undefined || id(l.ship));
    if (!ok) { mended = true; continue; }
    at = l.i!;
    const line: JournalLine = { t: l.t!, cmd: bare(l.cmd!), i: l.i! };
    if (l.ship !== undefined) line.ship = l.ship;
    lines.push(line);
  }
  let n = whole(from.n) ? from.n : 0;
  if (n <= at) { n = at + 1; mended = true; }
  let lost = whole(from.lost) ? Math.min(from.lost, n) : 0;
  if (lines.length && lost > lines[0].i) { lost = lines[0].i; mended = true; }
  // (what was mended cannot vouch for what came before now)
  if (mended) lost = n;
  return { n, lost, lines };
}

/** a command and the hour of the world it was given at */
export interface Stamped { t: number; cmd: Command }

/**
 * Run the world for some hours (a whole number of steps), giving it each command when its hour has come. The list
 * is read in order: a command stamped with an hour already past is given at once, and an entry that is no stamped
 * command is refused in its turn like any other junk. Returns what came of each that was given. With the same
 * world, the same list and the same step, the world that comes out is the same to the letter.
 */
export function replay(w: World, log: Stamped[], hours: number, dt = TICK): Outcome[] {
  const out: Outcome[] = [];
  let i = 0;
  const when = (e: unknown): number => {
    const t = e && typeof e === 'object' ? (e as Stamped).t : NaN;
    return typeof t === 'number' && Number.isFinite(t) ? t : -Infinity; // (junk is not waited for)
  };
  const due = () => { while (i < log.length && when(log[i]) <= w.t + 1e-9) out.push(issue(w, (log[i++] as Stamped | null)?.cmd)); };
  const n = Math.round(hours / dt);
  due();
  for (let k = 0; k < n; k++) {
    stepWorld(w, dt);
    w.fx.length = 0; // (nobody is watching: what the screen would have drawn is not kept)
    due();
  }
  return out;
}
