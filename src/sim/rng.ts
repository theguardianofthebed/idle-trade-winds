// Small seeded RNG. State lives on the world so saves replay identically.
import type { World } from './types';

export function rand(w: World): number {
  // mulberry32
  w.rng = (w.rng + 0x6d2b79f5) | 0;
  let t = w.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const range = (w: World, a: number, b: number) => a + (b - a) * rand(w);
export const irange = (w: World, a: number, b: number) => Math.floor(range(w, a, b + 1));
export const chance = (w: World, p: number) => rand(w) < p;
export function pick<T>(w: World, arr: readonly T[]): T {
  return arr[Math.floor(rand(w) * arr.length)];
}
/** roughly normal, mean 0, sd 1 */
export function gauss(w: World): number {
  return (rand(w) + rand(w) + rand(w) + rand(w) - 2) * 1.73;
}
/** pick an index with probability proportional to weights */
export function weighted(w: World, weights: number[]): number {
  let sum = 0;
  for (const x of weights) sum += Math.max(0, x);
  if (sum <= 0) return Math.floor(rand(w) * weights.length);
  let r = rand(w) * sum;
  for (let i = 0; i < weights.length; i++) {
    r -= Math.max(0, weights[i]);
    if (r <= 0) return i;
  }
  return weights.length - 1;
}

export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** stateless hash noise for visuals / deterministic variety */
export function hash01(n: number): number {
  let t = (n * 0x9e3779b1) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
