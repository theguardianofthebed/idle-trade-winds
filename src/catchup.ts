// The sea while the game was shut: letting it run on, when the player asks for it.
//
// The world does not move while the game is closed. A player who takes a stored world up again is told how long it
// has lain (ui/welcome.ts) — and, from 2026-12-24, may have that time sailed now: the hours the game was shut are
// reckoned as days of the sea, and the world is stepped through them at once, at the one step every tool and the
// window itself take (src/pace.ts). Nothing but steps is taken — no command is issued — so a world caught up is, to
// the letter, the world that would have been had the window stood open and untouched for those days.
//
// How many days an hour of real time is worth is NOT settled: it is the owner's open question 1 ("how fast time
// flows" — docs/idle-direction.md). The figure below is the answer the agents have recommended ("far slower": one
// real hour = one day of the sea), put here as a trial that the player chooses each time and may leave alone. When
// the owner answers, this is the one place to change.
//
// No clock is read here and no dice thrown: the caller says what time it is.
import { TICK, stepWorld } from './sim';
import type { World } from './sim';

export const CATCHUP = {
  /** real hours the game was shut that make one day of the sea (a trial figure — open question 1) */
  hoursPerDay: 1,
  /** the most days sailed at one asking: a world left for a season is not aged by years */
  most: 30,
  /** milliseconds of stepping one frame of the window may spend (the card still counts the days) */
  frameMs: 30,
  /** the picture is drawn once in this many frames meanwhile: on a machine that draws slowly the days must not wait
   *  on the drawing (twenty days took a minute where a frame cost half a second) */
  drawEvery: 4,
};

const STEPS_A_DAY = Math.round(24 / TICK);

/** How many days of the sea the time the game was shut is worth (0: not worth the asking, or not known). */
export function daysOwed(sinceMs: number | null | undefined): number {
  if (sinceMs == null || !Number.isFinite(sinceMs) || sinceMs <= 0) return 0;
  const days = Math.floor(sinceMs / 3600000 / CATCHUP.hoursPerDay);
  return Math.max(0, Math.min(CATCHUP.most, days));
}

/** a stretch of days being sailed at once */
export interface Run {
  /** steps of TICK asked for, and those still to take */
  total: number;
  left: number;
  /** steps that threw (a bad step must not hold up the rest) */
  failed: number;
}

export function newRun(days: number): Run {
  const n = Math.max(0, Math.floor(days)) * STEPS_A_DAY;
  return { total: n, left: n, failed: 0 };
}

/** whole days of the run already sailed, and those it was asked for */
export const daysDone = (r: Run) => Math.floor((r.total - r.left) / STEPS_A_DAY + 1e-9);
export const daysAsked = (r: Run) => Math.round(r.total / STEPS_A_DAY);

/**
 * Sail the run on until `budgetMs` of real time is spent (by the caller's clock) or nothing is left; returns the
 * steps taken. The sounds and sparks of days nobody watched are thrown away.
 */
export function sail(w: World, r: Run, budgetMs: number, now: () => number): number {
  const until = now() + budgetMs;
  let n = 0;
  while (r.left > 0) {
    try {
      stepWorld(w, TICK);
    } catch (err) {
      if (r.failed++ < 3) console.error('simulation step failed while catching up', err);
    }
    w.fx.length = 0;
    r.left--;
    n++;
    // (the clock is read every few steps only: a step is far shorter than reading it is worth)
    if (n % 8 === 0 && now() >= until) break;
  }
  return n;
}
