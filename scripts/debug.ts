// scratch: how sensitive is the simulation to the step size?
import { stepWorld } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
for (const dt of [0.1, 0.096, 0.05, 0.02, 0.0067]) {
  const w = createWorld(20261203);
  const steps = Math.round((24 * 20) / dt);
  for (let i = 0; i < steps; i++) { stepWorld(w, dt); w.fx.length = 0; }
  const ev: Record<string, number> = {};
  for (const e of w.chronicle) ev[e.type] = (ev[e.type] ?? 0) + 1;
  console.log(`dt=${dt} day=${(w.t / 24).toFixed(1)} trades=${w.stats.totals.trades} raids=${w.stats.totals.raids} events=${w.chronicle.length} perDay=${w.stats.days.map((d) => d.trades).join(',')}`);
  console.log('   ', Object.entries(ev).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k.slice(3)}:${v}`).join(' '));
}
