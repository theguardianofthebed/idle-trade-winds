// ---------------------------------------------------------------------------
// Save slots.
//
// Each slot keeps one whole world. The worlds themselves are large (over a
// megabyte each after a year), so they live in IndexedDB; a small index of
// what is in each slot lives in localStorage, and so does one "live" copy of
// the world being played, because only a synchronous write is sure to finish
// while the window is closing.
//
// The storage itself is passed in, so the rules here can be tested without a
// browser (tests/saves.test.ts).
// ---------------------------------------------------------------------------
import { deserialize, serialize } from './sim';
import type { World } from './sim';

export const SLOT_COUNT = 3;
/** the live copy (this key has held the single save since version 0.1) */
export const LIVE_KEY = 'ltw.world.v3';
const LIVE_INFO_KEY = 'ltw.live.v1';
const INDEX_KEY = 'ltw.slots.v1';
const FRESH_KEY = 'ltw.fresh';

/** small synchronous store (localStorage) */
export interface KV {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}
/** large asynchronous store (IndexedDB) */
export interface BlobStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface SlotMeta {
  name: string;
  day: number;
  seed: number;
  /** when it was last saved (ms since 1970) */
  savedAt: number;
  /** a few numbers to recognise the world by */
  ships: number;
  mine: number;
  towns: number;
}
export interface SlotIndex {
  active: number;
  slots: (SlotMeta | null)[];
}
export interface Booted {
  slot: number;
  /** the stored world to continue, or null to begin a new one */
  world: World | null;
  /** seed asked for the new world (undefined: the default first world; null: any) */
  seed: number | null | undefined;
}

const blobKey = (slot: number) => 'slot' + slot;
const clampSlot = (n: unknown) => (typeof n === 'number' && n >= 0 && n < SLOT_COUNT ? Math.floor(n) : 0);

export function describe(world: World, name: string, savedAt: number): SlotMeta {
  return {
    name,
    day: Math.floor(world.t / 24),
    seed: world.seed,
    savedAt,
    ships: world.ships.filter((s) => s.alive).length,
    mine: world.ships.filter((s) => s.alive && s.own).length,
    towns: Object.values(world.ports).filter((p) => !p.vacant).length,
  };
}

/** a seed typed by the player: digits are used as they are, any other text is turned into a number */
export function parseSeed(text: string): number | null {
  const s = text.trim();
  if (!s) return null;
  if (/^\d{1,10}$/.test(s)) return Math.max(1, Number(s) % 2147483647);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (Math.abs(h) % 2147483000) + 1;
}

export class SaveStore {
  private index: SlotIndex;
  /** set once another slot has been chosen: nothing more is written until the page reloads */
  private sealed = false;

  constructor(private kv: KV, private blobs: BlobStore, private now: () => number = () => Date.now()) {
    this.index = this.readIndex();
  }

  private readIndex(): SlotIndex {
    const empty: SlotIndex = { active: 0, slots: Array.from({ length: SLOT_COUNT }, () => null) };
    try {
      const raw = this.kv.get(INDEX_KEY);
      if (!raw) return empty;
      const v = JSON.parse(raw) as Partial<SlotIndex>;
      const slots = Array.from({ length: SLOT_COUNT }, (_, i) => (v.slots?.[i] && typeof v.slots[i]!.day === 'number' ? v.slots[i]! : null));
      return { active: clampSlot(v.active), slots };
    } catch {
      return empty;
    }
  }
  private writeIndex() {
    try { this.kv.set(INDEX_KEY, JSON.stringify(this.index)); } catch { /* storage full or blocked: the game still runs */ }
  }

  get active(): number { return this.index.active; }
  list(): (SlotMeta | null)[] { return this.index.slots.map((s) => (s ? { ...s } : null)); }
  nameOf(slot: number): string { return this.index.slots[slot]?.name ?? ''; }

  /** Decide what to play: the newest copy of the active slot, or a new world. */
  async boot(): Promise<Booted> {
    const slot = this.index.active;
    // a new world was asked for just before the page reloaded
    let fresh: { slot: number; seed: number | null } | null = null;
    try {
      const raw = this.kv.get(FRESH_KEY);
      if (raw) {
        this.kv.remove(FRESH_KEY);
        fresh = raw.startsWith('{') ? (JSON.parse(raw) as { slot: number; seed: number | null }) : { slot, seed: null };
      }
    } catch { /* ignore */ }
    if (fresh && clampSlot(fresh.slot) === slot) return { slot, world: null, seed: fresh.seed ?? null };

    // the live copy is written when the window closes, so it is often newer than the slot itself
    let live: World | null = null;
    let liveAt = 0;
    try {
      const raw = this.kv.get(LIVE_KEY);
      if (raw) {
        const info = JSON.parse(this.kv.get(LIVE_INFO_KEY) ?? 'null') as { slot: number; savedAt: number } | null;
        // no note beside it: a save from before there were slots. It becomes the first slot.
        if (!info ? slot === 0 && !this.index.slots[0] : info.slot === slot) {
          live = deserialize(raw);
          liveAt = info?.savedAt ?? this.now();
        }
      }
    } catch { /* ignore */ }
    let stored: World | null = null;
    const meta = this.index.slots[slot];
    if (!live || (meta && meta.savedAt > liveAt)) {
      try {
        const raw = await this.blobs.get(blobKey(slot));
        if (raw) stored = deserialize(raw);
      } catch { /* ignore */ }
    }
    const world = stored && (!live || (meta?.savedAt ?? 0) > liveAt) ? stored : live ?? stored;
    if (!world && meta) {
      // the index promised a world that is gone (or was written by a newer version): forget it
      this.index.slots[slot] = null;
      this.writeIndex();
    }
    return { slot, world, seed: world ? undefined : this.index.slots.some(Boolean) ? null : undefined };
  }

