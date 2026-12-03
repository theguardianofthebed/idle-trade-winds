// Sound effects, all made in code: the sea, wind, rain, thunder, coins, cannon,
// cargo knocks and the small bells that mark notable events.
//
// Two promises: never loud, and never torn. Each kind of sound has a rest time
// before it may play again, only a handful of one-shot sounds may ring at once,
// and everything passes through the limiter in index.ts.

export type ChimeTone = 'trade' | 'piracy' | 'weather' | 'port' | 'crew' | 'faction' | 'player' | 'world';

export interface Ambience {
  /** 0..1 each, weather where the player is looking */
  storm: number;
  rain: number;
  /** 0..1 wind strength */
  wind: number;
  /** 0 = whole map in view, 1 = close to the water */
  near: number;
  paused: boolean;
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const MAX_VOICES = 10;

export class Sfx {
  private ctx: BaseAudioContext;
  private dry: AudioNode;
  private wet: AudioNode;
  private brown: AudioBuffer;
  private white: AudioBuffer;
  private sea: GainNode;
  private wind: GainNode;
  private windFilter: BiquadFilterNode;
  private rain: GainNode;
  private live: number[] = [];
  private rest: Record<string, number> = {};
  private nextWash = 0;
  private amb: Ambience = { storm: 0, rain: 0, wind: 0.4, near: 0.3, paused: false };

  /** dry goes straight to the listener, wet also passes through the room sound */
  constructor(ctx: BaseAudioContext, dry: AudioNode, wet: AudioNode) {
    this.ctx = ctx;
    this.dry = dry;
    this.wet = wet;
    const sr = ctx.sampleRate;

    // soft (brown) noise for the sea, wind and thunder
    this.brown = ctx.createBuffer(1, Math.floor(sr * 6), sr);
    const b = this.brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < b.length; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      b[i] = last * 3.2;
    }
    // bright (white) noise for rain, surf and clinks
    this.white = ctx.createBuffer(1, Math.floor(sr * 3), sr);
    const wh = this.white.getChannelData(0);
    for (let i = 0; i < wh.length; i++) wh[i] = Math.random() * 2 - 1;

    const loop = (buf: AudioBuffer) => {
      const n = ctx.createBufferSource();
      n.buffer = buf;
      n.loop = true;
      n.start();
      return n;
    };
    const brown = loop(this.brown);
    const white = loop(this.white);

    // sea: a low bed that breathes like slow waves
    const seaFilter = ctx.createBiquadFilter();
    seaFilter.type = 'lowpass';
    seaFilter.frequency.value = 420;
    this.sea = ctx.createGain();
    this.sea.gain.value = 0.2;
    const swell = ctx.createOscillator();
    swell.frequency.value = 0.11;
    const swellAmt = ctx.createGain();
    swellAmt.gain.value = 0.07;
    swell.connect(swellAmt).connect(this.sea.gain);
    swell.start();
    brown.connect(seaFilter).connect(this.sea).connect(dry);

    // wind: an airy band that rises with the weather
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 700;
    this.windFilter.Q.value = 0.6;
    this.wind = ctx.createGain();
    this.wind.gain.value = 0.03;
    const gust = ctx.createOscillator();
    gust.frequency.value = 0.07;
    const gustAmt = ctx.createGain();
    gustAmt.gain.value = 180;
    gust.connect(gustAmt).connect(this.windFilter.frequency);
    gust.start();
    brown.connect(this.windFilter).connect(this.wind).connect(dry);

    // rain: a soft hiss, silent until it rains where you look
    const rainHi = ctx.createBiquadFilter();
    rainHi.type = 'highpass';
    rainHi.frequency.value = 2400;
    const rainLo = ctx.createBiquadFilter();
    rainLo.type = 'lowpass';
    rainLo.frequency.value = 8500;
    this.rain = ctx.createGain();
    this.rain.gain.value = 0;
    white.connect(rainHi).connect(rainLo).connect(this.rain).connect(dry);
  }

