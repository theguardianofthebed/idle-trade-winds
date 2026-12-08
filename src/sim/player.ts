// ---------------------------------------------------------------------------
// The player is the Keeper of the Little Winds: a light hand on the world.
// Every deed costs Favour, which returns slowly.
// ---------------------------------------------------------------------------
import { BOON } from './boon';
import { emit, fx } from './chronicle';
import { PORT, WATER } from './data';
import { targetStock } from './economy';
import { clamp } from './rng';
import type { GoodId, World } from './types';

export type DeedId = 'invest' | 'relief' | 'festival' | 'fairwind' | 'illwind' | 'ward' | 'bless' | 'whisper' | 'omen' | 'calm';

export const DEEDS: Record<DeedId, { cost: number; target: 'port' | 'water' | 'ship' | 'merchant' | 'pirate' | 'storm' }> = {
  invest: { cost: 30, target: 'port' },
  relief: { cost: 15, target: 'port' },
  festival: { cost: 20, target: 'port' },
  fairwind: { cost: 15, target: 'water' },
  illwind: { cost: 15, target: 'water' },
  ward: { cost: 20, target: 'water' },
  // the two blessings (boon.ts)
  bless: { cost: BOON.blessing.cost, target: 'ship' },
  whisper: { cost: BOON.tidings.cost, target: 'merchant' },
  omen: { cost: 15, target: 'pirate' },
  calm: { cost: 20, target: 'storm' },
};

export function canDeed(w: World, deed: DeedId, targetId: string): { ok: boolean; why?: string } {
  const d = DEEDS[deed];
  if (w.player.favor < d.cost) return { ok: false, why: 'deed.noFavor' };
  if (d.target === 'port') {
    const p = w.ports[targetId];
    if (!p || PORT[targetId].hidden || p.vacant) return { ok: false, why: 'deed.badTarget' };
    if (deed === 'festival' && p.festivalUntil > w.t) return { ok: false, why: 'deed.already' };
    if (deed === 'invest' && p.works >= 5) return { ok: false, why: 'deed.maxed' };
  } else if (d.target === 'water') {
    const wa = w.waters[targetId];
    if (!wa) return { ok: false, why: 'deed.badTarget' };
    if (deed === 'fairwind' && wa.fairWindUntil > w.t) return { ok: false, why: 'deed.already' };
    if (deed === 'illwind' && wa.illWindUntil > w.t) return { ok: false, why: 'deed.already' };
    if (deed === 'ward' && wa.wardUntil > w.t) return { ok: false, why: 'deed.already' };
  } else if (d.target === 'storm') {
    if (!w.cells.some((c) => String(c.id) === targetId)) return { ok: false, why: 'deed.badTarget' };
  } else {
    const s = w.ships.find((x) => x.id === targetId && x.alive);
    if (!s) return { ok: false, why: 'deed.badTarget' };
    if (d.target === 'merchant' && s.kind !== 'merchant') return { ok: false, why: 'deed.badTarget' };
    if (d.target === 'pirate' && s.kind !== 'pirate') return { ok: false, why: 'deed.badTarget' };
    if (deed === 'bless' && s.blessedUntil > w.t) return { ok: false, why: 'deed.already' };
    if (deed === 'omen' && s.omenUntil > w.t) return { ok: false, why: 'deed.already' };
    if (deed === 'whisper' && s.insightUntil > w.t) return { ok: false, why: 'deed.already' };
  }
  return { ok: true };
}

