// Plays the theme in score.ts through instruments made of plain oscillators.
// No audio files: every sound is built here.
//
// The piece is cut into layers (tune / harp figure / held strings / bass / little
// bells). The season chooses the instruments, the weather chooses the mode, the
// tempo and how many layers play, and night makes everything a little quieter.
// Changes are taken up at phrase boundaries so the music never lurches.
import {
  BAR_EIGHTHS, BASE_TEMPO, HOME_BAR, SECTIONS, arpOf, melodyOf, midiToHz, padOf,
  type ArpPattern, type Bar, type Mode, type SectionName,
} from './score';

export interface Scene {
  season: number;
  /** 0 = day, 1 = deep night */
  night: number;
  /** 0..1, weather where the player is looking */
  rain: number;
  fog: number;
  storm: number;
}

export type Sky = 'clear' | 'rain' | 'fog' | 'storm';

type InstName = 'flute' | 'reed' | 'cello' | 'celesta' | 'harp' | 'piano' | 'strings' | 'bass';

interface InstDef {
  /** strength of each harmonic, fundamental first */
  wave: number[];
  attack: number;
  /** plucked sounds die away on their own with this time constant; held sounds use it to settle to `sustain` */
  decay: number;
  /** 0 = plucked */
  sustain: number;
  release: number;
  /** soft filter for the whole instrument */
  lowpass: number;
  vibrato?: { rate: number; cents: number };
  /** a second, slightly detuned oscillator (cents) for width */
  detune?: number;
  level: number;
  pan: number;
}

const INST: Record<InstName, InstDef> = {
  flute: { wave: [1, 0.36, 0.1, 0.04], attack: 0.07, decay: 0.3, sustain: 0.82, release: 0.26, lowpass: 3800, vibrato: { rate: 4.8, cents: 6 }, level: 0.22, pan: 0.12 },
  reed: { wave: [1, 0.12, 0.42, 0.06, 0.2, 0.03, 0.08], attack: 0.05, decay: 0.3, sustain: 0.8, release: 0.2, lowpass: 2300, vibrato: { rate: 4.4, cents: 4 }, level: 0.17, pan: 0.1 },
  cello: { wave: [1, 0.62, 0.42, 0.3, 0.22, 0.15, 0.1, 0.07], attack: 0.12, decay: 0.4, sustain: 0.85, release: 0.34, lowpass: 1500, vibrato: { rate: 5, cents: 7 }, level: 0.2, pan: -0.08 },
  celesta: { wave: [1, 0, 0, 0.26, 0, 0, 0.06], attack: 0.004, decay: 0.5, sustain: 0, release: 0.3, lowpass: 6000, level: 0.2, pan: 0.28 },
  harp: { wave: [1, 0.42, 0.18, 0.08, 0.04], attack: 0.006, decay: 0.42, sustain: 0, release: 0.3, lowpass: 3200, level: 0.15, pan: -0.26 },
  piano: { wave: [1, 0.5, 0.22, 0.12, 0.07, 0.04, 0.02], attack: 0.008, decay: 0.75, sustain: 0, release: 0.3, lowpass: 2600, level: 0.21, pan: 0.05 },
  strings: { wave: [1, 0.5, 0.33, 0.25, 0.2, 0.17, 0.14, 0.12], attack: 0.9, decay: 0.5, sustain: 1, release: 1.3, lowpass: 1100, detune: 8, level: 0.055, pan: 0 },
  bass: { wave: [1, 0.3, 0.08], attack: 0.05, decay: 0.6, sustain: 0.7, release: 0.5, lowpass: 600, level: 0.2, pan: 0 },
};

/** how one phrase should sound */
export interface Look {
  sky: Sky;
  mode: Mode;
  tempo: number;
  lead: InstName;
  leadOctave: number;
  /** a quiet bell an octave above the tune */
  sparkle: number;
  arp: ArpPattern | null;
  arpInst: InstName;
  arpLow: number;
  /** layer loudness 0..1 */
  leadVol: number;
  arpVol: number;
  padVol: number;
  bassVol: number;
  /** play the tune only in the first half of each four-bar phrase */
  fragments: boolean;
  /** chance of a little bell echo at the end of a phrase */
  echo: number;
}

export function skyOf(s: Scene): Sky {
  if (s.storm > 0.35) return 'storm';
  if (s.fog > 0.4) return 'fog';
  if (s.rain > 0.3) return 'rain';
  return 'clear';
}

