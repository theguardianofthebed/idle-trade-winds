// Everything you hear. Music and sound effects are made in code (no audio files),
// each has its own volume, and the sum passes through a limiter so that many
// sounds at once get quieter instead of tearing.
import type { FxEvent, Vec2 } from '../../sim';
import { Music, type Scene, type Sky } from './music';
import { Sfx, type Ambience, type ChimeTone } from './sfx';

export type { Scene, Sky } from './music';
export type { Ambience } from './sfx';

/** what the listener is looking at, for deciding which sounds are near */
export interface Ear {
  focus: Vec2;
  /** camera distance from the focus point (about 100 = close, 2000 = whole map) */
  dist: number;
  /** ship the player has selected or is following, if any: its sounds always come through */
  shipId: string | null;
  /** game speed multiplier (1, 3, 8, 24) */
  speed: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** a made-up scene that produces a given season and sky (daytime) */
export function sceneFor(season: number, sky: Sky, night = 0): Scene {
  return { season, night, rain: sky === 'rain' ? 0.7 : 0, fog: sky === 'fog' ? 0.8 : 0, storm: sky === 'storm' ? 0.8 : 0 };
}

/** a soft, short room: noise that fades and darkens */
function roomImpulse(ctx: BaseAudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * 2.6);
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const dark = 0.3 + 0.62 * Math.min(1, t / 1.4);
      lp += (Math.random() * 2 - 1 - lp) * (1 - dark);
      d[i] = lp * Math.exp(-t / 0.52) * Math.min(1, t / 0.012);
    }
  }
  return buf;
}

/**
 * The whole sound graph on a given audio context. Works on a live context (the game)
 * and on an offline one (scripts/audio-check, which measures loudness and clipping).
 */
export class AudioRig {
  readonly ctx: BaseAudioContext;
  readonly master: GainNode;
  readonly musicBus: GainNode;
  readonly sfxBus: GainNode;
  music: Music;
  readonly sfx: Sfx;
  private musicOut: GainNode;
  private trim: GainNode;

  /** `raw` leaves the limiter out, so a check can measure how hot the mix is before it */
  constructor(ctx: BaseAudioContext, raw = false) {
    this.ctx = ctx;
    this.trim = ctx.createGain();
    // limiter: in normal play the mix stays far below it and passes untouched;
    // only a rare pile-up of loud sounds gets squeezed instead of tearing.
    // (The browser's compressor adds its own make-up gain, about +2 dB at these
    // settings, which the master level below takes back.)
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -4;
    limiter.knee.value = 2;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.15;
    limiter.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.connect(this.trim);
    this.trim.gain.value = 0.78;
    this.trim.connect(raw ? ctx.destination : limiter);

    const room = ctx.createConvolver();
    room.buffer = roomImpulse(ctx);
    const roomOut = ctx.createGain();
    roomOut.gain.value = 0.55;
    room.connect(roomOut).connect(this.master);

    // music: volume first, then dry + a share into the room
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.7;
    this.musicBus.connect(this.master);
    const musicSend = ctx.createGain();
    musicSend.gain.value = 0.42;
    this.musicBus.connect(musicSend).connect(room);

    // effects: a dry path, and a path that also rings in the room (thunder, bells, guns)
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 0.7;
    this.sfxBus.connect(this.master);
    const wetIn = ctx.createGain();
    wetIn.gain.value = 1;
    wetIn.connect(this.sfxBus);
    const sfxSend = ctx.createGain();
    sfxSend.gain.value = 0.3;
    const sfxSendVol = ctx.createGain();
    sfxSendVol.gain.value = 0.7;
    this.sfxSendVol = sfxSendVol;
    wetIn.connect(sfxSend).connect(sfxSendVol).connect(room);

    this.musicOut = ctx.createGain();
    this.musicOut.connect(this.musicBus);
    this.music = new Music(ctx, this.musicOut);
    this.sfx = new Sfx(ctx, this.sfxBus, wetIn);
  }

  private sfxSendVol: GainNode;

  /** fade out whatever is playing and begin the piece afresh (used when previewing a variation) */
  restartMusic(scene: Scene, delay = 0.7) {
    const t = this.ctx.currentTime;
    const old = this.musicOut;
    old.gain.setTargetAtTime(0, t, 0.12);
    setTimeout(() => old.disconnect(), 4000);
    this.musicOut = this.ctx.createGain();
    this.musicOut.connect(this.musicBus);
    this.music = new Music(this.ctx, this.musicOut);
    this.music.setScene(scene);
    this.music.start(delay);
  }

  setVolumes(music: number, sfx: number) {
    const t = this.ctx.currentTime;
    this.musicBus.gain.setTargetAtTime(clamp01(music), t, 0.15);
    this.sfxBus.gain.setTargetAtTime(clamp01(sfx), t, 0.15);
    this.sfxSendVol.gain.setTargetAtTime(clamp01(sfx), t, 0.15);
  }
}

