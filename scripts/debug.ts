import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import { PORT } from '../src/sim/data';
const w = createWorld();
advance(w, 24 * 6);
for (const s of w.ships.filter((x) => x.kind === 'merchant')) {
  const d = s.destPortId ? Math.round(Math.hypot(PORT[s.destPortId].dock.x - s.pos.x, PORT[s.destPortId].dock.y - s.pos.y)) : -1;
  console.log(s.name.en.padEnd(24), s.state.padEnd(8), 'at', s.portId ?? '-', '->', s.destPortId ?? '-', 'distLeft', d, 'pathIdx', s.pathIdx, '/', s.path.length, 'spd', s.speed.toFixed(1), 'gold', Math.round(s.gold), s.decision?.key, 'pos', Math.round(s.pos.x), Math.round(s.pos.y), 'hd', s.heading.toFixed(2));
}
