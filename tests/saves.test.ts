// Save slots: three worlds side by side, the newest copy wins, nothing is lost when switching.
import { describe as group, expect, it } from 'vitest';
import { LIVE_KEY, SLOT_COUNT, SaveStore, parseSeed, type BlobStore, type KV } from '../src/saves';
import { serialize } from '../src/sim/save';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';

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
    m.kvData.set(LIVE_KEY, serialize(w));
    const s = m.open();
    const b = await s.boot();
    expect(b.slot).toBe(0);
    expect(b.world?.t).toBe(w.t);
    await s.saveFull(b.world!);
    expect(s.list()[0]?.day).toBe(2);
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
    m.blobData.set('slot0', '{"version":999,"ships":[]}');
    const s2 = m.open();
    const b = await s2.boot();
    expect(b.world).toBeNull();
    expect(s2.list()[0]).toBeNull();
  });
});
