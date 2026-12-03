// Sound made entirely in code (no audio files): a soft sea-and-wind bed
// and small chimes when something notable happens.
type Tone = 'trade' | 'piracy' | 'weather' | 'port' | 'crew' | 'faction' | 'player' | 'world';

export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sea: GainNode | null = null;
  private wind: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private lastChime = 0;
  enabled = true;

  /** must be called from a click or key press (browsers require a gesture) */
  start() {
    if (this.ctx || !this.enabled) return;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    try {
      const ctx = (this.ctx = new AC());
      const master = (this.master = ctx.createGain());
      master.gain.value = 0;
      master.connect(ctx.destination);
      master.gain.linearRampToValueAtTime(0.5, ctx.currentTime + 4);

      // one long buffer of soft (brownish) noise feeds both layers
      const len = ctx.sampleRate * 6;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.2;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;

      // sea: low rumble that swells like slow waves
      const seaFilter = ctx.createBiquadFilter();
      seaFilter.type = 'lowpass';
      seaFilter.frequency.value = 420;
      const sea = (this.sea = ctx.createGain());
      sea.gain.value = 0.34;
      const swell = ctx.createOscillator();
      swell.frequency.value = 0.11;
      const swellAmt = ctx.createGain();
      swellAmt.gain.value = 0.16;
      swell.connect(swellAmt).connect(sea.gain);
      noise.connect(seaFilter).connect(sea).connect(master);

      // wind: airy band that rises with bad weather
      const windFilter = (this.windFilter = ctx.createBiquadFilter());
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 700;
      windFilter.Q.value = 0.6;
      const wind = (this.wind = ctx.createGain());
      wind.gain.value = 0.05;
      const gust = ctx.createOscillator();
      gust.frequency.value = 0.07;
      const gustAmt = ctx.createGain();
      gustAmt.gain.value = 180;
      gust.connect(gustAmt).connect(windFilter.frequency);
      noise.connect(windFilter).connect(wind).connect(master);

      noise.start();
      swell.start();
      gust.start();
    } catch {
      this.ctx = null;
    }
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (on) this.start();
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(on ? 0.5 : 0, this.ctx.currentTime, 0.4);
  }

  /** storm 0..1 (how rough the weather is where the camera looks), night 0..1 */
  setMood(storm: number, paused: boolean) {
    if (!this.ctx || !this.wind || !this.sea || !this.windFilter) return;
    const t = this.ctx.currentTime;
    this.wind.gain.setTargetAtTime(paused ? 0.02 : 0.05 + storm * 0.3, t, 1.5);
    this.sea.gain.setTargetAtTime(paused ? 0.2 : 0.34 + storm * 0.2, t, 1.5);
  }

  private bell(freq: number, when: number, vol: number, dur: number, type: OscillatorType = 'sine') {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(vol, when + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g).connect(this.master!);
    o.start(when);
    o.stop(when + dur + 0.05);
  }

  /** a small musical cue for a chronicle event; weight 1..3 */
  chime(tone: Tone, weight: number) {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    if (now - this.lastChime < (weight >= 3 ? 0.3 : 1.4)) return;
    this.lastChime = now;
    const v = 0.05 + weight * 0.025;
    // a pentatonic scale keeps every cue consonant with the others
    const P = [392, 440, 523.25, 587.33, 659.25, 784, 880];
    if (tone === 'piracy') {
      this.bell(110, now, v * 1.6, 1.2, 'triangle');
      this.bell(164.8, now + 0.09, v, 1.0, 'triangle');
    } else if (tone === 'weather') {
      this.bell(196, now, v, 1.6);
      this.bell(293.66, now + 0.2, v * 0.7, 1.6);
    } else if (tone === 'player') {
      [2, 4, 5, 6].forEach((i, k) => this.bell(P[i], now + k * 0.09, v, 1.4));
    } else if (tone === 'trade') {
      this.bell(P[4], now, v, 0.5);
      this.bell(P[6], now + 0.08, v * 0.8, 0.7);
    } else {
      this.bell(P[1], now, v, 1.1);
      this.bell(P[3], now + 0.14, v * 0.8, 1.3);
    }
  }

  /** tiny tick for buttons */
  click() {
    if (!this.ctx || !this.enabled) return;
    this.bell(1200, this.ctx.currentTime, 0.025, 0.06, 'triangle');
  }
}
