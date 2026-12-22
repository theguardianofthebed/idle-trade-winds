// Nerve: what the 'bold' dial of the player's ships does (sim/nerve.ts) — how old a rumour a careful captain
// trusts, how thin a margin a bold one loads, how far off a pirate is made out — and the harbour
// master's word for a captain told to go around dangerous waters. Only the player's ships; the dial at 50 is the
// sea as it was. And the two figures a stretch of a ship's book keeps to tell one kind of trade from another: the
// most and the least a voyage made.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dayOf } from '../src/sim/chronicle';
import { GOOD, GOOD_IDS } from '../src/sim/data';
import { noteVoyage } from '../src/sim/daybook';
import { canOrderSail, orderSail, setDial, setRule, setStrategy } from '../src/sim/fleet';
import { CARGO, SHUN_RISK, believedPrice, merchantPlan, routeRisk, tradeOutlook } from '../src/sim/merchants';
import { portPathWaters } from '../src/sim/nav';
import { NERVE, NERVE_REST, dangerSeen, nerve, nerveTold, type NerveKey } from '../src/sim/nerve';
import { noticeRange, stepPirate } from '../src/sim/pirates';
import { visibility } from '../src/sim/sailing';
import { deserialize, serialize } from '../src/sim/save';
import { stretchSpans } from '../src/sim/shipbook';
import { advance } from '../src/sim/sim';
import { SAVE_VERSION, createWorld } from '../src/sim/world';
import type { Ship, World } from '../src/sim/types';
import { bindWorld, setLang } from '../src/ui/i18n';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { scoreHtml } from '../src/ui/shipbook';
import { grantShip } from '../scripts/grant';

const KEYS = Object.keys(NERVE) as NerveKey[];
function sea(seed = 5): { w: World; mine: Ship; other: Ship } {
  const w = createWorld(seed);
  advance(w, 24 * 2);
  const mine = grantShip(w, 'auremar', 'steady')!;
  for (const d of ['bold', 'greed', 'honor', 'wander'] as const) setDial(w, mine.id, d, 0.5);
  setRule(w, mine.id, 'shunDanger', false);
  const other = w.ships.find((s) => s.alive && s.kind === 'merchant' && !s.own)!;
  return { w, mine, other };
}
const bold = (w: World, s: Ship, v: number) => { if (s.own) setDial(w, s.id, 'bold', v); else s.captain.traits.bold = v; };
/** try something with all of NERVE's figures at the middle but one (so that one rule is seen by itself) */
function only<T>(key: NerveKey, f: () => T): T {
  const kept = JSON.parse(JSON.stringify(NERVE)) as Record<NerveKey, number[]>;
  const open = NERVE as unknown as Record<NerveKey, number[]>;
  for (const k of KEYS) if (k !== key) open[k] = [1, 1, 1];
  try { return f(); } finally { Object.assign(open, kept); }
}
const read = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