/** The whole "one theme, many clothes" table lives here. */
export function lookFor(s: Scene): Look {
  const sky = skyOf(s);
  const season = ((Math.floor(s.season) % 4) + 4) % 4;
  const night = s.night > 0.6;
  // fair weather, by season: spring flute, summer reed with a bell on top, autumn cello, winter music box
  const fair: Look[] = [
    { sky, mode: 'ionian', tempo: 1, lead: 'flute', leadOctave: 0, sparkle: 0, arp: 'wave', arpInst: 'harp', arpLow: 48, leadVol: 1, arpVol: 0.85, padVol: 0.6, bassVol: 0.7, fragments: false, echo: 0.45 },
    { sky, mode: 'ionian', tempo: 1.03, lead: 'reed', leadOctave: 0, sparkle: 0.28, arp: 'wave', arpInst: 'harp', arpLow: 48, leadVol: 1, arpVol: 1, padVol: 0.75, bassVol: 0.8, fragments: false, echo: 0.3 },
    { sky, mode: 'ionian', tempo: 0.95, lead: 'cello', leadOctave: -1, sparkle: 0, arp: 'sparse', arpInst: 'harp', arpLow: 48, leadVol: 1, arpVol: 0.9, padVol: 0.95, bassVol: 0.8, fragments: false, echo: 0.3 },
    { sky, mode: 'ionian', tempo: 0.9, lead: 'celesta', leadOctave: 0, sparkle: 0, arp: 'still', arpInst: 'harp', arpLow: 48, leadVol: 1, arpVol: 0.7, padVol: 0.55, bassVol: 0.55, fragments: false, echo: 0.2 },
  ];
  const look = { ...fair[season] };
  if (sky === 'rain') {
    look.mode = 'dorian';
    look.tempo *= 0.9;
    look.lead = season === 3 ? 'celesta' : 'piano';
    look.leadOctave = 0;
    look.sparkle = 0;
    look.arp = 'sparse';
    look.padVol *= 0.8;
    look.echo = 0.15;
  } else if (sky === 'fog') {
    look.mode = 'mixolydian';
    look.tempo *= 0.82;
    look.lead = 'celesta';
    look.leadOctave = 0;
    look.sparkle = 0;
    look.arp = null;
    look.padVol = 1;
    look.bassVol = 0.5;
    look.fragments = true;
    look.echo = 0.6;
  } else if (sky === 'storm') {
    look.mode = 'aeolian';
    look.tempo = 1.06;
    look.lead = 'cello';
    look.leadOctave = -1;
    look.sparkle = 0;
    look.arp = 'restless';
    look.arpInst = 'piano';
    look.arpLow = 45;
    look.arpVol = 0.6;
    look.padVol = 1;
    look.bassVol = 1;
    look.echo = 0;
  }
  if (night && sky !== 'storm') {
    // night: a music box (a soft piano in winter, when the day already has the music box)
    if (sky === 'clear') look.lead = season === 3 ? 'piano' : 'celesta';
    look.leadOctave = 0;
    look.sparkle = 0;
    if (look.arp === 'wave') look.arp = 'sparse';
    look.tempo *= 0.94;
    look.padVol *= 0.85;
  }
  return look;
}

interface PlanBar {
  bar: Bar;
  /** which layers this bar may use */
  tune: boolean;
  arp: boolean;
  /** first bar of a four-bar phrase: the look may change here */
  phraseStart: boolean;
  /** position inside the four-bar phrase */
  inPhrase: number;
  /** last bar of the piece: let everything ring */
  last?: boolean;
}

export type CycleKind = 'full' | 'short' | 'gentle' | 'bare';

