// ---------------------------------------------------------------------------
// Small luck at sea. Now and then a merchant under way comes across something:
// drifting cargo, a bottle with news in it, castaways on a raft, whales.
// None of it changes a fortune; it is the sea being generous in passing.
// Restless captains (wander) keep a better lookout.
// ---------------------------------------------------------------------------
import { dayOf, emit, fx } from './chronicle';
import { note } from './daybook';
import { openPorts, waterAt } from './data';
import { chance, clamp, irange, pick, weighted } from './rng';
import { weatherAt } from './sailing';
import type { World } from './types';

/** chance per day at sea, for a captain of middling restlessness */
const FIND_RATE = 1 / 42;

/** once a day: who found something? */
export function dailyFinds(w: World) {
  for (const s of w.ships) {
    if (!s.alive || s.kind !== 'merchant' || !s.merchant || s.state !== 'sailing' || s.pursuerId) continue;
    const tr = s.captain.traits;
    if (!chance(w, FIND_RATE * (0.55 + tr.wander * 0.9))) continue;
    // nobody goes looking in a storm
    if (weatherAt(w, s.pos).storm > 0.3) continue;
    const water = waterAt(s.pos.x, s.pos.y);
    const mine = !!s.own;
    const weight = mine ? 2 : 1;
    const base = { ships: [s.id], waterId: water, factions: [s.factionId], pos: { ...s.pos } };
    const kind = weighted(w, [3, 3, s.crew < s.maxCrew ? 2 : 0.6, 2.4]);
    if (kind === 0) {
      // drifting cargo, lashed to a spar
      const gold = irange(w, 40, 150);
      s.gold += gold;
      s.stats.profit += gold;
      s.morale = clamp(s.morale + 0.03, 0, 1);
      note(w, s, 'finds');
      emit(w, { ...base, type: 'ev.find.flotsam', tag: 'trade', weight, data: { gold } });
      fx(w, { kind: 'coins', pos: { ...s.pos }, shipId: s.id, power: 0.5 });
    } else if (kind === 1) {
      // a bottle with a merchant's price list in it: true news of some harbour
      const ports = openPorts(w).filter((p) => p.kind !== 'haven' && p.id !== s.destPortId);
      if (!ports.length) continue;
      const port = pick(w, ports);
      s.merchant.prices[port.id] = { day: dayOf(w.t), p: { ...w.ports[port.id].price } };
      note(w, s, 'finds');
      emit(w, { ...base, type: 'ev.find.bottle', tag: 'trade', weight, portId: port.id, data: {} });
    } else if (kind === 2) {
      // castaways on a raft: one more pair of hands, and a crew that feels good about itself
      if (s.crew < s.maxCrew) s.crew++;
      s.morale = clamp(s.morale + 0.07, 0, 1);
      note(w, s, 'finds');
      emit(w, { ...base, type: 'ev.find.castaway', tag: 'crew', weight, data: {} });
    } else {
      // whales alongside: nothing gained but a good day
      s.morale = clamp(s.morale + 0.09, 0, 1);
      note(w, s, 'finds');
      emit(w, { ...base, type: 'ev.find.whales', tag: 'crew', weight, data: {} });
    }
  }
}
