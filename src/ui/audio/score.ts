// The music of Little Trade Winds, written down as plain data.
//
// One original theme ("Fair Wind"), a gentle barcarolle in 6/8. Everything else the
// game plays is a variation of it: the notes are stored as scale steps rather than
// fixed pitches, so the same tune can be sung in a brighter or darker mode, slower
// or faster, by different instruments, with more or fewer layers.
//
// This file knows nothing about sound devices, so it can be checked by plain tests.

export type Mode = 'ionian' | 'dorian' | 'mixolydian' | 'aeolian';

/** semitones above the tonic for each of the seven scale steps */
export const MODES: Record<Mode, readonly number[]> = {
  ionian: [0, 2, 4, 5, 7, 9, 11], // clear skies
  mixolydian: [0, 2, 4, 5, 7, 9, 10], // fog: the same tune, wandering
  dorian: [0, 2, 3, 5, 7, 9, 10], // rain: wistful but not dark
  aeolian: [0, 2, 3, 5, 7, 8, 10], // storm
};

/** D above middle C */
export const TONIC_MIDI = 62;
/** eighth notes per bar (6/8) */
export const BAR_EIGHTHS = 6;
/** dotted quarters per minute for the fair-weather theme */
export const BASE_TEMPO = 54;

/** [scale step counted from the tonic (0 = D4, 7 = D5), or null for a rest ; length in eighths] */
export type MelNote = readonly [number | null, number];

export interface Bar {
  /** chord root as a scale degree 0..6 */
  chord: number;
  /** bass degree when it is not the root */
  bass?: number;
  /** the seventh step is lowered for this bar (the borrowed "far horizon" chord) */
  flat7?: boolean;
  /** suspended fourth instead of the third */
  sus?: boolean;
  mel: readonly MelNote[];
}

const A1: Bar[] = [
  { chord: 0, mel: [[4, 3], [7, 2], [8, 1]] },
  { chord: 4, bass: 6, mel: [[8, 3], [6, 2], [4, 1]] },
  { chord: 5, mel: [[5, 3], [7, 2], [9, 1]] },
  { chord: 3, mel: [[8, 1], [7, 2], [5, 3]] },
  { chord: 0, bass: 2, mel: [[4, 2], [5, 1], [7, 3]] },
  { chord: 3, mel: [[7, 1], [8, 1], [7, 1], [5, 3]] },
  { chord: 4, sus: true, mel: [[4, 3], [7, 3]] },
  { chord: 4, mel: [[6, 2], [5, 1], [8, 3]] },
];

const A2: Bar[] = [
  A1[0],
  A1[1],
  A1[2],
  { chord: 3, mel: [[10, 3], [9, 2], [7, 1]] },
  { chord: 1, mel: [[8, 2], [7, 1], [5, 3]] },
  { chord: 4, mel: [[6, 3], [8, 2], [6, 1]] },
  { chord: 0, mel: [[7, 6]] },
  { chord: 0, mel: [[null, 3], [4, 1], [7, 1], [9, 1]] },
];

const B: Bar[] = [
  { chord: 3, mel: [[10, 3], [9, 1], [8, 1], [7, 1]] },
  { chord: 0, bass: 2, mel: [[9, 2], [7, 1], [4, 3]] },
  { chord: 6, flat7: true, mel: [[8, 3], [10, 2], [8, 1]] },
  { chord: 3, mel: [[7, 3], [5, 3]] },
  { chord: 5, mel: [[5, 1], [6, 1], [7, 1], [9, 3]] },
  { chord: 1, mel: [[8, 1], [9, 1], [10, 1], [12, 3]] },
  { chord: 3, mel: [[11, 1], [10, 2], [7, 2], [5, 1]] },
  { chord: 4, mel: [[8, 3], [6, 3]] },
];

const A3: Bar[] = [
  A1[0],
  A1[1],
  A1[2],
  A2[3],
  A2[4],
  { chord: 4, mel: [[4, 2], [6, 1], [8, 3]] },
  { chord: 0, mel: [[7, 6]] },
  { chord: 0, mel: [[null, 6]] },
];

export const SECTIONS = { A1, A2, B, A3 } as const;
export type SectionName = keyof typeof SECTIONS;

