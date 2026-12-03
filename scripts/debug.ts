import { stepWorld } from '../src/sim/sim';
import { createWorld, cargoUnits } from '../src/sim/world';
const w = createWorld();
const keys: Record<string, number> = {};
const states: Record<string, number> = {};
let fill = 0, fillN = 0;
const seen = new Map<string, number>();
for (let i = 0; i < 240 * 60; i++) {
  stepWorld(w, 0.1); w.fx.length = 0;
  for (const s of w.ships) if (s.alive && s.kind === 'merchant') {
    states[s.state] = (states[s.state] || 0) + 1;
    if (s.decision && seen.get(s.id) !== s.decision.t) {
      seen.set(s.id, s.decision.t);
      keys[s.decision.key] = (keys[s.decision.key] || 0) + 1;
      if (s.decision.key === 'goal.trade') { fill += cargoUnits(s) / s.capacity; fillN++; }
    }
  }
}
console.log(keys, states, 'avg fill', (fill / fillN).toFixed(2));
const poor = w.ships.filter((s) => s.alive && s.kind === 'merchant').sort((a, b) => a.gold - b.gold).slice(0, 3);
for (const s of poor) console.log(s.name.en, Math.round(s.gold), 'debt', s.debt, 'cap', s.capacity, s.merchant!.ledger.slice(0, 6).map((l) => `${l.from}>${l.to}:${l.profit}/${l.expected}`).join(' '), s.decision?.key);
