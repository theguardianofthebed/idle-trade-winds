// A storm seen from far off (src/render/weather.ts, env.ts): the dark heart of the cloud, and the shadow the
// weather's clouds throw on the sea and the islands.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CLOUD, cloudShift } from '../src/render/env';
import { stormDark } from '../src/render/weather';
import { NEWS } from '../src/ui/news';
import { ko } from '../src/ui/lang/ko';
import { en } from '../src/ui/lang/en';

const unit = (x: number, y: number, z: number) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l] as const; };

describe('where a cloud’s shadow falls', () => {
  it('straight under the cloud when the light is overhead', () => {
    const s = cloudShift(0, 1, 0, 0);
    expect(Math.hypot(s.x, s.z)).toBe(0);
  });

  it('away from the sun, further the lower the sun stands, and never further than the reach', () => {
    let last = 0;
    for (const y of [0.95, 0.8, 0.6, 0.4, 0.25, 0.1, 0.02]) {
      const [sx, sy, sz] = unit(0.6, y, -0.3);
      const s = cloudShift(sx, sy, sz, 0);
      const far = Math.hypot(s.x, s.z);
      expect(s.x * sx + s.z * sz).toBeLessThan(0);                // down-sun
      expect(Math.abs(s.x * sz - s.z * sx)).toBeLessThan(1e-9);   // and along the sun's own line
      expect(far).toBeGreaterThanOrEqual(last - 1e-9);
      expect(far).toBeLessThanOrEqual(CLOUD.reach + 1e-9);
      last = far;
    }
    expect(last).toBeCloseTo(CLOUD.reach, 6);
  });

  it('fainter under the moon, and never so dark that the sea under it is black', () => {
    const day = cloudShift(0.3, 0.8, 0.5, 0).dark, night = cloudShift(0.3, 0.8, 0.5, 1).dark;
    expect(night).toBeLessThan(day);
    expect(night).toBeGreaterThan(0);
    expect(day).toBeLessThanOrEqual(0.7);
    expect(cloudShift(0.3, 0.8, 0.5, 7).dark).toBe(night);
  });
});

describe('how dark a puff of the storm is', () => {
  it('darkest low in the heart, paler at the rim and at the highest heads, always a storm’s grey', () => {
    expect(stormDark(1, 0, 1)).toBe(1);
    expect(stormDark(1, 0, 1)).toBeGreaterThan(stormDark(1, 1, 1));
    expect(stormDark(1, 0.2, 1)).toBeGreaterThan(stormDark(0, 0.2, 1));
    expect(stormDark(0.6, 0.2, 1)).toBeGreaterThan(stormDark(0.6, 0.2, 0.2));
    for (let e = 0; e <= 1; e += 0.1) for (let h = 0; h <= 1; h += 0.1) for (const k of [0, 0.5, 1, 3]) {
      const d = stormDark(e, h, k);
      expect(d).toBeGreaterThanOrEqual(0.3);   // never the white of a fair-weather cloud
      expect(d).toBeLessThanOrEqual(1);
    }
  });
});

describe('the shaders that draw under the weather', () => {
  const read = (f: string) => readFileSync(new URL(`../src/render/${f}`, import.meta.url), 'utf8');
  it('sea and land both take the shadow, and are handed the uniform it needs', () => {
    for (const f of ['sea.ts', 'worldmat.ts']) {
      const src = read(f);
      expect(src).toContain('ltwShade(wp.xz)');
      expect(src).toContain('uCloudShift: U.uCloudShift');
      expect(src.match(/varying float vShade;/g)?.length).toBe(2);   // once a shader stage: twice in one is a compile error
    }
  });
  it('the storm’s dark on the sea still goes under the foam, the shadow with it', () => {
    const src = read('sea.ts');
    expect(src.indexOf('vShade * vec3')).toBeGreaterThan(src.indexOf('storm * 0.92'));
    expect(src.indexOf('vShade * vec3')).toBeLessThan(src.indexOf('// --- foam'));
  });
  it('the renderer reads the world and throws no dice', () => {
    for (const f of ['weather.ts', 'env.ts']) expect(read(f)).not.toMatch(/world\.\w+\s*=[^=]|cell\.\w+\s*=[^=]/);
  });
});

describe('the news has its line', () => {
  it('entry 29, in both languages', () => {
    const item = NEWS.find((x) => x.id === 'thunderhead')!;
    expect(item.n).toBe(29);
    expect(NEWS[NEWS.length - 1]).toBe(item);
    for (const d of [ko, en] as Record<string, string>[]) {
      expect(d['news.thunderhead']).toBeTruthy();
      expect(d['news.thunderhead.how']).toBeTruthy();
      expect(d['news.thunderhead.how']).not.toMatch(/선단|fleet/i);
    }
  });
});
