// Offline loudness check (dev only; opened by scripts/audio-check.mjs through audio-check.html).
// Nobody on the build server can listen, so this renders each variation of the music and a
// worst-case pile-up of sound effects into memory and measures them: peak level, average
// level, clipped samples, sudden jumps (clicks) and silent stretches.
import { AudioRig, sceneFor } from './index';
import type { Sky } from './music';

interface Report {
  name: string;
  seconds: number;
  peak: number;
  rmsDb: number;
  clipped: number;
  maxJump: number;
  /** quietest and loudest one-second window, dBFS */
  quietDb: number;
  loudDb: number;
}

const db = (v: number) => (v > 0 ? 20 * Math.log10(v) : -120);

function measure(name: string, buf: AudioBuffer, skip = 0.5): Report {
  let peak = 0, sum = 0, n = 0, clipped = 0, maxJump = 0;
  const sr = buf.sampleRate;
  const start = Math.floor(skip * sr);
  const win = sr;
  let quiet = Infinity, loud = 0;
  for (let ch = 0; ch < buf.numberOfChannels; ch++) {
    const d = buf.getChannelData(ch);
    let wsum = 0;
    for (let i = start; i < d.length; i++) {
      const v = d[i];
      const a = Math.abs(v);
      if (a > peak) peak = a;
      if (a >= 0.999) clipped++;
      sum += v * v;
      n++;
      if (i > start) {
        const j = Math.abs(v - d[i - 1]);
        if (j > maxJump) maxJump = j;
      }
      wsum += v * v;
      if ((i - start + 1) % win === 0) {
        const r = Math.sqrt(wsum / win);
        if (r < quiet) quiet = r;
        if (r > loud) loud = r;
        wsum = 0;
      }
    }
  }
  return { name, seconds: buf.duration, peak: +peak.toFixed(4), rmsDb: +db(Math.sqrt(sum / Math.max(1, n))).toFixed(1), clipped, maxJump: +maxJump.toFixed(4), quietDb: +db(quiet).toFixed(1), loudDb: +db(loud).toFixed(1) };
}

async function renderMusic(season: number, sky: Sky, night: number, seconds: number, raw: boolean): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.floor(44100 * seconds), 44100);
  const rig = new AudioRig(ctx, raw);
  rig.setVolumes(1, 0);
  rig.musicBus.gain.value = 1;
  rig.sfxBus.gain.value = 0;
  rig.music.noRests = true;
  rig.music.forceKind = 'full';
  rig.music.setScene(sceneFor(season, sky, night));
  rig.music.start(0.2);
  rig.music.pump(seconds);
  return ctx.startRendering();
}

/** everything at once, at full volume: a storm overhead, guns, coins, bells and thunder as fast as they are allowed */
async function renderPileUp(seconds: number, raw: boolean): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.floor(44100 * seconds), 44100);
  const rig = new AudioRig(ctx, raw);
  rig.setVolumes(1, 1);
  rig.musicBus.gain.value = 1;
  rig.sfxBus.gain.value = 1;
  rig.music.noRests = true;
  rig.music.forceKind = 'full';
  rig.music.setScene(sceneFor(1, 'storm'));
  rig.music.start(0.2);
  rig.music.pump(seconds);
  rig.sfx.setAmbience({ storm: 1, rain: 1, wind: 1, near: 1, paused: false });
  const tones = ['trade', 'piracy', 'weather', 'port', 'player'] as const;
  let k = 0;
  for (let t = 0.3; t < seconds - 0.2; t += 0.1) {
    void ctx.suspend(t).then(() => {
      rig.sfx.pump();
      rig.sfx.coins(1, 1.5, 0.3);
      rig.sfx.cannon(1);
      rig.sfx.thunder(1, 0, 2.5);
      rig.sfx.crate(1);
      rig.sfx.chime(tones[k++ % tones.length], 3);
      rig.sfx.click();
      void ctx.resume();
    });
  }
  return ctx.startRendering();
}

async function run() {
  const out: Report[] = [];
  const skies: Sky[] = ['clear', 'rain', 'fog', 'storm'];
  const seasons = ['spring', 'summer', 'autumn', 'winter'];
  const quick = new URLSearchParams(location.search).has('quick');
  const len = quick ? 30 : 84;
  for (let s = 0; s < 4; s++) {
    for (const sky of skies) {
      if (quick && s > 0 && sky !== 'clear') continue;
      out.push(measure(`music ${seasons[s]} ${sky}`, await renderMusic(s, sky, 0, len, false), 3));
    }
  }
  out.push(measure('music summer clear night', await renderMusic(1, 'clear', 1, len, false), 3));
  out.push(measure('music summer clear (before limiter)', await renderMusic(1, 'clear', 0, len, true), 3));
  out.push(measure('music summer storm (before limiter)', await renderMusic(1, 'storm', 0, len, true), 3));
  out.push(measure('pile-up: everything at once', await renderPileUp(30, false), 1));
  out.push(measure('pile-up (before limiter)', await renderPileUp(30, true), 1));
  (window as unknown as { __audioReport: Report[] }).__audioReport = out;
  document.body.textContent = JSON.stringify(out, null, 1);
}

run().catch((err) => {
  (window as unknown as { __audioError: string }).__audioError = String(err?.stack ?? err);
});
