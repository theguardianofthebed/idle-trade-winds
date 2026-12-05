// Petition cards must not look new again every game hour: the card itself is built once,
// and only the countdown beside it changes.
import { describe, expect, it } from 'vitest';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import { bindWorld, setLang } from '../src/ui/i18n';
import { petitionBody, petitionExpiry, petitionKey } from '../src/ui/petitions';
import type { World } from '../src/sim/types';

function worldWithPetition(): World {
  const w = createWorld(5);
  for (let d = 0; d < 80 && !w.petitions.length; d++) advance(w, 24);
  expect(w.petitions.length).toBeGreaterThan(0);
  return w;
}

describe('petition cards', () => {
  it('keep the same card while the hours pass and Favour changes', () => {
    const w = worldWithPetition();
    bindWorld(w);
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      const p = w.petitions[0];
      const body = petitionBody(p);
      const key = petitionKey(p);
      const t0 = w.t;
      const favor = w.player.favor;
      for (let h = 0; h < 12; h++) {
        w.t += 1;
        w.player.favor = h % 2 ? 0 : 100;
        expect(petitionBody(p)).toBe(body);
        expect(petitionKey(p)).toBe(key);
      }
      w.t = t0;
      w.player.favor = favor;
      expect(body).toContain(`data-pet="${p.id}"`);
      expect(body).not.toMatch(/\{\w+\}/); // every placeholder was filled
    }
  });

  it('count down in days, then in hours, and never show less than one hour', () => {
    const w = worldWithPetition();
    bindWorld(w);
    setLang('en');
    const p = { ...w.petitions[0], expiresT: w.t + 48 };
    expect(petitionExpiry(w, p)).toBe('fades in 2d');
    // the text changes only a handful of times over the first day, not every hour
    const seen = new Set<string>();
    for (let h = 0; h <= 24; h++) seen.add(petitionExpiry(w, { ...p, expiresT: w.t + 48 - h }));
    expect(seen.size).toBeLessThanOrEqual(2);
    expect(petitionExpiry(w, { ...p, expiresT: w.t + 5 })).toBe('fades in 5h');
    expect(petitionExpiry(w, { ...p, expiresT: w.t + 0.2 })).toBe('fades in 1h');
  });
});
