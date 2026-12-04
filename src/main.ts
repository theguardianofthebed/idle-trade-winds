// Entry point: builds the world, the 3D stage and the interface, then runs the loop.
import '@fontsource/gowun-batang/400.css';
import '@fontsource/gowun-batang/700.css';
import '@fontsource/cormorant-garamond/500.css';
import '@fontsource/cormorant-garamond/600.css';
import '@fontsource-variable/noto-sans-kr/index.css';
import './ui/styles.css';
import { TICK, createWorld, deserialize, serialize, stepWorld } from './sim';
import type { Selection, World } from './sim';
import { App, type AppHost, type RendererLike, type Settings } from './ui/app';

const SAVE_KEY = 'ltw.world.v3';
const SETTINGS_KEY = 'ltw.settings.v1';
const FRESH_KEY = 'ltw.fresh';

/** what the 3D module gives back (see src/render/index.ts) */
interface Renderer3D extends RendererLike {
  frame(world: World, realDt: number, timeScale: number): void;
  resize(): void;
  dispose(): void;
}
interface RenderModule {
  createRenderer(opts: {
    container: HTMLElement;
    world: World;
    lang: 'en' | 'ko';
    quality?: 'low' | 'medium' | 'high';
    onPick?: (sel: Selection) => void;
    onHover?: (sel: Selection) => void;
  }): Renderer3D;
}

function loadSettings(): Settings {
  const def: Settings = {
    lang: navigator.language?.toLowerCase().startsWith('ko') ? 'ko' : 'en',
    quality: 'medium',
    lanes: true,
    danger: false,
    labels: true,
    cinema: false,
    mine: true,
    feedOpen: true,
    seenIntro: false,
    sound: true,
    musicVol: 0.7,
    sfxVol: 0.7,
  };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { ...def, ...JSON.parse(raw) };
  } catch {
    /* first run */
  }
  return def;
}

function loadWorld(): { world: World; loadedDay: number | null } {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) {
      const w = deserialize(raw);
      if (w) return { world: w, loadedDay: Math.floor(w.t / 24) };
    }
  } catch {
    /* fall through to a new world */
  }
  let seed: number | undefined;
  try {
    if (localStorage.getItem(FRESH_KEY)) {
      seed = (Date.now() % 2147483000) + 1;
      localStorage.removeItem(FRESH_KEY);
    }
  } catch {
    /* ignore */
  }
  const world = createWorld(seed);
  // let the sea find its rhythm before anyone looks: four quiet days of trade
  for (let i = 0; i < 960; i++) {
    stepWorld(world, TICK);
    world.fx.length = 0;
  }
  return { world, loadedDay: null };
}

async function boot() {
  const appEl = document.getElementById('app')!;
  appEl.innerHTML = `<div id="stage"></div><div id="ui"></div>`;
  const stage = document.getElementById('stage')!;
  const uiRoot = document.getElementById('ui')!;

  const settings = loadSettings();
  const { world, loadedDay } = loadWorld();

  const saveWorld = () => {
    try {
      localStorage.setItem(SAVE_KEY, serialize(world));
    } catch (err) {
      console.warn('save failed', err);
    }
  };
  const saveSettings = () => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      /* ignore */
    }
  };

  let app: App | null = null;
  let renderer: Renderer3D | null = null;
  const noGl = new URLSearchParams(location.search).has('nogl');
  if (!noGl) {
    try {
      const mods = import.meta.glob<RenderModule>('./render/index.ts');
      const load = mods['./render/index.ts'];
      if (load) {
        const mod = await load();
        renderer = mod.createRenderer({
          container: stage,
          world,
          lang: settings.lang,
          quality: settings.quality,
          onPick: (sel) => app?.pick(sel),
          onHover: (sel) => app?.hover(sel),
        });
      }
    } catch (err) {
      console.error('3D renderer failed to start', err);
      renderer = null;
    }
  }
  if (!renderer) stage.classList.add('fallback');

  const host: AppHost = {
    world,
    renderer,
    settings,
    loadedDay,
    saveSettings,
    saveWorld,
    newWorld: () => {
      try {
        localStorage.removeItem(SAVE_KEY);
        localStorage.setItem(FRESH_KEY, '1');
      } catch {
        /* ignore */
      }
      discardOnExit = true;
      location.reload();
    },
  };
  let discardOnExit = false;
  app = new App(uiRoot, host);

  window.addEventListener('resize', () => renderer?.resize());
  window.addEventListener('beforeunload', () => {
    if (!discardOnExit) saveWorld();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !discardOnExit) saveWorld();
  });

  let last = performance.now();
  let simErrors = 0;
  let savedDay = Math.floor(world.t / 24);
  let lastSave = performance.now();
  let savePending = false;
  const frame = (now: number) => {
    const realDt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    const scale = app!.timeScale();
    const hours = realDt * scale;
    if (hours > 0) {
      const steps = Math.min(40, Math.ceil(hours / TICK));
      const each = hours / steps;
      try {
        for (let i = 0; i < steps; i++) stepWorld(world, each);
      } catch (err) {
        // one bad tick must not freeze the whole game: report it and carry on with the next frame
        if (simErrors++ < 5) console.error('simulation step failed', err);
      }
    }
    // a minimised window keeps living (the sea goes on) but nothing is drawn
    if (renderer && !document.hidden) {
      try {
        renderer.frame(world, realDt, scale);
      } catch (err) {
        console.error('renderer frame failed', err);
      }
    }
    try {
      app!.hear(world.fx);
    } catch {
      /* sound must never stop the game */
    }
    world.fx.length = 0;
    try {
      app!.update(realDt);
    } catch (err) {
      if (simErrors++ < 5) console.error('interface update failed', err);
    }
    // Autosave when the day turns, but not more often than every 25 seconds of real time
    // (at the fastest speed a day is 2.5 seconds, and writing the save takes a moment),
    // and wait for a quiet moment between frames to do it.
    const day = Math.floor(world.t / 24);
    if (day !== savedDay && now - lastSave > 25000 && !savePending) {
      savedDay = day;
      savePending = true;
      const run = () => {
        savePending = false;
        lastSave = performance.now();
        if (!discardOnExit) saveWorld();
      };
      const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
      if (idle) idle(run, { timeout: 1500 });
      else setTimeout(run, 0);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // handy for debugging from the console
  (window as unknown as Record<string, unknown>).__ltw = { world, app, renderer };
}

boot().catch((err) => {
  console.error(err);
  const el = document.getElementById('app');
  if (el) el.innerHTML = `<pre style="color:#f1e8d4;padding:24px;white-space:pre-wrap">Little Trade Winds could not start.\n\n${String(err?.stack ?? err)}</pre>`;
});
