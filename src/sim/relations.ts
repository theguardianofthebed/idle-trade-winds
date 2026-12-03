// Faction relations and the reasons behind them.
import { dayOf, emit } from './chronicle';
import { FACTION } from './data';
import { clamp } from './rng';
import type { World } from './types';

export function relation(w: World, a: string, b: string): number {
  if (a === b) return 100;
  return w.factions[a]?.relations[b] ?? 0;
}

export function shiftRelation(w: World, a: string, b: string, delta: number, key: string, params?: Record<string, string | number>) {
  if (a === b || !w.factions[a] || !w.factions[b]) return;
  const before = relation(w, a, b);
  const after = clamp(before + delta, -100, 100);
  w.factions[a].relations[b] = after;
  w.factions[b].relations[a] = after;
  const day = dayOf(w.t);
  for (const [x, y] of [[a, b], [b, a]]) {
    const notes = w.factions[x].relationNotes;
    const last = notes[0];
    if (last && last.other === y && last.key === key && last.day === day) last.delta += delta;
    else notes.unshift({ other: y, day, delta, key, params });
    if (notes.length > 24) notes.pop();
  }
  const bothMerchant = FACTION[a].kind === 'merchant' && FACTION[b].kind === 'merchant';
  const mixed = (FACTION[a].kind === 'pirate') !== (FACTION[b].kind === 'pirate') && FACTION[a].kind !== 'warden' && FACTION[b].kind !== 'warden';
  // thresholds crossed become stories
  if (bothMerchant && before > -45 && after <= -45) {
    w.incidents.push({ id: w.nextId++, kind: 'feud', factionA: a, factionB: b, startT: w.t, endT: w.t + 24 * 200, power: 1 });
    emit(w, { type: 'ev.feud', tag: 'faction', weight: 3, factions: [a, b], data: {} });
  } else if (bothMerchant && before < -22 && after >= -22) {
    const inc = w.incidents.find((i) => i.kind === 'feud' && ((i.factionA === a && i.factionB === b) || (i.factionA === b && i.factionB === a)));
    if (inc) {
      w.incidents = w.incidents.filter((i) => i !== inc);
      emit(w, { type: 'ev.reconcile', tag: 'faction', weight: 2, factions: [a, b], data: {} });
    }
  } else if (bothMerchant && before < 60 && after >= 60) {
    emit(w, { type: 'ev.alliance', tag: 'faction', weight: 2, factions: [a, b], data: {} });
  } else if (mixed && before < 22 && after >= 22) {
    emit(w, { type: 'ev.understanding', tag: 'faction', weight: 3, factions: [a, b], data: {} });
  } else if (mixed && before >= 22 && after < 22) {
    emit(w, { type: 'ev.understandingEnd', tag: 'faction', weight: 2, factions: [a, b], data: {} });
  }
}

export function feuding(w: World, a: string, b: string): boolean {
  return w.incidents.some((i) => i.kind === 'feud' && ((i.factionA === a && i.factionB === b) || (i.factionA === b && i.factionB === a)));
}

/** old grudges and old friendships both fade a little every day */
export function driftRelations(w: World, baseline: Record<string, Record<string, number>>) {
  for (const a in w.factions) {
    for (const b in w.factions[a].relations) {
      const base = baseline[a]?.[b] ?? 0;
      const cur = w.factions[a].relations[b];
      w.factions[a].relations[b] = cur + (base - cur) * 0.012;
    }
  }
}
