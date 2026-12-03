// Save / load: the world is plain JSON.
import { SAVE_VERSION, makePortState } from './world';
import { FRONTIER_PORTS, PORT } from './data';
import { RANK_CAP, RANK_OF_KIND } from './growth';
import type { World } from './types';

export function serialize(w: World): string {
  return JSON.stringify({ ...w, fx: [] });
}

/** version 3 → 4: harbours gained ranks and workshops, houses gained charters. An old world keeps everything else. */
function upgradeFrom3(w: World) {
  for (const p of Object.values(w.ports)) {
    const def = PORT[p.id];
    if (!def || def.frontier) continue;
    const start = RANK_OF_KIND[def.kind];
    // a town that had already outgrown its founding rank under the old rules starts one rank up
    let rank = start;
    while (rank < RANK_CAP.length - 1 && p.pop > RANK_CAP[rank]) rank++;
    p.rank = rank;
    p.rank0 = start;
    p.rise = 0;
    p.land = 1;
    p.crafts = {};
  }
  for (const f of Object.values(w.factions)) f.charter = 0;
  w.version = 4;
}

/** version 4 → 5: four empty shores appeared on the chart, waiting for settlers. */
function upgradeFrom4(w: World) {
  // the old world's dice must not be disturbed: build the empty shores with a throwaway copy of them
  const rng = w.rng;
  for (const def of FRONTIER_PORTS) if (!w.ports[def.id]) w.ports[def.id] = makePortState(w, def.id);
  w.rng = rng;
  w.version = 5;
}

export function deserialize(json: string): World | null {
  try {
    const w = JSON.parse(json) as World;
    if (!w || !Array.isArray(w.ships)) return null;
    if (w.version === 3) upgradeFrom3(w);
    if (w.version === 4) upgradeFrom4(w);
    if (w.version !== SAVE_VERSION) return null;
    w.fx = [];
    return w;
  } catch {
    return null;
  }
}