/** a bar of the home chord with no tune, used to lead in and to let the last note ring */
export const HOME_BAR: Bar = { chord: 0, mel: [[null, 6]] };

export function stepToMidi(step: number, mode: Mode, flat7 = false): number {
  const oct = Math.floor(step / 7);
  const deg = ((step % 7) + 7) % 7;
  const semi = flat7 && deg === 6 ? 10 : MODES[mode][deg];
  return TONIC_MIDI + oct * 12 + semi;
}

export const midiToHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export interface Harmony {
  /** three chord tones as semitones above the tonic, 0..11, root first */
  tones: [number, number, number];
  /** bass note as semitones above the tonic, 0..11 */
  bass: number;
}

/**
 * The chord of a bar in a given mode. A few modes would turn a chord into a
 * diminished triad (harsh in a lullaby), so those are swapped for the nearest
 * gentle neighbour that still holds the melody notes.
 */
export function harmonyOf(bar: Bar, mode: Mode): Harmony {
  let root = bar.chord;
  let bass = bar.bass ?? bar.chord;
  if (!bar.flat7) {
    if (mode === 'dorian' && root === 5) { root = 3; bass = bar.bass ?? 5; }
    if (mode === 'aeolian' && root === 1) { root = 3; bass = bar.bass ?? 3; }
  }
  const pc = (step: number) => (((stepToMidi(step, mode, bar.flat7) - TONIC_MIDI) % 12) + 12) % 12;
  return {
    tones: [pc(root), pc(root + (bar.sus ? 3 : 2)), pc(root + 4)],
    bass: pc(bass),
  };
}

export interface ScoreNote {
  /** start, in eighths from the beginning of the bar */
  at: number;
  /** length in eighths */
  len: number;
  midi: number;
}

/** the tune of one bar as pitches */
export function melodyOf(bar: Bar, mode: Mode, octave = 0): ScoreNote[] {
  const out: ScoreNote[] = [];
  let at = 0;
  for (const [step, len] of bar.mel) {
    if (step != null) out.push({ at, len, midi: stepToMidi(step, mode, bar.flat7) + octave * 12 });
    at += len;
  }
  return out;
}

export type ArpPattern = 'wave' | 'sparse' | 'still' | 'restless';

/**
 * The harp figure under the tune. Each entry is [chord tone 0..2, octave lift] or null.
 * 'wave' rises and falls once a bar, like a swell passing under the hull.
 */
const ARPS: Record<ArpPattern, readonly (readonly [number, number] | null)[]> = {
  wave: [[0, 0], [2, 0], [0, 1], [1, 1], [0, 1], [2, 0]],
  sparse: [[0, 0], null, null, [1, 1], null, [2, 0]],
  still: [[0, 1], null, null, [2, 1], null, null],
  restless: [[0, 0], [2, 0], [0, 1], [2, 0], [1, 1], [2, 0]],
};

/** accompaniment notes of one bar; `low` is the midi note the chord root is placed at or above */
export function arpOf(bar: Bar, mode: Mode, pattern: ArpPattern, low = 48): ScoreNote[] {
  const h = harmonyOf(bar, mode);
  const tonicPc = TONIC_MIDI % 12;
  const place = (pc: number, floor: number) => {
    let m = floor - (floor % 12) + ((pc + tonicPc) % 12);
    while (m < floor) m += 12;
    return m;
  };
  const root = place(h.tones[0], low);
  const third = place(h.tones[1], root);
  const fifth = place(h.tones[2], root);
  const tones = [root, third, fifth];
  const out: ScoreNote[] = [];
  ARPS[pattern].forEach((p, i) => {
    if (p) out.push({ at: i, len: 1, midi: tones[p[0]] + p[1] * 12 });
  });
  return out;
}

/** sustained chord (three notes) and the bass note for one bar */
export function padOf(bar: Bar, mode: Mode, low = 57): { chord: number[]; bass: number } {
  const h = harmonyOf(bar, mode);
  const tonicPc = TONIC_MIDI % 12;
  const place = (pc: number, floor: number) => {
    let m = floor - (floor % 12) + ((pc + tonicPc) % 12);
    while (m < floor) m += 12;
    return m;
  };
  return { chord: h.tones.map((pc) => place(pc, low)), bass: place(h.bass, 36) };
}
