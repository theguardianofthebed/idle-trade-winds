// Entry point: builds the world, the 3D stage and the interface, then runs the loop.
import '@fontsource/gowun-batang/400.css';
import '@fontsource/gowun-batang/700.css';
import '@fontsource/cormorant-garamond/500.css';
import '@fontsource/cormorant-garamond/600.css';
import '@fontsource-variable/noto-sans-kr/index.css';
import './ui/styles.css';
import { SaveStore, browserBlobs, browserKV } from './saves';
import { TICK, createWorld, serialize, stepWorld } from './sim';
import { ahead, newPace, stepsDue } from './pace';
import { CATCHUP, daysAsked, daysDone, newRun, sail, type Run } from './catchup';
import type { Selection, World } from './sim';
import { App, type AppHost, type RendererLike, type Settings } from './ui/app';
import { setLang, wantedName } from './ui/i18n';
import { heldScreenHtml } from './ui/newer';
import { BUILD } from './version';

const SETTINGS_KEY = 'ltw.settings.v1';

/** what the 3D module gives back (see src/render/index.ts) */
interface Renderer3D extends RendererLike {
  frame(world: World, realDt: number, timeScale: number, ahead?: number): void;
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
    wantedName?: (byname: number | undefined, captain: { en: string; ko: string }) => string;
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
    guide: 0,
    guideOff: false,
    gazette: true,
    petCards: true,
    away: true,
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

type Held = { held: 'newer' | 'unread'; stuck: boolean };

async function loadWorld(store: SaveStore): Promise<{ world: World; loadedDay: number | null; savedAt?: number } | Held> {
  let booted: Awaited<ReturnType<SaveStore['boot']>>;
  try {
    booted = await store.boot();
  } catch (err) {
    // the saves could not be read at all: that is not the same as there being none, so no new world is begun over them
    console.warn('could not read the saves', err);
    return { held: 'unread', stuck: true };
  }
  // a world written by a newer game, or one that could not be read just now: it is not opened, and no new world is
  // begun in its place
  if (booted.held) return { held: booted.held, stuck: !!booted.stuck };
  if (booted.world) return { world: booted.world, loadedDay: Math.floor(booted.world.t / 24), savedAt: booted.savedAt };
  // undefined: the very first world, the same for everyone. null: any sea. A number: the seed that was asked for.
  const seed = booted.seed === undefined ? undefined : booted.seed ?? (Date.now() % 2147483000) + 1;
  const world = createWorld(seed);
  // let the sea find its rhythm before anyone looks: four quiet days of trade
  for (let i = 0; i < 960; i++) {
    stepWorld(world, TICK);
    world.fx.length = 0;
  }
  return { world, loadedDay: null };
}

/**
 * Shown instead of the game when the slot must not be played: it holds a world from a newer game (most likely an old
 * program was started by mistake — Issue 23), or the saves could not be read just now. Nothing is saved from here;
 * the ways on are another slot, a new world in an empty one, or out.
 */
function showHeld(uiRoot: HTMLElement, store: SaveStore, settings: Settings, why: Held) {
  setLang(settings.lang);
  document.getElementById('stage')?.classList.add('fallback');
  uiRoot.innerHTML = heldScreenHtml(why.held, store.list(), store.active, BUILD, why.stuck);
  let busy = false;
  uiRoot.addEventListener('click', (e) => {
    const hit = (attr: string) => (e.target as HTMLElement).closest?.(`[${attr}]`) as HTMLElement | null;
    const load = hit('data-held-load');
    const fresh = hit('data-held-fresh');
    if (load || fresh) {
      if (busy) return;
      busy = true;
      void (async () => {
        // (the newest copy of a newer game's world must be safe in its slot before the slot is left)
        if (!(await store.canLeave())) {
          uiRoot.querySelector('.held-stay')?.removeAttribute('hidden');
          busy = false;
          return;
        }
        if (load) store.switchTo(+load.dataset.heldLoad!);
        else await store.startFresh(+fresh!.dataset.heldFresh!, null);
        location.reload();
      })();
    } else if (hit('data-held-quit')) {
      // the desktop app closes its window; a browser tab may not close itself
      window.close();
      setTimeout(() => uiRoot.querySelector('.held-done')?.removeAttribute('hidden'), 400);
    }
  });
}

async function boot() {
  const appEl = document.getElementById('app')!;
  appEl.innerHTML = `<div id="stage"></div><div id="ui"></div>`;
  const stage = document.getElementById('stage')!;
  const uiRoot = document.getElementById('ui')!;

  const settings = loadSettings();
  const store = new SaveStore(browserKV(), browserBlobs());
  const loaded = await loadWorld(store);
  if ('held' in loaded) {
    showHeld(uiRoot, store, settings, loaded);
    return;
  }
  const { world, loadedDay, savedAt } = loaded;

  let discardOnExit = false;
  /** the quick save (one synchronous write): used when the window closes or is hidden */
  const saveWorld = () => {
    if (discardOnExit) return;
    // (a stored world still waiting on the first screen has not moved an hour: writing it again would only say it
    //  was saved just now, and the player would no longer be told how long it has lain — ui/welcome.ts)
    if (loadedDay != null && app && !app.begun) return;
    store.saveLive(world);
  };
  /** leave this world for another slot or a new sea: save it in full, then reload */
  const leave = async (then: () => void | Promise<void>) => {
    await store.saveFull(world);
    discardOnExit = true;
    await then();
    location.reload();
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
          wantedName,
        });
      }
    } catch (err) {
      console.error('3D renderer failed to start', err);
      renderer = null;
    }
  }
  if (!renderer) stage.classList.add('fallback');

  const pace = newPace();
  /** days of the sea being sailed at once, for the time the game was shut (src/catchup.ts) */
  let catchRun: Run | null = null;
  let catchFrames = 0;
  const host: AppHost = {
    world,
    ahead: () => ahead(pace),
    renderer,
    settings,
    loadedDay,
    savedAt,
    saveSettings,
    saveWorld,
    catchUp: {
      start: (days) => {
        catchRun = newRun(days);
      },
      stop: () => {
        catchRun = null;
      },
      state: () => (catchRun ? { done: daysDone(catchRun), asked: daysAsked(catchRun) } : null),
    },
    saves: {
      active: () => store.active,
      list: () => store.list(),
      save: () => store.saveFull(world),
      load: (slot) => leave(() => store.switchTo(slot)),
      fresh: (slot, seed) => leave(() => store.startFresh(slot, seed)),
      remove: (slot) => store.remove(slot),
      rename: (slot, name) => {
        // a world that has never been saved has no entry to name yet
        if (slot === store.active && !store.list()[slot]) store.saveLive(world);
        store.rename(slot, name);
      },
      exportText: () => serialize(world),
      importText: (text, name) => store.importText(text, name),
      quit: async () => {
        await store.saveFull(world);
        // the desktop app closes its window; a browser tab may not close itself
        window.close();
        return new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 400));
      },
    },
  };
  app = new App(uiRoot, host);

  window.addEventListener('resize', () => renderer?.resize());
  window.addEventListener('beforeunload', saveWorld);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) saveWorld();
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
    // the sea goes at one step, whatever the frame rate and the speed (src/pace.ts)
    // (while the days the game was shut are being sailed, the window's own pace waits: src/catchup.ts)
    const catching = catchRun;
    if (catching) {
      catchFrames++;
      sail(world, catching, CATCHUP.frameMs, () => performance.now());
      pace.owed = 0;
      if (catching.left <= 0 && catchRun === catching) catchRun = null;
    }
    const steps = catching ? 0 : stepsDue(pace, realDt * scale);
    if (steps > 0) {
      try {
        for (let i = 0; i < steps; i++) stepWorld(world, TICK);
      } catch (err) {
        // one bad tick must not freeze the whole game: report it and carry on with the next frame
        if (simErrors++ < 5) console.error('simulation step failed', err);
      }
    }
    // a minimised window keeps living (the sea goes on) but nothing is drawn
    if (renderer && !document.hidden && !(catching && catching.left > 0 && catchFrames % CATCHUP.drawEvery !== 0)) {
      try {
        renderer.frame(world, realDt, scale, ahead(pace));
      } catch (err) {
        console.error('renderer frame failed', err);
      }
    }
    try {
      if (!catching) app!.hear(world.fx);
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
        // the day's save goes to the slot as well (the write happens off the main thread)
        void store.saveFull(world);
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
  if (el) el.innerHTML = `<pre style="color:#f1e8d4;padding:24px;white-space:pre-wrap">Idle Trade Wind could not start.\n\n${String(err?.stack ?? err)}</pre>`;
});
