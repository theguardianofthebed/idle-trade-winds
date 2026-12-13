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
//
// Two promises about games of other ages (Issue 23, 2026-12-13):
//  - An OLDER game started by mistake cannot harm these worlds. Games up to
//    0.5.1 threw away any save they could not read and began a new world over
//    it. So the saves are kept under names no such game looks at (LIVE_KEY and
//    its neighbours below); what an old game left under the old names (OLD) is
//    copied across once and then never touched again — the old game still
//    finds its own old world there.
//  - A world written by a NEWER game is never thrown away or written over:
//    boot() says so (`newer`), and nothing is saved until the player has gone
//    to another slot.
// ---------------------------------------------------------------------------
import { deserialize, fromNewerGame, serialize } from './sim';
import type { World } from './sim';

export const SLOT_COUNT = 3;
/** the live copy */
export const LIVE_KEY = 'ltw.world.v4';
const LIVE_INFO_KEY = 'ltw.live.v2';
const INDEX_KEY = 'ltw.slots.v2';
const FRESH_KEY = 'ltw.fresh';
/** set while the slots of an older game are still being copied across (the small notes go first, the worlds after) */
const CARRY_KEY = 'ltw.carry.v2';
/** where the games up to 0.5.1 kept their saves, and still do if one is started ("ltw.world.v3" held the single
 *  save since version 0.1). Read once, to carry the worlds across; never written, never removed. */
export const OLD = {
  live: 'ltw.world.v3',
  liveInfo: 'ltw.live.v1',
  index: 'ltw.slots.v1',
  blob: (slot: number) => 'slot' + slot,
};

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
  /** the slot holds a world written by a newer game: it was left as it is, and must not be played or written over */
  newer?: boolean;
}