/** One pass through the piece. Not every pass is the same, so it does not wear thin. */
export function planCycle(kind: CycleKind): PlanBar[] {
  const order: SectionName[] = kind === 'short' ? ['A1', 'A3'] : ['A1', 'A2', 'B', 'A3'];
  const out: PlanBar[] = [];
  const push = (bar: Bar, tune: boolean, arp: boolean, i: number) => out.push({ bar, tune, arp, phraseStart: i % 4 === 0, inPhrase: i % 4 });
  // two bars of the home chord to set sail
  push(HOME_BAR, false, true, 0);
  push(HOME_BAR, false, true, 1);
  let n = 0;
  order.forEach((name, si) => {
    const tune = !(kind === 'gentle' && si === 0);
    SECTIONS[name].forEach((bar) => push(bar, tune, kind !== 'bare', n++));
  });
  out.push({ bar: HOME_BAR, tune: false, arp: false, phraseStart: true, inPhrase: 0, last: true });
  return out;
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export class Music {
  private ctx: BaseAudioContext;
  private waves = new Map<InstName, PeriodicWave>();
  private buses = new Map<string, GainNode>();
  private layer: { lead: GainNode; arp: GainNode; pad: GainNode; bass: GainNode; bells: GainNode };
  private vibrato = new Map<InstName, GainNode>();
  private scene: Scene = { season: 0, night: 0, rain: 0, fog: 0, storm: 0 };
  private look: Look;
  private plan: PlanBar[] = [];
  private idx = 0;
  private nextT = 0;
  private started = false;
  private cycles = 0;
  /** when true the piece repeats without the quiet gaps (used by the offline check) */
  noRests = false;
  /** fixed pass type for checks; otherwise chosen at random */
  forceKind: CycleKind | null = null;
  /** the most recent phrase, for anyone who wants to show or test it */
  now: { sky: Sky; lead: InstName; mode: Mode; resting: boolean } = { sky: 'clear', lead: 'flute', mode: 'ionian', resting: true };

  constructor(ctx: BaseAudioContext, out: AudioNode) {
    this.ctx = ctx;
    this.look = lookFor(this.scene);
    const mk = (v: number) => {
      const g = ctx.createGain();
      g.gain.value = v;
      g.connect(out);
      return g;
    };
    this.layer = { lead: mk(1), arp: mk(0.85), pad: mk(0.6), bass: mk(0.7), bells: mk(1) };
    for (const name of Object.keys(INST) as InstName[]) {
      const d = INST[name];
      const n = d.wave.length + 1;
      const real = new Float32Array(n);
      const imag = new Float32Array(n);
      d.wave.forEach((a, i) => (imag[i + 1] = a));
      this.waves.set(name, ctx.createPeriodicWave(real, imag));
      if (d.vibrato) {
        const lfo = ctx.createOscillator();
        lfo.frequency.value = d.vibrato.rate;
        const depth = ctx.createGain();
        depth.gain.value = d.vibrato.cents;
        lfo.connect(depth);
        lfo.start();
        this.vibrato.set(name, depth);
      }
    }
  }

  /** instrument bus → filter → pan → its layer; built on first use */
  private bus(name: InstName, layer: keyof Music['layer']): GainNode {
    const key = name + ':' + layer;
    let g = this.buses.get(key);
    if (g) return g;
    const ctx = this.ctx;
    const d = INST[name];
    g = ctx.createGain();
    g.gain.value = d.level;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = d.lowpass;
    lp.Q.value = 0.3;
    const pan = ctx.createStereoPanner();
    pan.pan.value = d.pan;
    g.connect(lp).connect(pan).connect(this.layer[layer]);
    this.buses.set(key, g);
    return g;
  }

  setScene(s: Scene) {
    this.scene = s;
  }

  /** begin after a short breath (seconds) */
  start(delay = 2.5) {
    if (this.started) return;
    this.started = true;
    this.nextT = this.ctx.currentTime + delay;
    this.plan = [];
    this.idx = 0;
  }

  private note(inst: InstName, layer: keyof Music['layer'], midi: number, t: number, dur: number, vel: number) {
    const ctx = this.ctx;
    const d = INST[inst];
    const out = this.bus(inst, layer);
    const g = ctx.createGain();
    const v = Math.max(0.0001, vel);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + d.attack);
    let end: number;
    if (d.sustain === 0) {
      g.gain.setTargetAtTime(0, t + d.attack, d.decay);
      end = t + d.attack + d.decay * 6;
    } else {
      g.gain.setTargetAtTime(v * d.sustain, t + d.attack, d.decay);
      g.gain.setTargetAtTime(0, t + Math.max(dur, d.attack), d.release / 3);
      end = t + Math.max(dur, d.attack) + d.release * 2;
    }
    g.connect(out);
    const hz = midiToHz(midi);
    const voices = d.detune ? [-d.detune, d.detune] : [0];
    for (const cents of voices) {
      const o = ctx.createOscillator();
      o.setPeriodicWave(this.waves.get(inst)!);
      o.frequency.value = hz;
      o.detune.value = cents;
      const vib = this.vibrato.get(inst);
      if (vib) vib.connect(o.detune);
      o.connect(g);
      o.start(t);
      o.stop(end);
      o.onended = () => {
        o.disconnect();
        if (vib) {
          try { vib.disconnect(o.detune); } catch { /* already gone */ }
        }
        g.disconnect();
      };
    }
  }

  private pickKind(): CycleKind {
    if (this.forceKind) return this.forceKind;
    if (this.cycles === 0) return 'full';
    const r = Math.random();
    return r < 0.45 ? 'full' : r < 0.65 ? 'short' : r < 0.87 ? 'gentle' : 'bare';
  }

  /** seconds of quiet between two passes: the silence is part of the music */
  private restLength(): number {
    if (this.noRests) return 1.5;
    const base = rnd(22, 50);
    return base * (this.scene.night > 0.6 ? 1.5 : 1) * (skyOf(this.scene) === 'fog' ? 1.3 : 1);
  }

  private applyLook(look: Look, t: number) {
    this.look = look;
    const ramp = (g: GainNode, v: number) => g.gain.setTargetAtTime(v, t, 0.6);
    const quiet = 1 - 0.3 * Math.min(1, Math.max(0, this.scene.night));
    ramp(this.layer.lead, look.leadVol * quiet);
    ramp(this.layer.arp, look.arpVol * quiet);
    ramp(this.layer.pad, look.padVol * quiet);
    ramp(this.layer.bass, look.bassVol * quiet);
    ramp(this.layer.bells, quiet);
    this.now = { sky: look.sky, lead: look.lead, mode: look.mode, resting: false };
  }

  /**
   * Write notes into the future, up to `until` (context time). Call it often;
   * it only does work when a new bar is due.
   */
  pump(until = this.ctx.currentTime + 2.5) {
    if (!this.started) return;
    const now = this.ctx.currentTime;
    // if the page slept, do not try to catch up on bars that are already past
    if (this.nextT < now - 0.25) this.nextT = now + 0.2;
    let guard = 0;
    while (this.nextT < until && guard++ < 64) {
      if (this.idx >= this.plan.length) {
        if (this.plan.length) {
          // a pass just ended: rest, then begin another
          this.cycles++;
          this.plan = [];
          this.nextT += this.restLength();
          this.now = { ...this.now, resting: true };
          continue;
        }
        this.plan = planCycle(this.pickKind());
        this.idx = 0;
        this.applyLook(lookFor(this.scene), this.nextT);
      }
      const pb = this.plan[this.idx];
      if (pb.phraseStart && this.idx > 0) {
        const fresh = lookFor(this.scene);
        // the mode (major/minor colour) only turns at the big seams, every eight bars
        const seam = (this.idx - 2) % 8 === 0;
        if (!seam) {
          fresh.mode = this.look.mode;
          fresh.tempo = this.look.tempo;
        }
        this.applyLook(fresh, this.nextT);
      }
      this.nextT += this.bar(pb, this.nextT);
      this.idx++;
    }
  }

  /** schedule one bar starting at t; returns its length in seconds */
  private bar(pb: PlanBar, t: number): number {
    const L = this.look;
    const eighth = 60 / (BASE_TEMPO * L.tempo) / 3;
    const len = eighth * BAR_EIGHTHS * (pb.last ? 1.6 : 1);
    const human = () => rnd(-0.008, 0.008);
    const { bar } = pb;

    // held strings and bass
    const pad = padOf(bar, L.mode);
    const hold = pb.last ? len * 1.2 : len * 1.02;
    for (const m of pad.chord) this.note('strings', 'pad', m, t, hold, 0.9);
    this.note('bass', 'bass', pad.bass, t + 0.01, hold * 0.92, 0.9);

    // the harp figure
    if (pb.arp && L.arp) {
      const notes = arpOf(bar, L.mode, L.arp, L.arpLow);
      for (const n of notes) {
        const accent = n.at === 0 ? 1 : n.at === 3 ? 0.85 : 0.7;
        this.note(L.arpInst, 'arp', n.midi, t + n.at * eighth + human(), eighth, accent * rnd(0.85, 1));
      }
    }
    if (pb.last) {
      // a slow rising chord to close, like letting go of the tiller
      const notes = arpOf(bar, L.mode, 'wave', L.arpLow).slice(0, 4);
      notes.forEach((n, i) => this.note('harp', 'arp', n.midi + (i === 3 ? 12 : 0), t + i * eighth * 1.25, eighth * 2, 0.8 - i * 0.08));
    }

    // the tune
    const sing = pb.tune && !(L.fragments && pb.inPhrase >= 2);
    if (sing) {
      const mel = melodyOf(bar, L.mode, L.leadOctave);
      // each four-bar phrase swells toward its third bar
      const swell = 0.82 + 0.18 * Math.sin(((pb.inPhrase + 0.5) / 4) * Math.PI);
      for (const n of mel) {
        const at = t + n.at * eighth + human();
        const dur = n.len * eighth * 0.96;
        const stress = n.at === 0 ? 1 : n.at === 3 ? 0.92 : 0.84;
        this.note(L.lead, 'lead', n.midi, at, dur, swell * stress * rnd(0.92, 1));
        if (L.sparkle > 0 && n.len >= 2) this.note('celesta', 'bells', n.midi + 12, at + 0.01, dur, L.sparkle * stress);
      }
      // now and then a small bell answers the end of a phrase
      if (pb.inPhrase === 3 && mel.length && Math.random() < L.echo) {
        const tail = mel.slice(-2);
        tail.forEach((n, i) => this.note('celesta', 'bells', n.midi + (L.leadOctave < 0 ? 24 : 12), t + (BAR_EIGHTHS - 2 + i) * eighth + 0.02, eighth, 0.32));
      }
    }
    return len;
  }
}
