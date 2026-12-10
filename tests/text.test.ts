// Every sentence the simulation can ask for must exist in both languages.
import { afterEach, describe, expect, it } from 'vitest';
import { FACTION } from '../src/sim/data';
import { advance } from '../src/sim/sim';
import { createWorld } from '../src/sim/world';
import type { ChronicleEvent } from '../src/sim/types';
import { HELP_KEYS, helpLines } from '../src/ui/fleet';
import { bindWorld, eventHtml, josa, setLang, t, tx } from '../src/ui/i18n';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';

const read = (html: string) => html.replace(/<[^>]*>/g, '');
const event = (type: string, more: Partial<ChronicleEvent> = {}): ChronicleEvent => ({ id: 1, t: 0, type, tag: 'world', weight: 1, data: {}, ...more });

afterEach(() => setLang('ko'));

describe('text', () => {
  it('has the same keys in English and Korean', () => {
    const a = Object.keys(en).sort();
    const b = Object.keys(ko).sort();
    expect(b.filter((k) => !(k in en))).toEqual([]);
    expect(a.filter((k) => !(k in ko))).toEqual([]);
  });

  it('uses the same placeholders in both languages', () => {
    const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
    const bad = Object.keys(en).filter((k) => k in ko && holes(en[k]) !== holes((ko as Record<string, string>)[k]));
    expect(bad).toEqual([]);
  });

  it('can describe everything that happens in a long run', () => {
    const missing = new Set<string>();
    const need = (k: string) => {
      if (!(k in en)) missing.add(k);
    };
    for (const seed of [20261203, 5]) {
      const w = createWorld(seed);
      for (let d = 0; d < 60; d++) {
        advance(w, 24);
        for (const s of w.ships) {
          const dec = s.decision;
          if (!dec) continue;
          need(dec.key);
          dec.reasons.forEach((r) => need(r.key));
          dec.options.forEach((o) => need(o.key));
        }
        for (const p of w.petitions) {
          need(p.type);
          p.choices.forEach((c) => need('pet.choice.' + c.key));
        }
        for (const f of Object.values(w.factions)) f.relationNotes.forEach((n) => need(n.key));
      }
      for (const e of w.chronicle) need(e.type);
      for (const g of w.graveyard) need('alm.fate.' + g.fate);
    }
    expect([...missing]).toEqual([]);
  });

  it('every sentence names its figures: no key ends up with a marker nobody resolves', () => {
    // (a Korean particle marker is two alternatives in square brackets; anything else in brackets is a slip of the pen)
    for (const [k, v] of Object.entries(ko)) for (const m of v.matchAll(/\[[^\]]*\]/g)) expect(m[0], k).toMatch(/^\[[가-힣]+\/[가-힣]+\]$/);
  });
});

describe('Korean particles', () => {
  // 돛, 약: a final consonant · 회, 가: none
  const AFTER_CONSONANT = ['타이드윅 자유돛', '금빛 맹약'];
  const AFTER_VOWEL = ['사프란 회', '낮은물 일가'];

  it('과 follows a final consonant and 와 a vowel, whichever way round the pair is written', () => {
    for (const marker of ['[과/와]', '[와/과]']) {
      for (const name of AFTER_CONSONANT) {
        expect(josa(`${name}${marker} 아우레마르`), marker).toBe(`${name}과 아우레마르`);
        // …also when the name is a link, or stands in quotes
        expect(josa(`<a class="ent">${name}</a>${marker} 분쟁`), marker).toBe(`<a class="ent">${name}</a>과 분쟁`);
        expect(josa(`‘${name}’${marker}`), marker).toBe(`‘${name}’과`);
      }
      for (const name of AFTER_VOWEL) {
        expect(josa(`${name}${marker} 아우레마르`), marker).toBe(`${name}와 아우레마르`);
        expect(josa(`<a class="ent">${name}</a>${marker} 분쟁`), marker).toBe(`<a class="ent">${name}</a>와 분쟁`);
        expect(josa(`‘${name}’${marker}`), marker).toBe(`‘${name}’와`);
      }
    }
  });

  it('the other pairs are read the same way whichever form is written first', () => {
    const pairs: [string, string][] = [['이', '가'], ['을', '를'], ['은', '는'], ['으로', '로'], ['이나', '나']];
    for (const [cons, vowel] of pairs) {
      for (const marker of [`[${cons}/${vowel}]`, `[${vowel}/${cons}]`]) {
        expect(josa(`금빛 맹약${marker}`), marker).toBe(`금빛 맹약${cons}`);
        expect(josa(`사프란 회${marker}`), marker).toBe(`사프란 회${vowel}`);
      }
    }
    // (ㄹ takes 로, not 으로)
    expect(josa('브라인무어[으로/로] · 미스트랄[으로/로] · 3[으로/로] · 2[으로/로]')).toBe('브라인무어로 · 미스트랄로 · 3으로 · 2로');
  });

  it('the houses are joined with the right particle in the sentences that name them', () => {
    setLang('ko');
    expect(FACTION.freesails.name.ko).toBe(AFTER_CONSONANT[0]);
    expect(FACTION.saffron.name.ko).toBe(AFTER_VOWEL[0]);
    const say = (type: string, factions: string[]) => read(eventHtml(event(type, { factions, portId: 'auremar' })));
    expect(say('ev.dispute', ['freesails'])).toMatch(/^타이드윅 자유돛과 /);
    expect(say('ev.dispute', ['saffron'])).toMatch(/^사프란 회와 /);
    expect(say('ev.feud', ['compact', 'lowwater'])).toMatch(/^금빛 맹약과 낮은물 일가 /);
    expect(say('ev.alliance', ['lowwater', 'compact'])).toMatch(/^낮은물 일가와 금빛 맹약이 /);
    expect(t('port.status.dispute', { faction: '타이드윅 자유돛' })).toBe('타이드윅 자유돛과 분쟁');
    expect(t('flag.card.pact', { band: '잿불 갈매기단' })).toMatch(/^잿불 갈매기단과 /);
    // in the file the pair is written one way only (the form after a consonant first), so that nobody copies the other
    for (const [k, v] of Object.entries(ko)) expect(v, k).not.toContain('[와/과]');
  });
});

