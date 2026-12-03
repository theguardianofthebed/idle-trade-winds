// The music cannot be listened to on the build server, so these tests check what can
// be checked with numbers: the harmony is never harsh, the tune fits the chords in
// every variation, bars are the right length, and every season/weather gets its own dress.
import { describe, expect, it } from 'vitest';
import { BAR_EIGHTHS, MODES, SECTIONS, TONIC_MIDI, arpOf, harmonyOf, melodyOf, padOf, type Mode } from '../src/ui/audio/score';
import { lookFor, planCycle, skyOf } from '../src/ui/audio/music';
import { sceneFor } from '../src/ui/audio/index';

const modes = Object.keys(MODES) as Mode[];
const bars = Object.entries(SECTIONS).flatMap(([name, list]) => list.map((bar, i) => ({ name: `${name} bar ${i + 1}`, bar })));
const pc = (midi: number) => (((midi - TONIC_MIDI) % 12) + 12) % 12;

describe('the theme', () => {
  it('every bar of the tune is exactly six eighths long', () => {
    for (const { name, bar } of bars) {
      expect(bar.mel.reduce((a, [, len]) => a + len, 0), name).toBe(BAR_EIGHTHS);
    }
  });

  it('every chord is a plain major, minor or suspended triad in every mode', () => {
    for (const mode of modes) {
      for (const { name, bar } of bars) {
        const [r, t, f] = harmonyOf(bar, mode).tones;
        const third = (t - r + 12) % 12;
        const fifth = (f - r + 12) % 12;
        expect(fifth, `${mode} ${name}: perfect fifth`).toBe(7);
        expect(bar.sus ? [5] : [3, 4], `${mode} ${name}: third`).toContain(third);
      }
    }
  });

  it('long melody notes rest on a chord tone (or its soft seventh) in every mode', () => {
    for (const mode of modes) {
      for (const { name, bar } of bars) {
        const tones = harmonyOf(bar, mode).tones;
        // a minor seventh above the root is a gentle colour, not a clash (the rain variation uses it once)
        const soft = [...tones, (tones[0] + 10) % 12];
        for (const n of melodyOf(bar, mode)) {
          if (n.len >= 3) expect(soft, `${mode} ${name}: note at ${n.at}`).toContain(pc(n.midi));
        }
      }
    }
  });

  it('in fair weather every long melody note is a plain chord tone', () => {
    for (const { name, bar } of bars) {
      const tones = harmonyOf(bar, 'ionian').tones;
      for (const n of melodyOf(bar, 'ionian')) {
        if (n.len >= 3) expect(tones, `${name}: note at ${n.at}`).toContain(pc(n.midi));
      }
    }
  });

  it('no melody note grinds a semitone against the chord for longer than a passing eighth', () => {
    for (const mode of modes) {
      for (const { name, bar } of bars) {
        const tones = harmonyOf(bar, mode).tones;
        for (const n of melodyOf(bar, mode)) {
          if (n.len < 2) continue;
          const clash = tones.some((t) => (pc(n.midi) - t + 12) % 12 === 1);
          expect(clash, `${mode} ${name}: note at ${n.at}`).toBe(false);
        }
      }
    }
  });

  it('the tune stays in a singable range and the bass stays below the harp', () => {
    for (const mode of modes) {
      for (const { bar } of bars) {
        for (const n of melodyOf(bar, mode)) {
          expect(n.midi).toBeGreaterThanOrEqual(TONIC_MIDI + 5);
          expect(n.midi).toBeLessThanOrEqual(TONIC_MIDI + 22);
        }
        const pad = padOf(bar, mode);
        for (const n of arpOf(bar, mode, 'wave')) expect(n.midi).toBeGreaterThan(pad.bass);
      }
    }
  });

  it('accompaniment notes always belong to the chord', () => {
    for (const mode of modes) {
      for (const { name, bar } of bars) {
        const tones = harmonyOf(bar, mode).tones;
        for (const pattern of ['wave', 'sparse', 'still', 'restless'] as const) {
          for (const n of arpOf(bar, mode, pattern)) expect(tones, `${mode} ${name} ${pattern}`).toContain(pc(n.midi));
        }
      }
    }
  });
});

describe('variations', () => {
  it('each sky has its own mode and each season its own fair-weather lead', () => {
    const skies = ['clear', 'rain', 'fog', 'storm'] as const;
    const byMode = new Set(skies.map((sky) => lookFor(sceneFor(0, sky)).mode));
    expect(byMode.size).toBe(4);
    const leads = new Set([0, 1, 2, 3].map((s) => lookFor(sceneFor(s, 'clear')).lead));
    expect(leads.size).toBe(4);
    for (const sky of skies) expect(skyOf(sceneFor(2, sky))).toBe(sky);
  });

  it('night is quieter dress, not a different piece', () => {
    for (let s = 0; s < 4; s++) {
      const day = lookFor(sceneFor(s, 'clear', 0));
      const night = lookFor(sceneFor(s, 'clear', 1));
      expect(night.mode).toBe(day.mode);
      expect(night.tempo).toBeLessThan(day.tempo);
    }
  });

  it('every pass begins and ends at home, and a full pass has all four sections', () => {
    for (const kind of ['full', 'short', 'gentle', 'bare'] as const) {
      const plan = planCycle(kind);
      expect(plan[0].bar.chord).toBe(0);
      expect(plan[plan.length - 1].last).toBe(true);
      expect(plan.length).toBe(kind === 'short' ? 2 + 16 + 1 : 2 + 32 + 1);
    }
    expect(planCycle('gentle').slice(2, 10).every((b) => !b.tune)).toBe(true);
    expect(planCycle('bare').slice(2, -1).every((b) => !b.arp)).toBe(true);
  });
});
