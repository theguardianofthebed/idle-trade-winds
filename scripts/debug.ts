// scratch: how much cargo must move per day for every harbour to be supplied?
import './tune';
import { GOOD_IDS, MARKET_PORTS } from '../src/sim/data';
import { CONS_BASE, PROD_BASE } from '../src/sim/economy';
import { advance } from '../src/sim/sim';
import { createWorld, cargoUnits } from '../src/sim/world';
let prod = 0, cons = 0, need = 0;
for (const g of GOOD_IDS) for (const p of MARKET_PORTS) {
  const a = PROD_BASE[p.id][g] ?? 0, c = CONS_BASE[p.id][g] ?? 0;
  prod += a; cons += c; need += Math.max(0, c - a);
}
console.log(`production ${prod.toFixed(0)}/day, consumption ${cons.toFixed(0)}/day, must travel ${need.toFixed(0)}/day`);
const w = createWorld();
advance(w, 24 * 60);
const ms = w.ships.filter((s) => s.alive && s.kind === 'merchant');
console.log('merchant capacity', ms.map((s) => s.capacity).join(','), 'sum', ms.reduce((a, s) => a + s.capacity, 0), 'speed', ms.map((s) => s.baseSpeed.toFixed(1)).join(','));
let units = 0, n = 0, laden = 0, docked = 0;
for (let i = 0; i < 240; i++) { advance(w, 1); for (const s of w.ships) if (s.alive && s.kind === 'merchant') { n++; if (s.state === 'docked') docked++; else if (cargoUnits(s) > 0) { laden++; units += cargoUnits(s) / s.capacity; } } }
console.log(`time docked ${(docked / n * 100).toFixed(0)}%, sailing laden ${(laden / n * 100).toFixed(0)}%, sailing empty ${((n - docked - laden) / n * 100).toFixed(0)}%, avg fill when laden ${(units / laden * 100).toFixed(0)}%`);
const d = w.stats.days.slice(-10);
console.log('trades/day', d.reduce((a, x) => a + x.trades, 0) / 10, 'value/day', d.reduce((a, x) => a + x.tradeValue, 0) / 10);
