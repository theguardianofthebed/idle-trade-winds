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
//    copied across once and then left alone — the old game still finds its
//    own old world there. (One exception, in setLive: if the small store is
//    too full for both live copies, the old game's makes room.)
//  - A world written by a NEWER game is never thrown away or written over:
//    boot() says so (`held: 'newer'`), and nothing is saved until the player
//    has gone to another slot.
// And one about trouble: a world that could not be READ just now is not a
// world that is gone. If the stores fail while the saves are being read or
// carried across, boot() says `held: 'unread'` and nothing is written — the
// next start tries again from where things stood.
// ---------------------------------------------------------------------------
import { deserialize, fromNewerGame, serialize } from './sim';
import type { World } from './sim';

export const SLOT_COUNT = 3;
/** the live copy */
export const LIVE_KEY = 'ltw.world.v4';
const LIVE_INFO_KEY = 'ltw.live.v2';
const INDEX_KEY = 'ltw.slots.v2';
/** (a name of its own as well: a flag left behind by an older game must not begin a new world here) */
const FRESH_KEY = 'ltw.fresh.v2';
/** set while the saves of an older game are being copied across; still there at a start, the copying was cut short */
const CARRY_KEY = 'ltw.carry.v2';
/** where the games up to 0.5.1 kept their saves, and still do if one is started ("ltw.world.v3" held the single
 *  save since version 0.1). Read once, to carry the worlds across, and then left alone (but see setLive). */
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
  /** when the world to continue was last saved (ms since 1970), as far as that is known */
  savedAt?: number;
  /**
   * The slot is not to be played, and nothing may be written over it:
   *  'newer'  — it holds a world written by a newer game, left exactly as it is;
   *  'unread' — the saves could not be read (or carried across from an older game) just now. Nothing is gone;
   *             the next start tries again. With `stuck`, no other slot can be trusted either.
   */
  held?: 'newer' | 'unread';
  stuck?: boolean;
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
  /** the active slot is not to be played (see Booted.held): nothing is written to it */
  private held = false;
  /** the saves of an older game could not be carried across: nothing at all is written or changed until a restart */
  private frozen = false;
  /** the newest copy of a newer game's world that is still only in the live copy (it could not be put in the slot) */
  private unkept: string | null = null;

  constructor(private kv: KV, private blobs: BlobStore, private now: () => number = () => Date.now()) {
    this.index = this.readIndex();
  }

  /**
   * The first time this game meets the saves of an older one: copy them to the new names — which slot holds what,
   * the worlds in the slots, and the live copy. The old names are left as they are.
   * Every step copies only what is not there yet, and the mark is taken away only when all of it is across; so a
   * copying cut short (the window closed, a store that failed) is simply done again at the next start. Until it is
   * whole the game does not play or save (boot() holds), so nothing of this game's can get in between.
   */
  private async carry() {
    const kv = this.kv;
    if (kv.get(CARRY_KEY) == null) {
      // this game's own saves are there already, or no older game ever left any
      if (kv.get(INDEX_KEY) != null || kv.get(LIVE_KEY) != null) return;
      if (kv.get(OLD.index) == null && kv.get(OLD.live) == null) return;
      kv.set(CARRY_KEY, '1');
    }
    const index = kv.get(OLD.index);
    if (index != null && kv.get(INDEX_KEY) == null) kv.set(INDEX_KEY, index);
    this.index = this.readIndex();
    for (let slot = 0; slot < SLOT_COUNT; slot++) {
      if (!this.index.slots[slot]) continue;
      if ((await this.blobs.get(blobKey(slot))) != null) continue;
      const old = await this.blobs.get(OLD.blob(slot));
      if (old != null) await this.blobs.set(blobKey(slot), old);
    }
    const live = kv.get(OLD.live);
    if (live != null && kv.get(LIVE_KEY) == null) {
      const info = kv.get(OLD.liveInfo);
      if (info != null) kv.set(LIVE_INFO_KEY, info);
      this.setLive(live);
    }
    kv.remove(CARRY_KEY);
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
    // the saves of an older game, the first time. If they cannot all be brought across now, nothing is played and
    // nothing is written: a new world begun here would bury them.
    try {
      await this.carry();
    } catch (err) {
      console.warn('could not carry the old saves across', err);
      this.held = this.frozen = true;
      return { slot: this.index.active, world: null, seed: undefined, held: 'unread', stuck: true };
    }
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
    const meta = this.index.slots[slot];
    // The slot itself is always looked at, even when the live copy will be the one played: a newer game may have
    // written the slot and left an older live copy lying beside it.
    let stored: World | null = null;
    let unread = false;
    try {
      const raw = await this.blobs.get(blobKey(slot));
      if (raw) {
        if (fromNewerGame(raw)) newerStored = true;
        else if (!live || (meta && meta.savedAt > liveAt)) stored = deserialize(raw);
      }
    } catch (err) {
      // "could not be read" is not "is not there"
      console.warn('could not read the slot', err);
      unread = true;
    }
    if (newerLive != null || newerStored) {
      // A newer game has been here. Nothing of it is thrown away, and nothing is written over it: this slot is not
      // played. (The live copy is the newest there is of that world, and it is lost when another slot is taken up;
      // so it is first put in the slot itself, as it stands — unless the slot is the newer of the two.)
      this.held = true;
      if (newerLive != null && !(meta && meta.savedAt > liveAt)) {
        this.unkept = newerLive;
        await this.keepNewer();
      }
      return { slot, world: null, seed: undefined, held: 'newer' };
    }
    // the slot could not be read, and the list says a world is in it (or the live copy is older than it): hold
    if (unread && meta && (!live || meta.savedAt > liveAt)) {
      this.held = true;
      return { slot, world: null, seed: undefined, held: 'unread' };
    }
    const world = stored && (!live || (meta?.savedAt ?? 0) > liveAt) ? stored : live ?? stored;
    if (!world && meta && !unread) {
      // the list promised a world that is not there (or is no world at all): forget it
      this.index.slots[slot] = null;
      this.writeIndex();
    }
    // (when it was last saved: the live copy's own note, or the slot's — only told, never decided by)
    const savedAt = !world ? undefined : world === live ? liveAt : meta?.savedAt;
    return { slot, world, seed: world ? undefined : this.index.slots.some(Boolean) ? null : undefined, savedAt };
  }

  /** Put the newest copy of a newer game's world into its slot, if it is not there yet. False: it could not be done. */
  private async keepNewer(): Promise<boolean> {
    if (this.unkept == null) return true;
    try {
      await this.blobs.set(blobKey(this.index.active), this.unkept);
      this.unkept = null;
      return true;
    } catch (err) {
      console.warn('could not keep the newer world', err);
      return false;
    }
  }

  /**
   * May the player leave the slot that is being held, for another one? Not while nothing can be trusted (`stuck`),
   * and not while the newest copy of a newer game's world is still only in the live copy, which taking up another
   * slot would lose (it is tried once more here).
   */
  async canLeave(): Promise<boolean> {
    if (this.frozen) return false;
    return this.keepNewer();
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
    if (!m || this.frozen) return;
    m.name = name.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 24);
    this.writeIndex();
  }

  /** Make another slot the one to play (the caller saves first, then reloads; from a held slot, asks canLeave first). */
  switchTo(slot: number) {
    if (this.frozen || this.unkept != null) return;
    this.sealed = true;
    this.index.active = clampSlot(slot);
    this.writeIndex();
    // the live copy belongs to the slot being left, which has just been saved in full
    try { this.kv.remove(LIVE_KEY); this.kv.remove(LIVE_INFO_KEY); } catch { /* ignore */ }
  }

  /** Begin a new world in a slot (the caller saves first, then reloads). seed null = any. */
  async startFresh(slot: number, seed: number | null) {
    slot = clampSlot(slot);
    // (a world that is being held is not cleared away to make room: the player goes to another slot)
    if (this.frozen || this.unkept != null || (this.held && slot === this.index.active)) return;
    await this.remove(slot);
    this.switchTo(slot);
    try { this.kv.set(FRESH_KEY, JSON.stringify({ slot, seed })); } catch { /* ignore */ }
  }

  async remove(slot: number) {
    slot = clampSlot(slot);
    if (this.frozen || (this.held && slot === this.index.active)) return;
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
    if (!world || !world.ports || !world.factions || typeof world.t !== 'number' || this.frozen) return 'bad';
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