export class Sound {
  private rig: AudioRig | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  enabled = true;
  musicVol = 0.7;
  sfxVol = 0.7;
  /** when set, the music plays this season/sky instead of following the world (the "listen" buttons in the menu) */
  private preview: { season: number; sky: Sky } | null = null;
  private lastScene: Scene = { season: 0, night: 0, rain: 0, fog: 0, storm: 0 };

  /** must be called from a click or key press (browsers require a gesture) */
  start() {
    if (this.rig || !this.enabled) return;
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    try {
      const ctx = new AC();
      const rig = (this.rig = new AudioRig(ctx));
      rig.master.gain.value = 0;
      rig.master.gain.linearRampToValueAtTime(1, ctx.currentTime + 3);
      rig.setVolumes(this.musicVol, this.sfxVol);
      rig.music.start(2.5);
      // a timer, not the frame loop, so the music keeps time even when the window is busy
      this.timer = setInterval(() => {
        rig.music.pump();
        rig.sfx.pump();
      }, 200);
      // some systems start the context asleep until the first gesture is over
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    } catch (err) {
      console.warn('sound could not start', err);
      this.rig = null;
    }
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (on) this.start();
    const rig = this.rig;
    if (!rig) return;
    rig.master.gain.cancelScheduledValues(rig.ctx.currentTime);
    rig.master.gain.setTargetAtTime(on ? 1 : 0, rig.ctx.currentTime, 0.3);
  }

  setVolumes(music: number, sfx: number) {
    this.musicVol = clamp01(music);
    this.sfxVol = clamp01(sfx);
    this.rig?.setVolumes(this.musicVol, this.sfxVol);
  }

  /** the weather, season and hour where the player is looking */
  setScene(scene: Scene, amb: Ambience) {
    this.lastScene = scene;
    if (!this.rig) return;
    this.rig.music.setScene(this.preview ? sceneFor(this.preview.season, this.preview.sky) : scene);
    this.rig.sfx.setAmbience(amb);
  }

  /** play one variation right away, or (null) go back to following the world */
  setPreview(p: { season: number; sky: Sky } | null) {
    this.preview = p;
    if (!this.rig) return;
    this.rig.restartMusic(p ? sceneFor(p.season, p.sky) : this.lastScene);
    this.rig.music.pump();
  }
  getPreview() {
    return this.preview;
  }

  /** what is the music doing right now (for the debug console and tests) */
  nowPlaying() {
    return this.rig?.music.now ?? null;
  }

  /**
   * Turn this frame's happenings into sound. Only what is near the view (or belongs to
   * the selected ship) is heard, and of each kind only the nearest one per frame.
   */
  hear(fx: readonly FxEvent[], ear: Ear) {
    const rig = this.rig;
    if (!rig || !this.enabled || !fx.length) return;
    const reach = Math.max(520, ear.dist * 0.95);
    // the whole map in view: everything is a little farther away
    const far = clamp01((ear.dist - 300) / 1900);
    const zoom = 1 - 0.5 * far;
    const best: Partial<Record<FxEvent['kind'], { v: number; e: FxEvent; d: number }>> = {};
    for (const e of fx) {
      const d = Math.hypot(e.pos.x - ear.focus.x, e.pos.y - ear.focus.y);
      const range = e.kind === 'lightning' ? reach * 1.6 : reach;
      let v = clamp01(1 - d / range) * zoom;
      if (e.shipId && e.shipId === ear.shipId) v = Math.max(v, 0.8);
      const cur = best[e.kind];
      if (!cur || v > cur.v) best[e.kind] = { v, e, d };
    }
    // at high speed the same things happen many times a second: let each kind rest longer
    const slow = 1 + Math.log2(Math.max(1, ear.speed)) * 0.55;
    const c = best.coins;
    if (c && c.v > 0.1) rig.sfx.coins(c.v, c.e.power ?? 0.5, 1 * slow);
    const tr = best.trade;
    // cargo knocks are a close-up detail: only when the view is near a quay
    if (tr && tr.v > 0.45 && ear.dist < 900 && ear.speed <= 8) rig.sfx.crate(tr.v);
    const cb = best.combat;
    if (cb && cb.v > 0.08) rig.sfx.cannon(cb.v * Math.min(1, 0.6 + (cb.e.power ?? 1) * 0.4));
    const li = best.lightning;
    // a storm flashes often; thunder answers only now and then
    if (li && li.v > 0.08) rig.sfx.thunder(li.v, Math.min(2.5, li.d / 700), (5 + Math.random() * 6) * slow);
  }

  /** a small musical cue for a chronicle event; weight 1..3 */
  chime(tone: ChimeTone, weight: number) {
    if (!this.rig || !this.enabled) return;
    this.rig.sfx.chime(tone, weight);
  }

  /** tiny tick for buttons */
  click() {
    if (!this.rig || !this.enabled) return;
    this.rig.sfx.click();
  }

  dispose() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