const blobKey = (slot: number) => 'v2.slot' + slot;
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
  /** the active slot holds a world from a newer game: nothing is written to it */
  private held = false;

  constructor(private kv: KV, private blobs: BlobStore, private now: () => number = () => Date.now()) {
    this.carryNotes();
    this.index = this.readIndex();
  }

  /**
   * The first time this game meets the saves of an older one: copy the small notes (which slot holds what, and the
   * live copy) to the new names. The worlds in the slots follow in boot(). The old names are left exactly as they are.
   */
  private carryNotes() {
    try {
      if (this.kv.get(INDEX_KEY) != null || this.kv.get(LIVE_KEY) != null || this.kv.get(CARRY_KEY) != null) return;
      const index = this.kv.get(OLD.index);
      const live = this.kv.get(OLD.live);
      if (index == null && live == null) return;
      this.kv.set(CARRY_KEY, '1');
      if (index != null) this.kv.set(INDEX_KEY, index);
      if (live != null) {
        const info = this.kv.get(OLD.liveInfo);
        if (info != null) this.kv.set(LIVE_INFO_KEY, info);
        this.setLive(live);
      }
    } catch (err) {
      console.warn('could not carry the old saves across', err);
    }
  }

  /** The worlds in the slots of an older game, copied to the new names: the slots the list still names, and only
   *  where nothing is there yet (so a copy cut short can be finished later without undoing what happened since). */
  private async carrySlots() {
    if (this.kv.get(CARRY_KEY) == null) return;
    for (let slot = 0; slot < SLOT_COUNT; slot++) {
      if (!this.index.slots[slot]) continue;
      if ((await this.blobs.get(blobKey(slot))) != null) continue;
      const old = await this.blobs.get(OLD.blob(slot));
      if (old != null) await this.blobs.set(blobKey(slot), old);
    }
    this.kv.remove(CARRY_KEY);
  }

  /**
   * Write the live copy. The older game's live copy sits beside it in the same small store; should the two together
   * ever be too much for it, the older one makes room (that game still has its slots, which are kept elsewhere).
   */
  private setLive(text: string) {
    try {
      this.kv.set(LIVE_KEY, text);
    } catch (err) {
      const old = this.kv.get(OLD.live);
      // (only when the store is full: any other trouble is not mended by giving something up)
      if (old == null || !/quota/i.test(String((err as { name?: string } | null)?.name) + String((err as { message?: string } | null)?.message))) throw err;
      const info = this.kv.get(OLD.liveInfo);
      this.kv.remove(OLD.live);
      this.kv.remove(OLD.liveInfo);
      try {
        this.kv.set(LIVE_KEY, text);
      } catch (again) {
        // it did not help: the older game gets its copy back
        try { this.kv.set(OLD.live, old); if (info != null) this.kv.set(OLD.liveInfo, info); } catch { /* the store is in a bad way; its slots remain */ }
        throw again;
      }
    }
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

    // (the slots of an older game, the first time: a copy that fails is tried again at the next start)
    try { await this.carrySlots(); } catch (err) { console.warn('could not carry the old slots across', err); }

    // the live copy is written when the window closes, so it is often newer than the slot itself
    let live: World | null = null;
    let liveAt = 0;
    /** a copy of this slot that only a newer game can read (kept as text: it is not ours to change) */
    let newerLive: string | null = null;
    let newerStored = false;
    try {
      const raw = this.kv.get(LIVE_KEY);
      if (raw) {
        const info = JSON.parse(this.kv.get(LIVE_INFO_KEY) ?? 'null') as { slot: number; savedAt: number } | null;
        // no note beside it: a save from before there were slots. It becomes the first slot.
        if (!info ? slot === 0 && !this.index.slots[0] : info.slot === slot) {
          live = deserialize(raw);
          liveAt = info?.savedAt ?? this.now();
          if (!live && fromNewerGame(raw)) newerLive = raw;
        }
      }
    } catch { /* ignore */ }
    let stored: World | null = null;
    const meta = this.index.slots[slot];
    if (!live || (meta && meta.savedAt > liveAt)) {
      try {
        const raw = await this.blobs.get(blobKey(slot));
        if (raw) {
          stored = deserialize(raw);
          if (!stored && fromNewerGame(raw)) newerStored = true;
        }
      } catch { /* ignore */ }
    }
    if (newerLive != null || newerStored) {
      // A newer game has been here. Nothing of it is thrown away, and nothing is written over it: this slot is not
      // played. (The live copy is the newest there is of that world, and it is lost when another slot is taken up;
      // so it is first put in the slot itself, as it stands.)
      this.held = true;
      if (newerLive != null && !(meta && meta.savedAt > liveAt)) {
        try { await this.blobs.set(blobKey(slot), newerLive); } catch (err) { console.warn('could not keep the newer world', err); }
      }
      return { slot, world: null, seed: undefined, newer: true };
    }
    const world = stored && (!live || (meta?.savedAt ?? 0) > liveAt) ? stored : live ?? stored;
    if (!world && meta) {
      // the index promised a world that is gone (or cannot be read at all): forget it
      this.index.slots[slot] = null;
      this.writeIndex();
    }
    return { slot, world, seed: world ? undefined : this.index.slots.some(Boolean) ? null : undefined };
  }

  private defaultName(slot: number): string { return this.index.slots[slot]?.name || ''; }

  /** The quick save: one synchronous write. Safe to call while the window is closing. */
  saveLive(world: World): string | null {
    if (this.sealed || this.held) return null;
    const slot = this.index.active;
    const at = this.now();
    let text: string;
    try {
      text = serialize(world);
      this.setLive(text);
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
    if (this.sealed || this.held) return false;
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
    // (a world from a newer game is not cleared away to make room: the player goes to another slot)
    if (this.held && slot === this.index.active) return;
    await this.remove(slot);
    this.switchTo(slot);
    try { this.kv.set(FRESH_KEY, JSON.stringify({ slot, seed })); } catch { /* ignore */ }
  }

  async remove(slot: number) {
    slot = clampSlot(slot);
    if (this.held && slot === this.index.active) return;
    this.index.slots[slot] = null;
    this.writeIndex();
    try { await this.blobs.remove(blobKey(slot)); } catch { /* ignore */ }
    try {
      const info = JSON.parse(this.kv.get(LIVE_INFO_KEY) ?? 'null') as { slot: number } | null;
      if (info ? info.slot === slot : slot === 0) { this.kv.remove(LIVE_KEY); this.kv.remove(LIVE_INFO_KEY); }
    } catch { /* ignore */ }
  }

  /** Put a world from a file into the first empty slot. Returns the slot, or a reason. */
  async importText(text: string, name: string): Promise<number | 'bad' | 'full' | 'newer'> {
    const world = deserialize(text);
    if (!world && fromNewerGame(text)) return 'newer';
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