describe('nerve: the dial', () => {
  it('at 50 it is the sea as it was: every figure’s middle is 1, and the ends differ from it', () => {
    for (const k of KEYS) {
      expect(NERVE[k][1], k).toBe(1);
      expect((NERVE[k][0] as number) !== 1 || (NERVE[k][2] as number) !== 1, k).toBe(true);
    }
    const { w, mine } = sea();
    for (const k of KEYS) expect(nerve(mine, k), k).toBe(1);
    expect(nerveTold(mine)).toBe(null);
    bold(w, mine, 0);
    for (const k of KEYS) expect(nerve(mine, k), k).toBe(NERVE[k][0]);
    bold(w, mine, 1);
    for (const k of KEYS) expect(nerve(mine, k), k).toBe(NERVE[k][2]);
  });

  it('moves steadily from one end to the other, and a little off the middle already tells', () => {
    const { w, mine } = sea();
    for (const k of KEYS) {
      let last = NaN;
      const rising = NERVE[k][2] >= NERVE[k][0];
      for (let v = 0; v <= 100; v += 5) {
        bold(w, mine, v / 100);
        const x = nerve(mine, k);
        if (!Number.isNaN(last)) expect(rising ? x >= last - 1e-12 : x <= last + 1e-12, `${k} at ${v}`).toBe(true);
        last = x;
      }
    }
    // ('steady' stands at 30 and 'daring' at 88: both must be well on their way to their end of the dial)
    setStrategy(w, mine.id, 'steady');
    expect((nerve(mine, 'lookout') - 1) / (NERVE.lookout[0] - 1)).toBeGreaterThan(0.55);
    expect(nerveTold(mine)).toBe('low');
    setStrategy(w, mine.id, 'daring');
    expect((nerve(mine, 'margin') - 1) / (NERVE.margin[2] - 1)).toBeGreaterThan(0.8);
    expect(nerveTold(mine)).toBe('high');
  });

  it('rests about the middle: from 40 to 60 it changes nothing and nothing is said — beyond, it acts and the captain says so', () => {
    const { w, mine } = sea();
    for (const v of [0.5 - NERVE_REST, 0.45, 0.5, 0.55, 0.5 + NERVE_REST]) {
      bold(w, mine, v);
      for (const k of KEYS) expect(nerve(mine, k), `${k} at ${v}`).toBe(1);
      expect(nerveTold(mine), `at ${v}`).toBe(null);
    }
    for (const [v, side] of [[0.38, 'low'], [0.62, 'high']] as const) {
      bold(w, mine, v);
      expect(nerveTold(mine)).toBe(side);
      expect(KEYS.some((k) => nerve(mine, k) !== 1), `at ${v}`).toBe(true);
    }
    // the two ready-made settings that stand near the middle trade as they always did
    for (const preset of ['pathfinder', 'provider'] as const) {
      setStrategy(w, mine.id, preset);
      for (const k of KEYS) expect(nerve(mine, k), `${preset} ${k}`).toBe(1);
      expect(nerveTold(mine), preset).toBe(null);
    }
  });

  it('is the player’s ships’ alone: any other captain goes by the middle, however bold or timid', () => {
    const { w, other } = sea();
    for (const v of [0, 0.2, 0.5, 0.9, 1]) {
      bold(w, other, v);
      for (const k of KEYS) expect(nerve(other, k), `${k} at ${v}`).toBe(1);
      expect(nerveTold(other)).toBe(null);
      expect(dangerSeen(w, other, 'ashen', 0.07)).toBe(0.07);
    }
  });

  it('what the dial does is said in nerve.ts alone: no other file of the simulation names its figures', () => {
    const dir = 'src/sim';
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts') && x !== 'nerve.ts')) {
      expect(readFileSync(join(dir, f), 'utf8'), f).not.toMatch(/\bNERVE\b/);
    }
    // …and nerve.ts throws no dice and keeps nothing
    const src = readFileSync(join(dir, 'nerve.ts'), 'utf8');
    expect(src).not.toMatch(/rand\(|chance\(|gauss\(|Math\.random|Date\b/);
    // the places it is asked: a captain's reckoning, and the chase
    expect(readFileSync(join(dir, 'merchants.ts'), 'utf8')).toMatch(/nerve\(s, 'trust'\)[\s\S]*CARGO\.margin \* nerve\(s, 'margin'\)/);
    expect(readFileSync(join(dir, 'pirates.ts'), 'utf8')).toMatch(/nerve\(t, 'lookout'\)/);
  });
});

describe('nerve: what a careful and a bold captain do differently', () => {
  it('old talk: a careful captain takes it for little (a bold one as anyone does) — and news of the day is believed alike', () => {
    const { w, mine, other } = sea();
    const g = GOOD_IDS[0];
    const base = GOOD[g].basePrice;
    const told = (s: Ship, age: number) => {
      s.merchant!.prices['corran'] = { day: dayOf(w.t) - age, p: { [g]: base * 2 } };
      return believedPrice(w, s, 'corran', g).p;
    };
    bold(w, mine, 0.5);
    const mid = told(mine, 6);
    expect(mid).toBeCloseTo(base + base * Math.exp(-6 / 9), 9);
    bold(w, mine, 0);
    const careful = told(mine, 6);
    bold(w, mine, 1);
    const daring = told(mine, 6);
    expect(careful).toBeLessThan(mid - base * 0.2);
    expect(careful).toBeCloseTo(base + base * Math.exp(-6 / (9 * NERVE.trust[0])), 9);
    // a bold captain trusts old talk as anyone does, and no longer: measured (charcheck, forty seas), trusting it
    // two or three times as long cost a 'daring' ship a tenth of what it brought the purse and paid it nothing
    expect(NERVE.trust[2]).toBe(1);
    expect(daring).toBeCloseTo(mid, 9);
    // (fresh news needs no trust)
    for (const v of [0, 1]) { bold(w, mine, v); expect(told(mine, 0)).toBeCloseTo(base * 2, 9); }
    // another house's captain: the usual nine days, whatever his temper
    for (const v of [0, 1]) { bold(w, other, v); expect(told(other, 6)).toBeCloseTo(mid, 9); }
    // …and a captain who has been told the prices knows them as they are
    bold(w, mine, 0);
    mine.insightUntil = w.t + 24;
    expect(believedPrice(w, mine, 'corran', g).p).toBe(w.ports['corran'].price[g]);
  });

  it('thin margins: a bold captain loads crates the others leave on the quay, and never fewer', () => {
    let more = 0;
    for (const seed of [5, 7]) {
      const { w, mine } = sea(seed);
      advance(w, 24 * 6);
      for (let i = 0; i < 400 && !(mine.state === 'docked'); i++) advance(w, 0.5);
      expect(mine.state).toBe('docked');
      const loads = (v: number) => only('margin', () => { bold(w, mine, v); return tradeOutlook(w, mine); });
      const mid = loads(0.5), careful = loads(0), daring = loads(1);
      for (const o of mid) {
        const d = daring.find((x) => x.port === o.port)!;
        const c = careful.find((x) => x.port === o.port)!;
        expect(d.qty, o.port).toBeGreaterThanOrEqual(o.qty);
        expect(c.qty, o.port).toBe(o.qty); // (the careful end asks the usual margin)
        if (d.qty > o.qty) more++;
      }
    }
    expect(more).toBeGreaterThan(0);
    expect(CARGO.margin * NERVE.margin[2]).toBeLessThanOrEqual(CARGO.margin * 0.75);
  });

  it('the lookout: a careful captain makes out a pirate from twice as far; nobody else’s eyes are changed', () => {
    const { w, mine, other } = sea();
    bold(w, mine, 0.5);
    const mid = noticeRange(mine, 0.8);
    expect(mid).toBeCloseTo(95 * (0.35 + 0.65 * 0.8) * (0.7 + 0.6 * mine.captain.traits.cunning), 9);
    bold(w, mine, 0);
    expect(noticeRange(mine, 0.8)).toBeCloseTo(mid * NERVE.lookout[0], 9);
    expect(NERVE.lookout[0]).toBeGreaterThanOrEqual(1.5);
    bold(w, mine, 1);
    expect(noticeRange(mine, 0.8)).toBeCloseTo(mid * NERVE.lookout[2], 9);
    const theirs = (v: number) => { bold(w, other, v); return noticeRange(other, 0.8); };
    expect(theirs(0)).toBe(theirs(1));
  });

  it('the lookout counts in the chase itself: a pirate closing in is seen by a careful captain where another would still sail on', () => {
    const chased = (v: number) => {
      const { w, mine } = sea();
      for (let i = 0; i < 2000 && !(mine.state === 'sailing' && mine.merchant!.trip); i++) advance(w, 0.5);
      expect(mine.state).toBe('sailing');
      bold(w, mine, v);
      w.cells = [];
      const pirate = w.ships.find((s) => s.alive && s.kind === 'pirate')!;
      pirate.state = 'hunting';
      pirate.targetShipId = mine.id;
      pirate.phaseT = w.t;
      // half as far again as an ordinary captain would make her out
      const vis = visibility(w, mine.pos);
      const usual = 95 * (0.35 + 0.65 * vis) * (0.7 + 0.6 * mine.captain.traits.cunning);
      pirate.pos = { x: mine.pos.x + usual * 1.5, y: mine.pos.y };
      // (the pirate's own eyes are where she lies: the same light for both in clear weather)
      expect(visibility(w, pirate.pos)).toBeCloseTo(vis, 9);
      mine.pursuerId = null;
      stepPirate(w, pirate, 0.1);
      return mine.pursuerId === pirate.id;
    };
    expect(chased(0.5)).toBe(false);
    expect(chased(1)).toBe(false);
    expect(chased(0)).toBe(true);
  });

  it('the harbour master’s word: a ship told to go around dangerous waters knows of raids its captain has not heard of', () => {
    const { w, mine, other } = sea();
    const [from, to] = ['auremar', 'corran'];
    const waters = Object.keys(portPathWaters(from, to));
    expect(waters.length).toBeGreaterThan(0);
    for (const wid in mine.merchant!.danger) mine.merchant!.danger[wid] = 0.05;
    for (const wid in other.merchant!.danger) other.merchant!.danger[wid] = 0.05;
    const calm = routeRisk(w, mine, from, to).p;
    for (const wid of waters) w.waters[wid].danger = 0.9; // raids, of which no captain has heard yet
    expect(routeRisk(w, mine, from, to).p).toBe(calm); // (the switch is off: hearsay only)
    setRule(w, mine.id, 'shunDanger', true);
    const warned = routeRisk(w, mine, from, to);
    expect(warned.p).toBeGreaterThan(calm + 0.2);
    expect(waters).toContain(warned.worst);
    expect(dangerSeen(w, mine, waters[0], 0.05)).toBe(0.9);
    // what the captain has heard himself still counts where it is the worse of the two
    expect(dangerSeen(w, mine, waters[0], 0.95)).toBe(0.95);
    // the list of harbours in the ship's panel shows the same figure the captain goes by
    mine.state = 'docked'; mine.portId = from;
    expect(tradeOutlook(w, mine).find((o) => o.port === to)!.risk).toBe(warned.p);
    // another house's captain asks nobody
    expect(routeRisk(w, other, from, to).p).toBeCloseTo(calm, 9);
  });

  it('…and does not take the road: the harbour the captain would have made for is left aside when its waters have been raided', () => {
    let tried = 0;
    for (const seed of [5, 7, 11, 13]) {
      const { w, mine } = sea(seed);
      advance(w, 24 * 5);
      for (let i = 0; i < 800 && !(mine.state === 'docked' && w.t >= mine.busyUntil - 0.2); i++) advance(w, 0.1);
      if (mine.state !== 'docked') continue;
      w.cells = [];
      mine.busyUntil = w.t;
      for (const wid in mine.merchant!.danger) mine.merchant!.danger[wid] = 0.03;
      for (const wid in w.waters) w.waters[wid].danger = 0;
      const here = mine.portId!;
      // where would the captain go, left to hearsay? (the same dice, on a copy of the sea)
      const asItWas = serialize(w);
      const copy = deserialize(asItWas)!;
      const twin = copy.ships.find((s) => s.id === mine.id)!;
      merchantPlan(copy, twin);
      const wanted = twin.destPortId;
      if (!wanted) continue;
      // raids on that road, of which the captain has heard nothing
      for (const wid of Object.keys(portPathWaters(here, wanted))) w.waters[wid].danger = 1;
      setRule(w, mine.id, 'shunDanger', true);
      expect(routeRisk(w, mine, here, wanted).p).toBeGreaterThan(SHUN_RISK);
      const safer = tradeOutlook(w, mine).some((o) => o.port !== wanted && o.risk <= SHUN_RISK);
      if (!safer) continue;
      tried++;
      merchantPlan(w, mine);
      expect(mine.destPortId, `seed ${seed}`).not.toBe(wanted);
      // with the switch off the same captain on the same sea sails as hearsay has it
      const off = deserialize(asItWas)!;
      for (const wid of Object.keys(portPathWaters(here, wanted))) off.waters[wid].danger = 1;
      const plain = off.ships.find((s) => s.id === mine.id)!;
      merchantPlan(off, plain);
      expect(plain.destPortId, `seed ${seed}`).toBe(wanted);
    }
    expect(tried).toBeGreaterThan(0);
  });

  it('a captain says so when the dial had a hand in the cargo — and only a captain of the player’s', () => {
    const { w, mine, other } = sea(7);
    const said = (s: Ship) => (s.decision?.reasons ?? []).map((r) => r.key);
    const chosen = (s: Ship, key: string, daysMax = 60) => {
      for (let h = 0; h < daysMax * 24; h++) {
        advance(w, 1);
        if (s.decision?.key === 'goal.trade' && said(s).includes(key)) return true;
      }
      return false;
    };
    setStrategy(w, mine.id, 'daring');
    expect(chosen(mine, 'why.stakeHigh')).toBe(true);
    setStrategy(w, mine.id, 'steady');
    expect(chosen(mine, 'why.stakeLow')).toBe(true);
    bold(w, mine, 0.5);
    other.captain.traits.bold = 1;
    for (let h = 0; h < 30 * 24; h++) {
      advance(w, 1);
      for (const s of [mine, other]) if (s.alive && s.decision && s.decision.t > w.t - 1) expect(said(s).some((k) => k.startsWith('why.stake')), s.id).toBe(false);
    }
    for (const lang of [ko, en]) for (const k of ['why.stakeHigh', 'why.stakeLow']) expect(lang[k]).toBeTruthy();
  });

  it('says it last, never in place of a reason of the choice itself, and not of a cargo chosen with the prices told', () => {
    const { w, mine } = sea(7);
    setStrategy(w, mine.id, 'steady');
    let seen = 0;
    for (let h = 0; h < 40 * 24; h++) {
      advance(w, 1);
      const d = mine.decision;
      if (!d || d.key !== 'goal.trade' || d.t <= w.t - 1) continue;
      const keys = d.reasons.map((r) => r.key);
      const at = keys.findIndex((k) => k.startsWith('why.stake'));
      if (at >= 0) { seen++; expect(at).toBe(keys.length - 1); }
      expect(keys.length).toBeLessThanOrEqual(6);
    }
    expect(seen).toBeGreaterThan(3);
    // told the prices, a careful captain has no talk left to doubt: the dial does nothing to his cargo, and he says nothing of it
    for (let h = 0; h < 30 * 24; h++) {
      mine.insightUntil = w.t + 48;
      advance(w, 1);
      const d = mine.decision;
      if (d && d.key === 'goal.trade' && d.t > w.t - 1) expect(d.reasons.some((r) => r.key.startsWith('why.stake'))).toBe(false);
    }
    // a bold one loads the thin crates all the same, prices told or not — and says so (the dial is never at work in silence)
    setStrategy(w, mine.id, 'daring');
    let bold = 0, trades = 0;
    for (let h = 0; h < 40 * 24; h++) {
      mine.insightUntil = w.t + 48;
      advance(w, 1);
      const d = mine.decision;
      if (!d || d.key !== 'goal.trade' || d.t <= w.t - 1) continue;
      trades++;
      const keys = d.reasons.map((r) => r.key);
      expect(keys).not.toContain('why.stakeLow');
      // (the reasons are cut at six: with the prices told there is one more to say, and the stake may fall off the end)
      if (keys.includes('why.stakeHigh')) { bold++; expect(keys[keys.length - 1]).toBe('why.stakeHigh'); }
      else expect(keys.length).toBe(6);
    }
    expect(trades).toBeGreaterThan(5);
    expect(bold).toBeGreaterThan(3);
  });

  it('a voyage to a harbour the player named: the cargo for it is the captain’s, and he says how he stakes there too', () => {
    for (const [strategy, key] of [['daring', 'why.stakeHigh'], ['steady', 'why.stakeLow']] as const) {
      const { w, mine } = sea(7);
      setStrategy(w, mine.id, strategy);
      let loaded = 0;
      for (let h = 0; h < 60 * 24 && loaded < 4; h++) {
        advance(w, 1);
        if (mine.state !== 'docked' || mine.own!.order) continue;
        const to = ['auremar', 'tidewick', 'corran', 'saffron'].find((id) => id !== mine.portId && canOrderSail(w, mine.id, id).ok);
        if (!to || !orderSail(w, mine.id, to, true)) continue;
        for (let k = 0; k < 24 && mine.decision?.key !== 'goal.order'; k++) advance(w, 0.5);
        const d = mine.decision!;
        if (d.key !== 'goal.order' || !d.params.good) continue;
        loaded++;
        expect(d.reasons.map((r) => r.key), strategy).toContain(key);
      }
      expect(loaded, strategy).toBeGreaterThan(1);
    }
  });

  it('no setting of the dial lays a ship up: at either end the ships keep trading', () => {
    for (const v of [0, 1]) {
      const { w, mine } = sea(11);
      bold(w, mine, v);
      setRule(w, mine.id, 'shunDanger', v === 0);
      advance(w, 24 * 60);
      expect(mine.alive, `bold ${v}`).toBe(true);
      expect(mine.own!.tally.voyages, `bold ${v}`).toBeGreaterThan(12);
    }
  });
});

describe('the ship’s book: the most and the least a voyage made', () => {
  const afloat = (seed = 5) => { const x = sea(seed); return x; };

  it('each stretch remembers its best and its worst voyage; those the player ordered are left out', () => {
    const { w, mine } = afloat();
    expect(stretchSpans(w, mine)[0].best).toBe(null);
    expect(stretchSpans(w, mine)[0].worst).toBe(null);
    noteVoyage(w, mine, 300);
    noteVoyage(w, mine, -120);
    noteVoyage(w, mine, 80);
    noteVoyage(w, mine, 5000, true); // a harbour the player named
    noteVoyage(w, mine, -5000, true);
    const [sp] = stretchSpans(w, mine);
    expect(sp.best).toBe(300);
    expect(sp.worst).toBe(-120);
    expect(sp.tally.voyages).toBe(5);
  });

  it('a voyage under way when the strategy is changed counts to the old stretch; the new one begins with nothing', () => {
    const { w, mine } = afloat();
    // (a voyage with a cargo aboard, after at least one has ended: a passage in ballast is no voyage to count)
    for (let i = 0; i < 4000 && !(mine.own!.tally.voyages > 0 && (mine.merchant!.trip?.spent ?? 0) > 0 && mine.state === 'sailing'); i++) advance(w, 0.5);
    expect(mine.merchant!.trip?.spent).toBeGreaterThan(0);
    const before = mine.own!.tally.voyages;
    setStrategy(w, mine.id, 'daring'); // (waits for the voyage to end)
    for (let i = 0; i < 4000 && mine.own!.tally.voyages === before; i++) advance(w, 0.1);
    const spans = stretchSpans(w, mine);
    expect(spans.length).toBe(2);
    expect(spans[0].tally.voyages).toBe(before + 1);
    expect(spans[0].best).not.toBe(null);
    expect(spans[1].tally.voyages).toBe(0);
    expect(spans[1].best).toBe(null);
    expect(spans[1].worst).toBe(null);
    // the voyage that ends while a change waits is the old setting's doing: it is that stretch's to remember
    {
      const { w: w3, mine: m3 } = afloat(7);
      for (let i = 0; i < 4000 && !(m3.own!.tally.voyages > 0 && (m3.merchant!.trip?.spent ?? 0) > 0 && m3.state === 'sailing'); i++) advance(w3, 0.5);
      setStrategy(w3, m3.id, 'daring');
      expect(m3.own!.turned).toBeGreaterThan(0);
      noteVoyage(w3, m3, 98765);
      expect(stretchSpans(w3, m3)[0].best).toBe(98765);
    }
    // a setting given up before any voyage ended under it leaves no best or worst behind either
    setStrategy(w, mine.id, 'provider');
    const again = stretchSpans(w, mine);
    expect(again[again.length - 1].best).toBe(null);
  });

  it('keeps them through a save, and an older world’s stretches that already hold voyages show none (they are not made up)', () => {
    const { w, mine } = afloat();
    noteVoyage(w, mine, 210);
    noteVoyage(w, mine, -40);
    const back = deserialize(serialize(w))!;
    expect(back.version).toBe(SAVE_VERSION);
    const again = back.ships.find((s) => s.id === mine.id)!;
    expect(stretchSpans(back, again)[0].best).toBe(210);
    expect(stretchSpans(back, again)[0].worst).toBe(-40);

    // the save format before these figures: 13
    const old = JSON.parse(serialize(w)) as World;
    old.version = 13;
    for (const s of old.ships) for (const st of s.own?.stretches ?? []) { delete st.best; delete st.worst; }
    const fresh = grantShipIn(old);
    const up = deserialize(JSON.stringify(old))!;
    expect(up.version).toBe(SAVE_VERSION);
    const seen = up.ships.find((s) => s.id === mine.id)!;
    expect(seen.own!.stretches[0].blind).toBe(true);
    // what those voyages made is not made up: nothing yet, and marked as telling of the later voyages only
    expect(stretchSpans(up, seen)[0]).toMatchObject({ best: null, worst: null, partial: true });
    noteVoyage(up, seen, 900);
    expect(stretchSpans(up, seen)[0]).toMatchObject({ best: 900, worst: 900, partial: true });
    setLang('ko'); bindWorld(up);
    expect(read(scoreHtml(up, seen))).toContain(read(ko['sb.partial.short']));
    // (…and never "none lost money" of a stretch whose earlier voyages are unknown)
    expect(read(scoreHtml(up, seen))).not.toContain(ko['sb.none.loss']);
    // a ship of that world with no voyage ended yet begins to keep them at once
    const young = up.ships.find((s) => s.id === fresh)!;
    expect(young.own!.stretches[0].blind).toBeUndefined();
    noteVoyage(up, young, 55);
    expect(stretchSpans(up, young)[0]).toMatchObject({ best: 55, partial: false });
    expect(read(scoreHtml(up, young))).not.toContain(read(ko['sb.partial.short']));
    // and once the old ship's strategy is changed, its new stretch keeps them
    setStrategy(up, seen.id, 'daring');
    noteVoyage(up, seen, 70);
    const spans = stretchSpans(up, seen);
    expect(spans[spans.length - 1]).toMatchObject({ best: 70, partial: false });
    expect(spans[0]).toMatchObject({ best: 900, partial: true });
    // the two laid side by side: the report says what the older column does and does not cover
    for (const p of [10, 20, 30, 40, 50, 60, 70]) noteVoyage(up, seen, p);
    expect(read(scoreHtml(up, seen))).toContain(read(ko['sb.partial']));
  });

  it('the strategy’s report lays them side by side, in both languages, and says "none" rather than a nought', () => {
    const { w, mine } = afloat();
    for (const p of [400, 260, -310, 90, 120, 75, 60, 210]) noteVoyage(w, mine, p);
    setStrategy(w, mine.id, 'steady');
    for (const p of [140, 160, 90, 110, 130, 150, 120, 100]) noteVoyage(w, mine, p);
    mine.own!.tally.robbed += 0; // (nobody was robbed: no row for it)
    for (const lang of ['en', 'ko'] as const) {
      setLang(lang); bindWorld(w);
      const html = scoreHtml(w, mine);
      const text = read(html);
      expect(text).not.toMatch(/\{\w+\}|sb\.[a-z]+[.\w]*/);
      expect(text).toContain(lang === 'en' ? 'Best voyage' : '가장 크게 남긴 항해');
      expect(text).toContain(lang === 'en' ? 'Worst voyage' : '가장 크게 잃은 항해');
      expect(text).toMatch(/\+400/);
      expect(text).toMatch(/−310/);
      expect(text).toMatch(/\+160/);
      expect(text).toContain(read((lang === 'en' ? en : ko)['sb.none.loss']));
      expect(text).not.toContain(read((lang === 'en' ? en : ko)['sb.partial']));
      expect(text).not.toContain(lang === 'en' ? 'Taken by pirates' : '해적에게 빼앗긴 것');
    }
    // robbed on one side: the row appears, with a dash where nothing was taken
    mine.own!.tally.robbed += 640;
    setLang('en'); bindWorld(w);
    const text = read(scoreHtml(w, mine));
    expect(text).toMatch(/Taken by pirates\s+—\s+640/);
    // a ship with one stretch only says its best and worst in a line
    const { w: w2, mine: m2 } = afloat(7);
    noteVoyage(w2, m2, 333);
    noteVoyage(w2, m2, -44);
    setLang('en'); bindWorld(w2);
    const one = read(scoreHtml(w2, m2));
    expect(one).toMatch(/Best voyage\s+\+333/);
    expect(one).toMatch(/Worst voyage\s+−44/);
    // "none" is only said where the count of all the voyages bears it out
    const { w: w4, mine: m4 } = afloat(11);
    noteVoyage(w4, m4, -50);
    noteVoyage(w4, m4, -20);
    setLang('en'); bindWorld(w4);
    expect(read(scoreHtml(w4, m4))).toMatch(new RegExp(`Best voyage\\s+${en['sb.none']}`)); // (right after its heading, the short word)
    expect(read(scoreHtml(w4, m4))).toMatch(/Worst voyage\s+−50/);
    const { w: w5, mine: m5 } = afloat(13);
    noteVoyage(w5, m5, 100);
    noteVoyage(w5, m5, -900, true); // the one loss was on a voyage the player ordered: left out of best and worst
    setLang('en'); bindWorld(w5);
    const mixed = read(scoreHtml(w5, m5));
    expect(mixed).toMatch(/Best voyage\s+\+100/);
    expect(mixed).not.toContain(en['sb.none.loss']);
    expect(mixed).toMatch(/Worst voyage\s+—/);
    void orderSail;
  });
});

/** put one more ship of the player's into a world given as plain data (as an older game would have written it) */
function grantShipIn(old: World): string {
  const s = grantShip(old, 'tidewick', 'steady')!;
  for (const st of s.own!.stretches) { delete st.best; delete st.worst; }
  return s.id;
}
