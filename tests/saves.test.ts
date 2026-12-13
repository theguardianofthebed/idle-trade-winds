// Save slots: three worlds side by side, the newest copy wins, nothing is lost when switching.
import { describe as group, expect, it } from 'vitest';
import { LIVE_KEY, OLD, SLOT_COUNT, SaveStore, parseSeed, type BlobStore, type KV } from '../src/saves';
import { deserialize, fromNewerGame, serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { SAVE_VERSION, createWorld } from '../src/sim/world';
import type { World } from '../src/sim/types';

function memory() {
  const kvData = new Map<string, string>();
  const blobData = new Map<string, string>();
  const kv: KV = { get: (k) => kvData.get(k) ?? null, set: (k, v) => void kvData.set(k, v), remove: (k) => void kvData.delete(k) };
  const blobs: BlobStore = {
    get: async (k) => blobData.get(k) ?? null,
    set: async (k, v) => void blobData.set(k, v),
    remove: async (k) => void blobData.delete(k),
  };
  let clock = 1000;
  const open = () => new SaveStore(kv, blobs, () => (clock += 1000));
  return { kv, blobs, kvData, blobData, open };
}

group('save slots', () => {
  it('begin with the first world when nothing is stored', async () => {
    const m = memory();
    const b = await m.open().boot();
    expect(b).toEqual({ slot: 0, world: null, seed: undefined });
    expect(m.open().list()).toHaveLength(SLOT_COUNT);
  });

  it('continue from the quick save written as the window closes', async () => {
    const m = memory();
    const w = createWorld(5);
    advance(w, 30);
    m.open().saveLive(w);
    const b = await m.open().boot();
    expect(b.world?.t).toBe(w.t);
    expect(m.open().list()[0]).toMatchObject({ day: 1, seed: 5 });
  });

  it('continue from the slot when the quick save is gone, and prefer whichever is newer', async () => {
    const m = memory();
    const s = m.open();
    const w = createWorld(5);
    advance(w, 30);
    expect(await s.saveFull(w)).toBe(true);
    m.kvData.delete(LIVE_KEY);
    expect((await m.open().boot()).world?.t).toBe(w.t);
    // the quick save moved on after the last full save
    advance(w, 24);
    m.open().saveLive(w);
    expect((await m.open().boot()).world?.t).toBe(w.t);
  });

  it('adopt a save from before there were slots', async () => {
    const m = memory();
    const w = createWorld(8);
    advance(w, 48);
    const first = serialize(w);
    m.kvData.set(OLD.live, first);
    const s = m.open();
    const b = await s.boot();
    expect(b.slot).toBe(0);
    expect(b.world?.t).toBe(w.t);
    await s.saveFull(b.world!);
    expect(s.list()[0]?.day).toBe(2);
    // (what the old game left is still exactly where it left it)
    expect(m.kvData.get(OLD.live)).toBe(first);
  });

  it('keep two worlds apart while switching between them', async () => {
    const m = memory();
    const a = createWorld(20261203);
    advance(a, 24 * 3);
    let s = m.open();
    await s.saveFull(a);
    await s.startFresh(1, 42);
    // once another slot is chosen nothing more is written from the old page
    advance(a, 24);
    expect(s.saveLive(a)).toBeNull();

    s = m.open();
    let b = await s.boot();
    expect(b).toEqual({ slot: 1, world: null, seed: 42 });
    const second = createWorld(42);
    advance(second, 24 * 2);
    await s.saveFull(second);
    s.rename(1, '  Second sea ');
    expect(s.list().map((x) => x?.seed)).toEqual([20261203, 42, undefined]);
    expect(s.nameOf(1)).toBe('Second sea');
    s.switchTo(0);

    s = m.open();
    b = await s.boot();
    expect(b.slot).toBe(0);
    expect(b.world?.seed).toBe(20261203);
    expect(Math.floor(b.world!.t / 24)).toBe(3);
    s.switchTo(1);
    b = await m.open().boot();
    expect(b.world?.seed).toBe(42);
    expect(b.world?.t).toBe(second.t);
  });

  it('give the same first day for the same seed', () => {
    const a = createWorld(parseSeed('777')!);
    const b = createWorld(parseSeed('777')!);
    advance(a, 24);
    advance(b, 24);
    expect(serialize(a)).toBe(serialize(b));
  });

  it('read a seed from digits or from any word', () => {
    expect(parseSeed('')).toBeNull();
    expect(parseSeed('  ')).toBeNull();
    expect(parseSeed('12345')).toBe(12345);
    expect(parseSeed('0')).toBe(1);
    const word = parseSeed('등불 해역')!;
    expect(word).toBeGreaterThan(0);
    expect(parseSeed('등불 해역')).toBe(word);
    expect(parseSeed('lantern')).not.toBe(word);
  });

  it('import a file into an empty slot, and refuse what is not a chronicle', async () => {
    const m = memory();
    const s = m.open();
    const w = createWorld(3);
    await s.saveFull(w);
    expect(await s.importText('not json', 'x')).toBe('bad');
    expect(await s.importText('{"ships":[]}', 'x')).toBe('bad');
    const other = createWorld(99);
    advance(other, 24 * 5);
    expect(await s.importText(serialize(other), 'From a friend')).toBe(1);
    expect(await s.importText(serialize(other), 'Again')).toBe(2);
    expect(await s.importText(serialize(other), 'No room')).toBe('full');
    expect(s.list()[1]).toMatchObject({ name: 'From a friend', day: 5, seed: 99 });
    await s.remove(2);
    expect(s.list()[2]).toBeNull();
    s.switchTo(1);
    expect((await m.open().boot()).world?.seed).toBe(99);
  });

  it('forget a slot whose world cannot be read', async () => {
    const m = memory();
    const s = m.open();
    await s.saveFull(createWorld(3));
    m.kvData.delete(LIVE_KEY);
    // (not a world at all, and one from a game too old to mend: neither can be anybody's sea any more)
    for (const junk of ['{"half a file', '{"version":2,"ships":[]}']) {
      m.blobData.set('v2.slot0', junk);
      const s2 = m.open();
      const b = await s2.boot();
      expect(b.world).toBeNull();
      expect(b.newer).toBeUndefined();
      expect(s2.list()[0]).toBeNull();
      await m.open().saveFull(createWorld(3));
      m.kvData.delete(LIVE_KEY);
    }
  });
});

// Issue 23 (2026-12-13): the owner started an old program by mistake. An old game threw away every save it could not
// read and began a new world on top of it; two promises now keep the worlds safe from games of other ages.
group('games of other ages', () => {
  /** what a game up to 0.5.1 left behind: the same saves, under the old names */
  async function leftByAnOldGame() {
    const m = memory();
    const a = createWorld(5);
    advance(a, 24 * 3);
    const b = createWorld(42);
    advance(b, 24 * 6);
    let s = m.open();
    await s.saveFull(b);
    s.switchTo(1);
    s = m.open();
    await s.boot();
    await s.saveFull(b);
    s.rename(1, 'Second sea');
    s.switchTo(0);
    s = m.open();
    await s.boot();
    await s.saveFull(a);
    // the live copy has moved on a day past the slot, as it does when the window is closed
    advance(a, 24);
    s.saveLive(a);
    // now put all of it where the old game kept it
    const move = (data: Map<string, string>, from: string, to: string) => { const v = data.get(from); data.delete(from); if (v != null) data.set(to, v); };
    move(m.kvData, LIVE_KEY, OLD.live);
    move(m.kvData, 'ltw.live.v2', OLD.liveInfo);
    move(m.kvData, 'ltw.slots.v2', OLD.index);
    for (let i = 0; i < SLOT_COUNT; i++) move(m.blobData, 'v2.slot' + i, OLD.blob(i));
    expect([...m.kvData.keys()].sort()).toEqual([OLD.liveInfo, OLD.index, OLD.live].sort());
    expect([...m.blobData.keys()].sort()).toEqual(['slot0', 'slot1']);
    const old = { kv: new Map(m.kvData), blobs: new Map(m.blobData) };
    const untouched = () => {
      for (const [k, v] of old.kv) expect(m.kvData.get(k), k).toBe(v);
      for (const [k, v] of old.blobs) expect(m.blobData.get(k), k).toBe(v);
    };
    return { m, a, b, untouched };
  }
  /** a world as a later game would write it */
  const fromTheFuture = (w: World) => JSON.stringify({ ...(JSON.parse(serialize(w)) as object), version: SAVE_VERSION + 1, somethingNew: { a: 1 } });

  it('the worlds an older game left are carried across once, and the old game’s own copies are never touched', async () => {
    const { m, a, b, untouched } = await leftByAnOldGame();
    let s = m.open();
    // both slots are there before anything is read, under the names they had
    expect(s.list().map((x) => x?.seed)).toEqual([5, 42, undefined]);
    expect(s.nameOf(1)).toBe('Second sea');
    let booted = await s.boot();
    // the newest copy: the live one, a day past the slot
    expect(booted.world?.t).toBe(a.t);
    untouched();
    // playing on and saving, switching slots, deleting, beginning anew: none of it reaches the old names
    advance(booted.world!, 24 * 2);
    await s.saveFull(booted.world!);
    untouched();
    s.switchTo(1);
    s = m.open();
    booted = await s.boot();
    expect(booted.world?.seed).toBe(42);
    expect(booted.world?.t).toBe(b.t);
    await s.saveFull(booted.world!);
    await s.remove(0);
    await s.startFresh(2, 7);
    untouched();
    // and the carrying is not done twice: the slot that was deleted here stays deleted
    s = m.open();
    expect(s.list().map((x) => x?.seed)).toEqual([undefined, 42, undefined]);
    expect(await s.boot()).toEqual({ slot: 2, world: null, seed: 7 });
    s.switchTo(0);
    expect((await m.open().boot()).world).toBeNull();
    untouched();
  });

  it('an old game started by mistake finds only its own old saves, and what it does to them changes nothing here', async () => {
    const { m, a } = await leftByAnOldGame();
    const s = m.open();
    const booted = await s.boot();
    advance(booted.world!, 24 * 10);
    await s.saveFull(booted.world!);
    const mine = { kv: new Map(m.kvData), blobs: new Map(m.blobData) };
    // the old game reads these names and no others (src/saves.ts as it was in 0.5.1) …
    for (const key of [OLD.live, OLD.index, OLD.liveInfo]) expect(mine.kv.has(key)).toBe(true);
    for (const key of [LIVE_KEY, 'ltw.slots.v2', 'ltw.live.v2', 'v2.slot0']) expect(Object.values(OLD).includes(key)).toBe(false);
    // … and under them it finds a world it can read: the one it last saved itself
    expect(deserialize(m.kvData.get(OLD.live)!)?.t).toBe(a.t);
    // whatever it then does — throws its save away, begins a new world, deletes a slot —
    m.kvData.set(OLD.live, serialize(createWorld(999)));
    m.kvData.set(OLD.index, JSON.stringify({ active: 0, slots: [null, null, null] }));
    m.kvData.delete(OLD.liveInfo);
    m.blobData.delete('slot0');
    m.blobData.set('slot1', 'gone');
    // … this game's worlds are where they were, and open as they were
    for (const [k, v] of mine.kv) if (!k.startsWith('ltw.world.v3') && k !== OLD.index && k !== OLD.liveInfo) expect(m.kvData.get(k), k).toBe(v);
    for (const [k, v] of mine.blobs) if (k.startsWith('v2.')) expect(m.blobData.get(k), k).toBe(v);
    const again = m.open();
    expect(again.list().map((x) => x?.seed)).toEqual([5, 42, undefined]);
    expect((await again.boot()).world?.t).toBe(booted.world!.t);
    again.switchTo(1);
    expect((await m.open().boot()).world?.seed).toBe(42);
  });

  it('carrying that was cut short is finished at the next start, without writing over anything newer', async () => {
    const { m, a, b, untouched } = await leftByAnOldGame();
    // the big store fails while the slots are being copied
    const set = m.blobs.set;
    let broken = true;
    m.blobs.set = async (k, v) => { if (broken && k === 'v2.slot1') throw new Error('disk trouble'); return set(k, v); };
    let s = m.open();
    const booted = await s.boot();
    expect(booted.world?.t).toBe(a.t);
    expect(m.blobData.has('v2.slot1')).toBe(false);
    // the first slot is played on and saved meanwhile
    advance(booted.world!, 24 * 4);
    await s.saveFull(booted.world!);
    const saved = m.blobData.get('v2.slot0');
    broken = false;
    // next start: the second slot arrives, and the first is not put back to what the old game had
    s = m.open();
    expect((await s.boot()).world?.t).toBe(booted.world!.t);
    expect(m.blobData.get('v2.slot0')).toBe(saved);
    expect(m.blobData.get('v2.slot1')).toBe(m.blobData.get('slot1'));
    s.switchTo(1);
    expect((await m.open().boot()).world?.t).toBe(b.t);
    untouched();
  });

  it('when the small store cannot hold both live copies, the older game’s makes room (its slots remain)', async () => {
    const { m, a } = await leftByAnOldGame();
    const room = m.kvData.get(OLD.live)!.length * 1.5;
    const set = m.kv.set;
    m.kv.set = (k, v) => {
      let used = v.length;
      for (const [key, text] of m.kvData) if (key !== k) used += text.length;
      if (used > room) throw new Error('QuotaExceededError');
      set(k, v);
    };
    const s = m.open();
    const booted = await s.boot();
    expect(booted.world?.t).toBe(a.t);
    expect(m.kvData.has(OLD.live)).toBe(false);
    expect(m.blobData.has('slot0')).toBe(true);
    advance(booted.world!, 24);
    expect(s.saveLive(booted.world!)).not.toBeNull();
    expect((await m.open().boot()).world?.t).toBe(booted.world!.t);

    // any other trouble with the store is not a reason to give the older copy up …
    const other = await leftByAnOldGame();
    const before = other.m.kvData.get(OLD.live);
    const plain = other.m.kv.set;
    other.m.kv.set = (k, v) => { if (k === LIVE_KEY) throw new Error('the disk is on fire'); plain(k, v); };
    await other.m.open().boot();
    expect(other.m.kvData.get(OLD.live)).toBe(before);
    // … and if making room does not help either, it is put back
    const tight = await leftByAnOldGame();
    const was = { live: tight.m.kvData.get(OLD.live), info: tight.m.kvData.get(OLD.liveInfo) };
    const put = tight.m.kv.set;
    tight.m.kv.set = (k, v) => { if (k === LIVE_KEY) throw new Error('QuotaExceededError'); put(k, v); };
    const t = tight.m.open();
    // (the game goes on from the slot, a day behind the live copy it could not take along)
    expect(Math.floor((await t.boot()).world!.t / 24)).toBe(Math.floor(tight.a.t / 24) - 1);
    expect(tight.m.kvData.get(OLD.live)).toBe(was.live);
    expect(tight.m.kvData.get(OLD.liveInfo)).toBe(was.info);
    tight.untouched();
  });

  it('a slot deleted before its carrying was finished stays deleted', async () => {
    const { m, untouched } = await leftByAnOldGame();
    const set = m.blobs.set;
    let broken = true;
    m.blobs.set = async (k, v) => { if (broken && k === 'v2.slot1') throw new Error('disk trouble'); return set(k, v); };
    let s = m.open();
    await s.boot();
    await s.remove(1);
    broken = false;
    s = m.open();
    await s.boot();
    expect(s.list()[1]).toBeNull();
    expect(m.blobData.has('v2.slot1')).toBe(false);
    untouched();
  });

  it('tells a world written by a newer game from one that cannot be read at all', () => {
    const w = createWorld(3);
    expect(fromNewerGame(serialize(w))).toBe(false);
    expect(fromNewerGame(fromTheFuture(w))).toBe(true);
    expect(deserialize(fromTheFuture(w))).toBeNull();
    for (const junk of ['', 'not json', 'null', '{"version":999}', '{"version":"13","ships":[]}', '{"version":2,"ships":[]}']) expect(fromNewerGame(junk), junk).toBe(false);
  });

  it('a world written by a newer game is never thrown away or written over: the slot is held, and says so', async () => {
    const m = memory();
    const w = createWorld(5);
    advance(w, 24 * 9);
    let s = m.open();
    await s.saveFull(w);
    const other = createWorld(42);
    expect(await s.importText(serialize(other), 'Other sea')).toBe(1);
    // a newer game plays the first slot for a while: the slot, then a live copy a day ahead of it
    const slotText = fromTheFuture(w);
    advance(w, 24);
    const liveText = fromTheFuture(w);
    m.blobData.set('v2.slot0', slotText);
    m.kvData.set(LIVE_KEY, liveText);

    // this (older) game is started
    s = m.open();
    const booted = await s.boot();
    expect(booted).toEqual({ slot: 0, world: null, seed: undefined, newer: true });
    // the slot is still listed, with what it held
    expect(s.list()[0]).toMatchObject({ seed: 5 });
    expect(m.open().list()[0]).toMatchObject({ seed: 5 });
    // nothing can be saved over it, it cannot be deleted, and no new world can be begun in it
    const fresh = createWorld(1);
    expect(s.saveLive(fresh)).toBeNull();
    expect(await s.saveFull(fresh)).toBe(false);
    await s.remove(0);
    await s.startFresh(0, 77);
    expect(s.list()[0]).toMatchObject({ seed: 5 });
    expect(m.kvData.get(LIVE_KEY)).toBe(liveText);
    expect(m.kvData.has('ltw.fresh')).toBe(false);
    // the newest copy of the newer world (the live one) has been put in the slot itself, as it stood
    expect(m.blobData.get('v2.slot0')).toBe(liveText);
    // starting it again changes nothing
    expect((await m.open().boot()).newer).toBe(true);
    expect(m.blobData.get('v2.slot0')).toBe(liveText);

    // the player goes to the other slot and plays there
    s = m.open();
    await s.boot();
    s.switchTo(1);
    s = m.open();
    const second = await s.boot();
    expect(second.world?.seed).toBe(42);
    expect(second.newer).toBeUndefined();
    advance(second.world!, 24 * 2);
    await s.saveFull(second.world!);
    // the newer world is whole, for the newer game to pick up
    expect(m.blobData.get('v2.slot0')).toBe(liveText);
    expect(s.list()[0]).toMatchObject({ seed: 5 });
    // and going back to it with this game still holds it
    s.switchTo(0);
    s = m.open();
    expect((await s.boot()).newer).toBe(true);
    expect(m.blobData.get('v2.slot0')).toBe(liveText);
  });

  it('holds a slot whose only copy (the slot, or the live copy alone) is from a newer game', async () => {
    for (const where of ['slot', 'live'] as const) {
      const m = memory();
      const w = createWorld(5);
      await m.open().saveFull(w);
      const text = fromTheFuture(w);
      if (where === 'slot') { m.kvData.delete(LIVE_KEY); m.blobData.set('v2.slot0', text); }
      else { m.blobData.delete('v2.slot0'); m.kvData.set(LIVE_KEY, text); }
      const s = m.open();
      expect((await s.boot()).newer, where).toBe(true);
      expect(s.list()[0], where).toMatchObject({ seed: 5 });
      expect(m.blobData.get('v2.slot0'), where).toBe(text);
      // a file from a newer game is refused by name, not as "not a chronicle"
      expect(await s.importText(text, 'x')).toBe('newer');
    }
  });
});
