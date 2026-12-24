// The pace of the sea in the game's window.
//
// The window is drawn sixty times a second or six, and at four speeds; the sea must not care. So the hours a frame
// brings are gathered here and paid out in whole steps of TICK — the same step every measuring tool, every test and
// (one day) a server takes. A world played in the window is then, to the letter, the world `advance` makes of the same
// seed and the same commands at the same hours: it can be replayed (sim/command.ts), caught up while the game was shut,
// or run somewhere else. (To the letter on the same engine, that is: another engine's Math.pow, exp, sin ... end in
// other last digits, and those grow into another telling of the same sea — measured with scripts/windowcheck.ts.) What is left over (less than one step) is told to the renderer, which draws the ships and the
// sun that far along, so the picture moves between steps though the world does not.
//
// No clock is read here and no dice thrown; the caller says how many hours have passed.
import { TICK } from './sim';

export const PACE = {
  /** the most steps one frame may take — a frame is never asked for more than a second's worth, this is a fence */
  most: 40,
};

export interface Pace {
  /** hours that have passed in the window and are not yet sailed: from nothing up to (not reaching) one step */
  owed: number;
}

export function newPace(): Pace {
  return { owed: 0 };
}

/** Take in the hours this frame brought; returns how many whole steps of TICK the world is to take now. */
export function stepsDue(p: Pace, hours: number): number {
  if (!(hours > 0) || !Number.isFinite(hours)) return 0;
  p.owed += hours;
  let n = Math.floor(p.owed / TICK + 1e-9);
  if (n > PACE.most) {
    // more than the window can sail in a frame: the rest is let go (the sea runs a little slow rather than seize)
    n = PACE.most;
    p.owed = 0;
  } else {
    p.owed = Math.min(Math.max(0, p.owed - n * TICK), TICK * (1 - 1e-9));
  }
  return n;
}

/** how far into the next step the window is, in hours (for drawing between steps) */
export function ahead(p: Pace): number {
  return p.owed;
}