describe('words that fit the figures', () => {
  it('a price is told as cheaper, dearer or about usual — never as "-1% against"', () => {
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      const say = (pct: number) => read(tx('why.cheapHere', { good: 'fish', port: 'auremar', pct }));
      expect(say(-18)).toContain('18%');
      expect(say(-18)).toContain(lang === 'ko' ? '쌉니다' : 'under');
      expect(say(12)).toContain('12%');
      expect(say(12)).toContain(lang === 'ko' ? '비싸지만' : 'over');
      for (const near of [-2, -1, 0, 1, 2]) {
        expect(say(near), String(near)).not.toMatch(/\d/);
        expect(say(near)).toBe(read(tx('why.cheapHere.par', { good: 'fish', port: 'auremar' })));
      }
      for (const pct of [-40, -3, -1, 0, 2, 3, 25]) {
        expect(say(pct)).not.toMatch(/[-−]\s?\d/); // no signed figure in a sentence
        expect(say(pct)).not.toMatch(/\{|\[/);
      }
    }
    // (the figures handed in are not changed by the telling)
    const params = { good: 'fish', port: 'auremar', pct: -7 };
    tx('why.cheapHere', params);
    expect(params.pct).toBe(-7);
  });

  it('a ship stopped with nothing aboard is not said to have paid "0 gold"', () => {
    const w = createWorld(3);
    bindWorld(w);
    const [pirate, victim] = [w.ships.find((s) => s.kind === 'pirate')!, w.ships.find((s) => s.kind === 'merchant')!];
    const water = Object.keys(w.waters)[0];
    for (const lang of ['ko', 'en'] as const) {
      setLang(lang);
      for (const type of ['ev.tribute', 'ev.plunder']) {
        const say = (loot: number) => read(eventHtml(event(type, { ships: [pirate.id, victim.id], waterId: water, data: { loot } })));
        expect(say(0)).not.toMatch(/\d/);
        expect(say(0)).toContain(pirate.name[lang]);
        expect(say(0)).toContain(victim.name[lang]);
        expect(say(0)).not.toMatch(/\{|\[|ev\./);
        expect(say(240)).toContain('240');
        expect(say(240)).not.toBe(say(0));
      }
    }
  });
});

describe('the player’s ships before a fleet is founded', () => {
  // sentences that may say "fleet" whatever the player has: they are about founding one, are shown only to a founded
  // fleet, or speak of a merchant house's ships (ev.charter)
  const MAY_SAY_FLEET = /^(flag\.|help\.|ev\.own\.(found|colours)$|own\.kicker\.fleet$|ev\.charter$)/;

  it('every sentence that says "fleet" has a sibling for the time before one is founded, and the sibling does not say it', () => {
    for (const [dict, word] of [[ko, /선단/], [en, /fleet/i]] as [Record<string, string>, RegExp][]) {
      for (const [key, text] of Object.entries(dict)) {
        if (key.endsWith('.loose')) {
          expect(key.slice(0, -'.loose'.length) in dict, key).toBe(true);
          expect(text, key).not.toMatch(word);
        } else if (word.test(text) && !MAY_SAY_FLEET.test(key)) expect(key + '.loose' in dict, `${key} says "fleet" and has no .loose sibling`).toBe(true);
      }
    }
  });

  it('the sibling is used until the fleet is founded, and not after', () => {
    setLang('ko');
    const w = createWorld(3);
    bindWorld(w);
    expect(t('own.purse')).toBe(ko['own.purse.loose']);
    expect(read(tx('why.patron', { port: 'tidewick' }))).not.toContain('선단');
    w.player.flag.founded = true;
    expect(t('own.purse')).toBe(ko['own.purse']);
    expect(read(tx('why.patron', { port: 'tidewick' }))).toContain('선단');
  });
});

describe('the menu’s help', () => {
  it('names the game’s buttons as the buttons name themselves, in both languages', () => {
    for (const [lang, dict] of [['ko', ko], ['en', en]] as const) {
      setLang(lang);
      const lines = helpLines();
      expect(lines).toHaveLength(HELP_KEYS.length);
      const all = lines.join('\n');
      expect(all).not.toMatch(/\{\w+\}|\[|help\./);
      // what one does in this game now: a ship under a flag, strategy, the two blessings, the purse, patronage, a fleet of one's own
      for (const k of ['own.launch', 'own.strategy', 'own.pick', 'own.dest', 'own.dock.title', 'ui.mine', 'flag.title', 'flag.choose.change', 'flag.found', 'own.sponsor', 'own.pledge',
        'own.boon', 'deed.whisper', 'deed.bless', 'insp.deeds', 'deed.relief', 'deed.fairwind', 'deed.ward']) expect(all, k).toContain(dict[k]);
    }
  });
});
