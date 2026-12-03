import { PORTS } from '../src/sim/data';
import { navStats, portPath } from '../src/sim/nav';
console.log(navStats());
let bad = 0;
for (const a of PORTS) for (const b of PORTS) {
  if (a.id >= b.id) continue;
  const p = portPath(a.id, b.id);
  if (!p.pts.length) { bad++; console.log('NO PATH', a.id, b.id); }
}
const p = portPath('auremar', 'saffron');
console.log('auremar>saffron', Math.round(p.len), p.pts.length, 'bad', bad);
console.log('tidewick>hook', Math.round(portPath('tidewick', 'hook').len), 'lanthe>auremar', Math.round(portPath('lanthe', 'auremar').len));
