// The chronicle: every notable thing that happens goes through emit().
import { waterAt } from './data';
import type { ChronicleEvent, FxEvent, Ship, World } from './types';

/** the simulation's standard step, in game hours */
export const TICK = 0.1;

const CAP = 2500;
const LOG_CAP = 40;

function pushLog(log: number[], id: number) {
  log.push(id);
  if (log.length > LOG_CAP) log.splice(0, log.length - LOG_CAP);
}

export function emit(w: World, ev: Omit<ChronicleEvent, 'id' | 't'>): ChronicleEvent {
  const e: ChronicleEvent = { ...ev, id: w.nextId++, t: w.t };
  if (e.pos && !e.waterId) e.waterId = waterAt(e.pos.x, e.pos.y);
  w.chronicle.push(e);
  if (w.chronicle.length > CAP) {
    // drop the oldest routine entries first so the big stories survive longer
    const cut = w.chronicle.length - CAP;
    let removed = 0;
    w.chronicle = w.chronicle.filter((x, i) => {
      if (removed < cut && x.weight === 1 && i < CAP / 2) {
        removed++;
        return false;
      }
      return true;
    });
    if (w.chronicle.length > CAP) w.chronicle.splice(0, w.chronicle.length - CAP);
  }
  if (e.ships) for (const id of e.ships) { const s = w.ships.find((x) => x.id === id); if (s) pushLog(s.log, e.id); }
  if (e.portId && w.ports[e.portId]) pushLog(w.ports[e.portId].log, e.id);
  if (e.waterId && w.waters[e.waterId] && e.tag !== 'trade') pushLog(w.waters[e.waterId].log, e.id);
  if (e.factions) for (const f of e.factions) if (w.factions[f] && e.weight >= 2) pushLog(w.factions[f].log, e.id);
  if (e.weight >= 2) w.stats.today.headlines.push(e.id);
  return e;
}

/** record a ship that is gone, and make sure nobody keeps chasing or fleeing from it */
export function bury(w: World, s: Ship, fate: string) {
  w.graveyard.unshift({ id: s.id, name: s.name, captain: s.captain.name, factionId: s.factionId, kind: s.kind, day: dayOf(w.t), fate });
  if (w.graveyard.length > 60) w.graveyard.pop();
  forgetShip(w, s.id);
}

/** clear every chase that involves this ship */
export function forgetShip(w: World, id: string) {
  for (const o of w.ships) {
    if (o.targetShipId === id) o.targetShipId = null;
    if (o.pursuerId === id) o.pursuerId = null;
  }
}

export function fx(w: World, f: FxEvent) {
  if (w.fx.length < 200) w.fx.push(f);
}

export function shipById(w: World, id: string | null): Ship | undefined {
  if (!id) return undefined;
  return w.ships.find((s) => s.id === id);
}

export const dayOf = (t: number) => Math.floor(t / 24);
export const hourOf = (t: number) => t - Math.floor(t / 24) * 24;
/** 0 at deep night, 1 at full day, smooth through dawn/dusk */
export function daylight(t: number): number {
  const h = hourOf(t);
  const k = Math.cos(((h - 13) / 24) * Math.PI * 2) * 0.5 + 0.5; // 1 at 13h
  return Math.min(1, Math.max(0, (k - 0.22) / 0.4));
}
