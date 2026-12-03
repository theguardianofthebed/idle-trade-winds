// Save / load: the world is plain JSON.
import { SAVE_VERSION } from './world';
import type { World } from './types';

export function serialize(w: World): string {
  return JSON.stringify({ ...w, fx: [] });
}

export function deserialize(json: string): World | null {
  try {
    const w = JSON.parse(json) as World;
    if (!w || w.version !== SAVE_VERSION || !Array.isArray(w.ships)) return null;
    w.fx = [];
    return w;
  } catch {
    return null;
  }
}