  setAmbience(a: Ambience) {
    this.amb = a;
    const t = this.ctx.currentTime;
    const hush = a.paused ? 0.55 : 1;
    const close = 0.55 + 0.45 * a.near;
    this.sea.gain.setTargetAtTime((0.2 + a.storm * 0.14) * hush * close, t, 1.5);
    this.wind.gain.setTargetAtTime((0.02 + a.wind * 0.03 + a.storm * 0.16) * hush, t, 1.5);
    this.windFilter.frequency.setTargetAtTime(600 + a.storm * 500, t, 2);
    this.rain.gain.setTargetAtTime(Math.min(1, a.rain + a.storm * 0.8) * 0.085 * hush * close, t, 1.2);
  }

  /** may a one-shot of this kind start now? (rest time per kind, and a cap on how many ring at once) */
  private claim(kind: string, restFor: number, ringFor: number): boolean {
    const now = this.ctx.currentTime;
    if ((this.rest[kind] ?? -1) > now) return false;
    this.live = this.live.filter((end) => end > now);
    if (this.live.length >= MAX_VOICES) return false;
    this.rest[kind] = now + restFor;
    this.live.push(now + ringFor);
    return true;
  }

  private noise(buf: AudioBuffer, t: number, dur: number): AudioBufferSourceNode {
    const n = this.ctx.createBufferSource();
    n.buffer = buf;
    n.loop = true;
    n.start(t, Math.random() * (buf.duration - 0.1));
    n.stop(t + dur);
    return n;
  }