export function doDeed(w: World, deed: DeedId, targetId: string): boolean {
  if (!canDeed(w, deed, targetId).ok) return false;
  const d = DEEDS[deed];
  w.player.favor -= d.cost;
  w.player.spent += d.cost;
  w.player.deeds++;
  switch (deed) {
    case 'invest': {
      const p = w.ports[targetId];
      p.works = Math.min(5, p.works + 1);
      p.prosperity = clamp(p.prosperity + 0.08, 0, 1);
      p.unrest = clamp(p.unrest - 0.1, 0, 1);
      emit(w, { type: 'ev.deed.invest', tag: 'player', weight: 2, portId: targetId, pos: PORT[targetId].dock, data: { level: p.works } });
      fx(w, { kind: 'invest', pos: PORT[targetId].town, portId: targetId });
      break;
    }
    case 'relief': {
      const p = w.ports[targetId];
      for (const g of ['grain', 'fish'] as GoodId[]) p.stock[g] += targetStock(targetId, g) * 0.5;
      p.unrest = clamp(p.unrest - 0.25, 0, 1);
      emit(w, { type: 'ev.deed.relief', tag: 'player', weight: 2, portId: targetId, pos: PORT[targetId].dock, data: {} });
      fx(w, { kind: 'bless', pos: PORT[targetId].town, portId: targetId });
      break;
    }
    case 'festival': {
      const p = w.ports[targetId];
      p.festivalUntil = w.t + 72;
      p.unrest = clamp(p.unrest - 0.15, 0, 1);
      w.incidents.push({ id: w.nextId++, kind: 'festival', portId: targetId, startT: w.t, endT: w.t + 72, power: 1 });
      emit(w, { type: 'ev.deed.festival', tag: 'player', weight: 2, portId: targetId, pos: PORT[targetId].dock, data: {} });
      fx(w, { kind: 'festival', pos: PORT[targetId].town, portId: targetId });
      break;
    }
    case 'fairwind': {
      w.waters[targetId].fairWindUntil = w.t + 24 * 5;
      w.waters[targetId].illWindUntil = 0;
      emit(w, { type: 'ev.deed.fairwind', tag: 'player', weight: 2, waterId: targetId, pos: WATER[targetId].center, data: {} });
      fx(w, { kind: 'bless', pos: WATER[targetId].center, power: 2 });
      break;
    }
    case 'illwind': {
      w.waters[targetId].illWindUntil = w.t + 24 * 5;
      w.waters[targetId].fairWindUntil = 0;
      // every captain hears that the water has turned sour
      for (const s of w.ships) if (s.merchant) s.merchant.danger[targetId] = clamp((s.merchant.danger[targetId] ?? 0) + 0.3, 0, 1);
      emit(w, { type: 'ev.deed.illwind', tag: 'player', weight: 2, waterId: targetId, pos: WATER[targetId].center, data: {} });
      fx(w, { kind: 'curse', pos: WATER[targetId].center, power: 2 });
      break;
    }
    case 'ward': {
      w.waters[targetId].wardUntil = w.t + 24 * 6;
      for (const s of w.ships) if (s.warden) s.warden.alarm[targetId] = 1;
      emit(w, { type: 'ev.deed.ward', tag: 'player', weight: 2, waterId: targetId, pos: WATER[targetId].center, data: {} });
      fx(w, { kind: 'bless', pos: WATER[targetId].center, power: 2 });
      break;
    }
    case 'bless': {
      const s = w.ships.find((x) => x.id === targetId)!;
      // (ill luck is turned aside for some days; nothing is mended and nothing is made faster: boon.ts)
      s.blessedUntil = w.t + 24 * BOON.blessing.days;
      emit(w, { type: 'ev.deed.bless', tag: 'player', weight: 2, ships: [s.id], pos: { ...s.pos }, data: {} });
      fx(w, { kind: 'bless', pos: { ...s.pos }, shipId: s.id });
      break;
    }
    case 'whisper': {
      const s = w.ships.find((x) => x.id === targetId)!;
      s.insightUntil = w.t + 24 * BOON.tidings.days;
      emit(w, { type: 'ev.deed.whisper', tag: 'player', weight: 1, ships: [s.id], pos: { ...s.pos }, data: {} });
      fx(w, { kind: 'bless', pos: { ...s.pos }, shipId: s.id, power: 0.6 });
      break;
    }
    case 'omen': {
      const s = w.ships.find((x) => x.id === targetId)!;
      s.omenUntil = w.t + 24 * 3;
      s.morale = clamp(s.morale - 0.3, 0, 1);
      emit(w, { type: 'ev.deed.omen', tag: 'player', weight: 2, ships: [s.id], pos: { ...s.pos }, data: {} });
      fx(w, { kind: 'curse', pos: { ...s.pos }, shipId: s.id });
      break;
    }
    case 'calm': {
      const c = w.cells.find((x) => String(x.id) === targetId)!;
      emit(w, { type: 'ev.deed.calm', tag: 'player', weight: 2, pos: { ...c.pos }, data: { storm: c.name?.en ?? '', stormKo: c.name?.ko ?? '' } });
      fx(w, { kind: 'bless', pos: { ...c.pos }, power: 3 });
      c.intensity *= 0.3;
      c.dieT = Math.min(c.dieT, w.t + 4);
      c.kind = 'rain';
      break;
    }
  }
  return true;
}

/** answer a petition; choice 'decline' simply dismisses it */
export type PetitionResult = 'done' | 'declined' | 'noFavor' | 'gone';
export function answerPetition(w: World, id: number, choice: string): PetitionResult {
  const pet = w.petitions.find((p) => p.id === id);
  if (!pet) return 'gone';
  let result: PetitionResult = 'declined';
  if (choice !== 'decline') {
    const deed: DeedId = choice === 'relief' ? 'relief' : choice === 'calm' ? 'calm' : choice === 'bless' ? 'bless' : 'ward';
    const target = deed === 'relief' ? pet.portId : deed === 'calm' ? String(pet.data.cell) : deed === 'bless' ? pet.shipId : pet.waterId;
    const can = target ? canDeed(w, deed, target) : { ok: false, why: 'deed.badTarget' };
    if (!can.ok && can.why === 'deed.noFavor') return 'noFavor'; // keep the petition: Favour may yet come
    // anything else that stops it means the moment has passed (storm blown out, ship lost, already done)
    result = can.ok && doDeed(w, deed, target!) ? 'done' : 'gone';
  }
  w.petitions = w.petitions.filter((p) => p !== pet);
  return result;
}
