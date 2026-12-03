// Every sentence the simulation can ask for must exist in both languages.
import { describe, expect, it } from 'vitest';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';

describe('text', () => {
  it('has the same keys in English and Korean', () => {
    const a = Object.keys(en).sort();
    const b = Object.keys(ko).sort();
    expect(b.filter((k) => !(k in en))).toEqual([]);
    expect(a.filter((k) => !(k in ko))).toEqual([]);
  });

  it('uses the same placeholders in both languages', () => {
    const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
    const bad = Object.keys(en).filter((k) => k in ko && holes(en[k]) !== holes((ko as Record<string, string>)[k]));
    expect(bad).toEqual([]);
  });

  it('can describe everything that happens in a long run', () => {
    const missing = new Set<string>();
    const need = (k: string) => {
      if (!(k in en)) missing.add(k);
    };
    for (const seed of [20261203, 5]) {
      const w = createWorld(seed);
      for (let d = 0; d < 60; d++) {
        advance(w, 24);
        for (const s of w.ships) {
          const dec = s.decision;
          if (!dec) continue;
          need(dec.key);
          dec.reasons.forEach((r) => need(r.key));
          dec.options.forEach((o) => need(o.key));
        }
        for (const p of w.petitions) {
          need(p.type);
          p.choices.forEach((c) => need('pet.choice.' + c.key));
        }
        for (const f of Object.values(w.factions)) f.relationNotes.forEach((n) => need(n.key));
      }
      for (const e of w.chronicle) need(e.type);
      for (const g of w.graveyard) need('alm.fate.' + g.fate);
    }
    expect([...missing]).toEqual([]);
  });
});