  /** an envelope: silent → peak after `attack` → fades with time constant `decay` */
  private env(t: number, peak: number, attack: number, decay: number, out: AudioNode): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(Math.max(0.00001, peak), t + attack);
    g.gain.setTargetAtTime(0, t + attack, decay);
    g.connect(out);
    return g;
  }

  private tone(freq: number, t: number, peak: number, attack: number, decay: number, out: AudioNode, type: OscillatorType = 'sine'): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = this.env(t, peak, attack, decay, out);
    o.connect(g);
    o.start(t);
    o.stop(t + attack + decay * 7);
    o.onended = () => { o.disconnect(); g.disconnect(); };
    return o;
  }

  /** call often: now and then a wave washes past */
  pump() {
    const now = this.ctx.currentTime;
    if (now < this.nextWash) return;
    const a = this.amb;
    this.nextWash = now + rnd(5, 11) / (1 + a.storm * 0.8);
    if (a.paused) return;
    this.wash(now + 0.05, (0.018 + 0.03 * a.near) * (1 + a.storm * 0.8));
  }

  private wash(t: number, peak: number) {
    const ctx = this.ctx;
    const up = rnd(1.2, 2);
    const down = rnd(2.4, 3.6);
    const n = this.noise(this.white, t, up + down + 0.2);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.7;
    bp.frequency.setValueAtTime(420, t);
    bp.frequency.linearRampToValueAtTime(rnd(1100, 1500), t + up);
    bp.frequency.linearRampToValueAtTime(520, t + up + down);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + up);
    g.gain.linearRampToValueAtTime(0, t + up + down);
    n.connect(bp).connect(g).connect(this.dry);
    n.onended = () => { n.disconnect(); bp.disconnect(); g.disconnect(); };
  }

  /** coins counted out on a quay; vol 0..1 (how near), size 0..1.5 (how good the sale) */
  coins(vol: number, size: number, restFor = 1) {
    if (!this.claim('coins', restFor, 0.7)) return;
    const count = Math.min(7, 3 + Math.round(size * 2 + rnd(0, 1.4)));
    let t = this.ctx.currentTime + 0.01;
    for (let i = 0; i < count; i++) {
      const f = rnd(2300, 4100);
      const v = vol * 0.03 * rnd(0.55, 1);
      // a small metal disc rings at uneven overtones
      this.tone(f, t, v, 0.002, rnd(0.03, 0.06), this.dry);
      this.tone(f * 2.32, t, v * 0.5, 0.002, rnd(0.02, 0.035), this.dry);
      this.tone(f * 3.86, t, v * 0.22, 0.001, 0.015, this.dry);
      t += rnd(0.035, 0.11);
    }
  }

  /** two soft knocks: cargo going aboard */
  crate(vol: number) {
    if (!this.claim('crate', 2.5, 0.4)) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + 0.01;
    for (let i = 0; i < 2; i++) {
      const t = t0 + i * rnd(0.09, 0.16);
      const n = this.noise(this.brown, t, 0.3);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = rnd(210, 320);
      bp.Q.value = 2.2;
      const g = this.env(t, vol * 0.2 * (i ? 0.7 : 1), 0.003, 0.03, this.dry);
      n.connect(bp).connect(g);
      n.onended = () => { n.disconnect(); bp.disconnect(); g.disconnect(); };
    }
  }

  /** a distant gun */
  cannon(vol: number) {
    if (!this.claim('cannon', 0.6, 0.8)) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.01;
    const o = this.tone(rnd(95, 120), t, vol * 0.22, 0.004, 0.09, this.wet);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.25);
    const n = this.noise(this.white, t, 0.5);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 520;
    const g = this.env(t, vol * 0.1, 0.003, 0.06, this.wet);
    n.connect(lp).connect(g);
    n.onended = () => { n.disconnect(); lp.disconnect(); g.disconnect(); };
  }

  /** thunder after a lightning flash; vol 0..1, delay in seconds (farther = later) */
  thunder(vol: number, delay: number, restFor = 7) {
    if (!this.claim('thunder', restFor, delay + 4)) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.02 + delay;
    const len = rnd(3, 4.4);
    const n = this.noise(this.brown, t, len + 0.5);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(rnd(240, 340), t);
    lp.frequency.exponentialRampToValueAtTime(70, t + len);
    const g = this.env(t, vol * 0.4, 0.09, len / 4.5, this.wet);
    // the roll: a slow uneven tremble
    const roll = ctx.createOscillator();
    roll.frequency.value = rnd(5, 8);
    const rollAmt = ctx.createGain();
    rollAmt.gain.value = vol * 0.08;
    roll.connect(rollAmt).connect(g.gain);
    roll.start(t);
    roll.stop(t + len);
    n.connect(lp).connect(g);
    n.onended = () => { n.disconnect(); lp.disconnect(); g.disconnect(); rollAmt.disconnect(); };
    if (vol > 0.6) {
      // close by, the crack comes first
      const c = this.noise(this.white, t, 0.5);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1300;
      bp.Q.value = 0.8;
      const cg = this.env(t, (vol - 0.5) * 0.14, 0.006, 0.07, this.wet);
      c.connect(bp).connect(cg);
      c.onended = () => { c.disconnect(); bp.disconnect(); cg.disconnect(); };
    }
  }

  private bell(freq: number, when: number, vol: number, dur: number, type: OscillatorType = 'sine') {
    this.tone(freq, when, vol, 0.012, dur / 5, this.wet, type);
  }

  /**
   * A small musical cue for a chronicle event; weight 1..3.
   * Only D, E, G and A are used: those four notes belong to every mode the music
   * plays in, so a cue can never clash with the tune.
   */
  chime(tone: ChimeTone, weight: number) {
    if (!this.claim('chime', weight >= 3 ? 0.4 : 1.6, 1.4)) return;
    const now = this.ctx.currentTime + 0.01;
    const v = 0.022 + weight * 0.011;
    const D5 = 587.33, E5 = 659.25, G5 = 783.99, A5 = 880, D6 = 1174.66;
    if (tone === 'piracy') {
      this.bell(110, now, v * 1.5, 1.2, 'triangle');
      this.bell(146.83, now + 0.09, v, 1.0, 'triangle');
    } else if (tone === 'weather') {
      this.bell(196, now, v, 1.6);
      this.bell(293.66, now + 0.2, v * 0.7, 1.6);
    } else if (tone === 'player') {
      [D5, G5, A5, D6].forEach((f, k) => this.bell(f, now + k * 0.09, v, 1.4));
    } else if (tone === 'trade') {
      this.bell(A5, now, v, 0.5);
      this.bell(D6, now + 0.08, v * 0.8, 0.7);
    } else {
      this.bell(E5, now, v, 1.1);
      this.bell(A5, now + 0.14, v * 0.8, 1.3);
    }
  }

  /** tiny tick for buttons */
  click() {
    if (!this.claim('click', 0.04, 0.08)) return;
    this.tone(1200, this.ctx.currentTime, 0.014, 0.003, 0.012, this.dry, 'triangle');
  }
}