  private defaultName(slot: number): string { return this.index.slots[slot]?.name || ''; }

  /** The quick save: one synchronous write. Safe to call while the window is closing. */
  saveLive(world: World): string | null {
    if (this.sealed) return null;
    const slot = this.index.active;
    const at = this.now();
    let text: string;
    try {
      text = serialize(world);
      this.kv.set(LIVE_KEY, text);
      this.kv.set(LIVE_INFO_KEY, JSON.stringify({ slot, savedAt: at }));
    } catch (err) {
      console.warn('save failed', err);
      return null;
    }
    this.index.slots[slot] = describe(world, this.defaultName(slot), at);
    this.writeIndex();
    return text;
  }

  /** The full save: the live copy, and the slot itself. */
  async saveFull(world: World): Promise<boolean> {
    if (this.sealed) return false;
    const slot = this.index.active;
    const text = this.saveLive(world) ?? serialize(world);
    try {
      await this.blobs.set(blobKey(slot), text);
      return true;
    } catch (err) {
      console.warn('slot save failed', err);
      return false;
    }
  }

  rename(slot: number, name: string) {
    const m = this.index.slots[slot];
    if (!m) return;
    m.name = name.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 24);
    this.writeIndex();
  }

  /** Make another slot the one to play (the caller saves first, then reloads). */
  switchTo(slot: number) {
    this.sealed = true;
    this.index.active = clampSlot(slot);
    this.writeIndex();
    // the live copy belongs to the slot being left, which has just been saved in full
    try { this.kv.remove(LIVE_KEY); this.kv.remove(LIVE_INFO_KEY); } catch { /* ignore */ }
  }

  /** Begin a new world in a slot (the caller saves first, then reloads). seed null = any. */
  async startFresh(slot: number, seed: number | null) {
    slot = clampSlot(slot);
    await this.remove(slot);
    this.switchTo(slot);
    try { this.kv.set(FRESH_KEY, JSON.stringify({ slot, seed })); } catch { /* ignore */ }
  }

  async remove(slot: number) {
    slot = clampSlot(slot);
    this.index.slots[slot] = null;
    this.writeIndex();
    try { await this.blobs.remove(blobKey(slot)); } catch { /* ignore */ }
    try {
      const info = JSON.parse(this.kv.get(LIVE_INFO_KEY) ?? 'null') as { slot: number } | null;
      if (info ? info.slot === slot : slot === 0) { this.kv.remove(LIVE_KEY); this.kv.remove(LIVE_INFO_KEY); }
    } catch { /* ignore */ }
  }

  /** Put a world from a file into the first empty slot. Returns the slot, or a reason. */
  async importText(text: string, name: string): Promise<number | 'bad' | 'full'> {
    const world = deserialize(text);
    if (!world || !world.ports || !world.factions || typeof world.t !== 'number') return 'bad';
    const slot = this.index.slots.findIndex((s, i) => !s && i !== this.index.active);
    if (slot < 0) return 'full';
    await this.blobs.set(blobKey(slot), serialize(world));
    this.index.slots[slot] = describe(world, name.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 24), this.now());
    this.writeIndex();
    return slot;
  }
}

// --- the browser's stores --------------------------------------------------------

export function browserKV(): KV {
  return {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => localStorage.setItem(k, v),
    remove: (k) => { try { localStorage.removeItem(k); } catch { /* ignore */ } },
  };
}

export function browserBlobs(): BlobStore {
  let dbp: Promise<IDBDatabase> | null = null;
  const open = () =>
    (dbp ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('ltw', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('worlds');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  const run = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const db = await open();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction('worlds', mode);
      const req = fn(tx.objectStore('worlds'));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  };
  return {
    get: async (k) => ((await run('readonly', (s) => s.get(k) as IDBRequest<string | undefined>)) ?? null),
    set: async (k, v) => { await run('readwrite', (s) => s.put(v, k)); },
    remove: async (k) => { await run('readwrite', (s) => s.delete(k)); },
  };
}
