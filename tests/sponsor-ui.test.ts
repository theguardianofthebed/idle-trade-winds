// Patronage in the interface: the block in a harbour's panel, the list on the fleet page, and the sentences.
import { afterEach, describe, expect, it } from 'vitest';
import { FACTION, OWN_FACTION, PORT } from '../src/sim/data';
import { emit } from '../src/sim/chronicle';
import { canSponsor, dailyPatronage, setPledge, sponsor, sponsorCost } from '../src/sim/fleet';
import { PATRON, PATRON_STEPS, daysToFade, giftSize, notePatronGain, patronGain, patronGifts, patronGiven, patronPledge, patronPoints, patronStep } from '../src/sim/patron';
import { createWorld } from '../src/sim/world';
import type { World } from '../src/sim/types';
import { keeperHtml, newFleetUi, portFleetHtml } from '../src/ui/fleet';
import { bindWorld, eventHtml, setLang, tx } from '../src/ui/i18n';
import { FLAG, fleetDues, houseHomes, joinHouse } from '../src/sim/flag';
import { tariffFor } from '../src/sim/economy';
import { inspectorHtml } from '../src/ui/inspector';
import { en } from '../src/ui/lang/en';
import { ko } from '../src/ui/lang/ko';
import { grantShip } from '../scripts/grant';

const ui = newFleetUi();
/** a world with one of the player's ships afloat (launched at Auremar) and an empty purse */
function afloat(seed = 3): World {
  const w = createWorld(seed);
  grantShip(w, 'auremar');
  w.factions[OWN_FACTION].treasury = 0;
  return w;
}
const fill = (w: World, gold = 1e6) => { w.factions[OWN_FACTION].treasury = gold; };
/** give until the fleet stands on this step at the harbour */
function sponsorTo(w: World, portId: string, step: number) {
  fill(w);
  for (let k = 0; k < 40 && patronStep(w.ports[portId], OWN_FACTION) < step; k++) expect(sponsor(w, portId)).toBe(true);
  expect(patronStep(w.ports[portId], OWN_FACTION)).toBe(step);
}
/** let the days pass over one harbour's patronage (the rest of the world stands still) until the test says stop */
function fadeUntil(w: World, portId: string, done: () => boolean) {
  for (let d = 0; d < 20000 && !done(); d++) dailyPatronage(w, w.ports[portId]);
  expect(done()).toBe(true);
}
/** the text of a piece of html */
const read = (html: string) => html.replace(/<[^>]*>/g, '');
/** the benefit rows of the block: [reached, text] */
function perks(html: string): [boolean, string][] {
  const list = /<ul class="checks perks">([^]*?)<\/ul>/.exec(html)?.[1] ?? '';
  return [...list.matchAll(/<li class="(ok|no)"><i>(.)<\/i><span>([^<]*)<\/span><b>([^<]*)<\/b><\/li>/g)].map((m) => {
    expect(m[2]).toBe(m[1] === 'ok' ? '✓' : '·');
    return [m[1] === 'ok', m[3] + ' | ' + m[4]];
  });
}
/** a share as the interface prints it */
const pct = (x: number) => String(+(x * 100).toFixed(2));
const raw = /\{\w+\}|(?:ev|own|why|patron)\.[a-z]+[.\w]*/i;

afterEach(() => setLang('ko'));

describe('patronage in the interface', () => {
  it('is offered in a harbour only once a first ship has been launched, and never at the haven or an empty shore', () => {
    setLang('en');
    const w = createWorld(3);
    w.player.favor = 100;
    fill(w);
    expect(portFleetHtml(w, 'tidewick', ui)).not.toContain('data-own="sponsor"');
    expect(portFleetHtml(w, 'tidewick', ui)).not.toContain('class="patron"');
    expect(keeperHtml(w)).not.toContain(en['own.patrons']);
    grantShip(w, 'auremar');
    for (const port of ['tidewick', 'auremar']) {
      const html = portFleetHtml(w, port, ui);
      expect(html).toContain('class="patron"');
      expect(html).toContain(`data-own="sponsor" data-port="${port}"`);
      expect(html).toContain(en['own.patron.none']);
      expect(html).toContain(en['own.patron.hint']);
      // a stranger: nothing reached, nothing fading
      expect(perks(html).map((p) => p[0])).toEqual([false, false, false]);
      expect(html).not.toContain('patron-fade');
      expect(html).not.toContain('patron-books');
      expect(html).not.toContain('data-own="pledge"'); // (a stranger has no step to keep)
      expect(html).toMatch(/class="patron-bar" role="img" aria-label="[^"]+"><i style="width:0\.0%">/);
    }
    // the free anchorage is not a harbour the Keeper's gold goes to; an empty shore has nobody to give to
    expect(PORT.hook.kind).toBe('haven');
    expect(w.ports.gullrock.vacant).toBe(true);
    for (const port of ['hook', 'gullrock', 'bell']) {
      expect(portFleetHtml(w, port, ui)).not.toContain('sponsor');
      expect(portFleetHtml(w, port, ui)).not.toContain('patron');
      expect(inspectorHtml(w, { kind: 'port', id: port }, false, ui)).not.toContain('data-own="sponsor"');
    }
    // …and the whole harbour panel carries the block
    expect(inspectorHtml(w, { kind: 'port', id: 'tidewick' }, false, ui)).toContain('data-own="sponsor" data-port="tidewick"');
  });

  it('shows the price of the gift, and is disabled with the reason until the purse can pay it', () => {
    setLang('en');
    const w = afloat();
    const btn = (html: string) => /<button class="deed" data-own="sponsor"[^>]*>[^]*?<\/button>/.exec(html)![0];
    const cost = sponsorCost(w, 'tidewick');
    expect(cost).toBe(giftSize(w.ports.tidewick));
    let b = btn(portFleetHtml(w, 'tidewick', ui));
    expect(b).toContain('disabled');
    expect(b).toContain(en['own.noGold']);
    expect(b).toContain(en['own.sponsor']);
    expect(b).toContain(cost.toLocaleString('en-US'));
    fill(w, cost - 1);
    expect(btn(portFleetHtml(w, 'tidewick', ui))).toContain('disabled');
    fill(w, cost);
    b = btn(portFleetHtml(w, 'tidewick', ui));
    expect(b).not.toContain('disabled');
    expect(b).not.toContain(en['own.noGold']);
    expect(b).toContain(en['own.sponsor.tip']);
    // a harbour that remembers as much as it can takes no more, and says why
    fill(w);
    while (canSponsor(w, 'tidewick').ok) sponsor(w, 'tidewick');
    expect(canSponsor(w, 'tidewick').why).toBe('own.patronFull');
    b = btn(portFleetHtml(w, 'tidewick', ui));
    expect(b).toContain('disabled');
    expect(b).toContain(en['own.patronFull']);
  });

  it('names the step the fleet stands on and ticks what that step grants, and no more', () => {
    const w = afloat();
    fill(w);
    expect(sponsor(w, 'tidewick')).toBe(true);
    const gift = giftSize(w.ports.tidewick);
    expect(patronGiven(w.ports.tidewick, OWN_FACTION)).toBe(gift);
    sponsorTo(w, 'tidewick', 1);
    const given = patronGiven(w.ports.tidewick, OWN_FACTION);
    for (const [lang, dict] of [['ko', ko], ['en', en]] as const) {
      setLang(lang);
      const html = portFleetHtml(w, 'tidewick', ui);
      expect(html).toContain(`<b>${dict['patron.step.1']}</b>`);
      expect(html).not.toContain(dict['own.patron.none']);
      expect(html).toContain('patron-fade');
      const rows = perks(html);
      expect(rows.map((p) => p[0])).toEqual([true, false, false]);
      // each row says at which step it comes
      rows.forEach((p, i) => expect(p[1].endsWith(' | ' + dict['patron.step.' + (i + 1)])).toBe(true));
      // the bar: as far along as the standing, with a tick at each step
      const bar = /<div class="patron-bar"[^>]*>([^]*?)<\/div>/.exec(html)![0];
      expect(bar).toContain(`width:${((patronGifts(w.ports.tidewick, OWN_FACTION) / PATRON.cap) * 100).toFixed(1)}%`);
      expect(bar.match(/<u /g)!.length).toBe(PATRON_STEPS);
      PATRON.steps.forEach((at) => expect(bar).toContain(`left:${((at / PATRON.cap) * 100).toFixed(1)}%`));
      expect(bar).toContain(dict['patron.step.1']);
      // nothing unfilled, no key showing
      expect(read(html.replace(/></g, '> <'))).not.toMatch(raw);
    }
    // the harbour's books: what was given, and what the fleet's ships have saved and gained by it
    setLang('en');
    expect(patronGain(w.ports.tidewick, OWN_FACTION)).toBe(0);
    const books = (html: string) => read(/<p class="patron-books">[^]*?<\/p>/.exec(html)![0].replace(/<\/span>/g, ' | '));
    expect(books(portFleetHtml(w, 'tidewick', ui))).toBe(`${en['own.patron.given'].replace('{gold}', given.toLocaleString('en-US'))} | ${en['own.patron.gain'].replace('{gold}', '0')} | `);
    notePatronGain(w.ports.tidewick, OWN_FACTION, 1234.4);
    expect(books(portFleetHtml(w, 'tidewick', ui))).toContain(en['own.patron.gain'].replace('{gold}', '1,234'));
    setLang('ko');
    expect(books(portFleetHtml(w, 'tidewick', ui))).toContain(ko['own.patron.gain'].replace('{gold}', '1,234'));
    expect(portFleetHtml(w, 'corran', ui)).not.toContain('patron-books');
    // another harbour is still a stranger's
    expect(portFleetHtml(w, 'corran', ui)).toContain(ko['own.patron.none']);
    // and on up the steps
    for (let step = 2; step <= PATRON_STEPS; step++) {
      sponsorTo(w, 'tidewick', step);
      const html = portFleetHtml(w, 'tidewick', ui);
      expect(html).toContain(`<b>${ko['patron.step.' + step]}</b>`);
      expect(perks(html).map((p) => p[0])).toEqual([1, 2, 3].map((k) => k <= step));
    }
  });

  it('takes every figure it prints from PATRON', () => {
    setLang('en');
    const w = afloat();
    const keep = { edge: PATRON.edge, repair: PATRON.repair };
    try {
      const before = perks(portFleetHtml(w, 'tidewick', ui)).map((p) => p[1]);
      expect(before[0]).toContain(pct(1 - keep.repair) + '%');
      expect(before[1]).toContain(pct(keep.edge[2]) + '%');
      expect(before[2]).toContain(pct(keep.edge[3]) + '%');
      PATRON.edge = [0, 0, 0.0725, 0.19];
      PATRON.repair = 0.8;
      const after = perks(portFleetHtml(w, 'tidewick', ui)).map((p) => p[1]);
      expect(after[0]).toContain('20%');
      expect(after[1]).toContain('7.25%');
      expect(after[1]).not.toContain(pct(keep.edge[2]) + '%');
      expect(after[2]).toContain('19%');
      // no trailing zeros, no long tails
      expect(after.join(' ')).not.toMatch(/\d\.\d*0%|\d\.\d{3,}/);
    } finally {
      PATRON.edge = keep.edge;
      PATRON.repair = keep.repair;
    }
    expect(perks(portFleetHtml(w, 'tidewick', ui))[1][1]).toContain(pct(keep.edge[2]) + '%');
    // (the texts themselves carry no figure of their own)
    for (const dict of [en, ko] as Record<string, string>[]) {
      for (const k of Object.keys(dict).filter((x) => /^(own\.patron|own\.sponsor|own\.patrons|patron\.|ev\.own\.(sponsor|patron)|why\.patron)/.test(x))) expect(dict[k]).not.toMatch(/\d/);
    }
  });

  it('lists the harbours the fleet sponsors on the fleet page, the best friend first', () => {
    setLang('en');
    const w = afloat();
    let page = keeperHtml(w);
    expect(page).toContain(en['own.patrons']);
    expect(page).toContain(en['own.patrons.none']);
    expect(page).not.toContain('class="patrons"');
    sponsorTo(w, 'corran', 1);
    sponsorTo(w, 'tidewick', 2);
    page = keeperHtml(w);
    expect(page).not.toContain(en['own.patrons.none']);
const rows = [...page.matchAll(/<li class="(ok|no)"><a class="ent ent-port" data-sel="port:(\w+)">([^<]*)<\/a><b>([^<]*)<\/b><div class="patron-bar"[^]*?<\/div><small>([^<]*)<\/small><small class="books">([^]*?)<\/small><\/li>/g)];
    expect(rows.map((m) => m[2])).toEqual(['tidewick', 'corran']);
    expect(rows[0][3]).toBe(PORT.tidewick.name.en);
    expect(rows[0][4]).toBe(en['patron.step.2']);
    expect(rows[1][4]).toBe(en['patron.step.1']);
    expect(rows[0][5]).toMatch(/\d+ days/);
    // each harbour's books in its line, and the sum of them under the list
    const n = (x: number) => Math.round(x).toLocaleString('en-US');
    const book = (given: number, gain: number) => en['own.patrons.books'].replace('{given}', n(given)).replace('{gain}', n(gain));
    const total = (html: string) => read(/<p class="patron-books total">[^]*?<\/p>/.exec(html)![0].replace(/<\/span>/g, ' | '));
    const sum = (given: number, gain: number) => `${en['own.patrons.given'].replace('{gold}', n(given))} | ${en['own.patrons.gain'].replace('{gold}', n(gain))} | `;
    const [tide, corr] = [patronGiven(w.ports.tidewick, OWN_FACTION), patronGiven(w.ports.corran, OWN_FACTION)];
    expect(tide).toBeGreaterThan(0);
    expect(corr).toBeGreaterThan(0);
    expect(read(rows[0][6])).toBe(book(tide, 0));
    expect(read(rows[1][6])).toBe(book(corr, 0));
    expect(total(page)).toBe(sum(tide + corr, 0));
    notePatronGain(w.ports.tidewick, OWN_FACTION, 310.2);
    notePatronGain(w.ports.corran, OWN_FACTION, 45);
    page = keeperHtml(w);
    expect(read(page)).toContain(book(tide, 310));
    expect(read(page)).toContain(book(corr, 45));
    expect(total(page)).toBe(sum(tide + corr, 355));
    // a standing that has faded below the first step is still remembered, and still listed, but grants nothing
    fadeUntil(w, 'corran', () => patronStep(w.ports.corran, OWN_FACTION) === 0);
    expect(patronPoints(w.ports.corran, OWN_FACTION)).toBeGreaterThan(0);
    page = keeperHtml(w);
    expect(page).toContain(`<li class="no"><a class="ent ent-port" data-sel="port:corran">`);
    expect(page).toContain(`<b>${en['patron.step.0']}</b>`);
    expect(read(page.replace(/></g, '> <'))).not.toMatch(raw);
    // …and one that has faded away altogether leaves the list, but stays in the sum
    fadeUntil(w, 'corran', () => patronPoints(w.ports.corran, OWN_FACTION) === 0);
    page = keeperHtml(w);
    expect(page).not.toContain('port:corran');
    expect(page).toContain('port:tidewick');
    expect(total(page)).toBe(sum(tide + corr, 355));
    fadeUntil(w, 'tidewick', () => patronPoints(w.ports.tidewick, OWN_FACTION) === 0);
    page = keeperHtml(w);
    expect(page).toContain(en['own.patrons.none']);
    expect(total(page)).toBe(sum(tide + corr, 355));
    // the chronicle told of each step lost on the way down, in words
    const fades = w.chronicle.filter((e) => e.type === 'ev.own.patronFade');
    expect(fades.map((e) => `${e.portId}:${e.data!.step}`)).toEqual(['corran:0', 'tidewick:1', 'tidewick:0']);
    for (const e of fades) expect(read(eventHtml(e))).not.toMatch(raw);
  });

  it('offers a patron a switch to have the purse keep the step, and says so when it is on', () => {
    setLang('en');
    const w = afloat();
    const sw = (html: string) => /<button class="rule[^>]*data-own="pledge"[^>]*>[^]*?<\/button>/.exec(html)?.[0] ?? '';
    const days = (key: string, port: string) => en[key].replace('{days}', String(Math.max(1, daysToFade(w.ports[port], OWN_FACTION))));
    expect(sw(portFleetHtml(w, 'tidewick', ui))).toBe('');
    expect(setPledge(w, 'tidewick', true)).toBe(false);
    sponsorTo(w, 'tidewick', 1);
    const held = patronStep(w.ports.tidewick, OWN_FACTION);
    // off: the same markup as the switches of a ship's strategy, and the block says when the step slips
    let html = portFleetHtml(w, 'tidewick', ui);
    expect(sw(html)).toContain('class="rule "');
    expect(sw(html)).toContain('role="switch" aria-checked="false"');
    expect(sw(html)).toContain('data-port="tidewick" data-v="1"');
    expect(sw(html)).toContain(en['own.pledge']);
    expect(sw(html)).toContain(`title="${en['own.pledge.tip']}"`);
    expect(read(html)).toContain(days('own.patron.fade', 'tidewick'));
    expect(keeperHtml(w)).not.toContain(`>${en['own.patrons.kept']}<`);
    expect(read(keeperHtml(w))).toContain(days('own.patrons.fade', 'tidewick'));
    // on: the purse keeps the step, and the block says that instead
    expect(setPledge(w, 'tidewick', true)).toBe(true);
    expect(patronPledge(w.ports.tidewick, OWN_FACTION)).toBe(held);
    html = portFleetHtml(w, 'tidewick', ui);
    expect(sw(html)).toContain('class="rule on"');
    expect(sw(html)).toContain('aria-checked="true"');
    expect(sw(html)).toContain('data-v="0"');
    expect(read(html)).toContain(days('own.patron.kept', 'tidewick'));
    expect(read(html)).not.toContain(days('own.patron.fade', 'tidewick'));
    expect(html).not.toContain(en['own.patron.kept.short']);
    // …and the fleet page marks the harbour as kept
    let page = keeperHtml(w);
    expect(page).toMatch(new RegExp(`port:tidewick">[^<]*</a><b>${en['patron.step.' + held]} <span class="strat-own">${en['own.patrons.kept']}</span></b>`));
    expect(read(page)).toContain(days('own.patrons.keptIn', 'tidewick'));
    expect(read(page)).not.toContain(days('own.patrons.fade', 'tidewick'));
    // a gift that climbs a step takes the pledge up with it
    sponsorTo(w, 'tidewick', held + 1);
    expect(patronPledge(w.ports.tidewick, OWN_FACTION)).toBe(held + 1);
    // a purse too thin to give is said plainly, in the colour of a warning; the pledge stands
    // (only once it matters: while the step is safe for weeks yet, an empty purse is no news)
    fill(w, 0);
    expect(daysToFade(w.ports.tidewick, OWN_FACTION)).toBeGreaterThan(10);
    expect(portFleetHtml(w, 'tidewick', ui)).not.toContain(en['own.patron.kept.short']);
    expect(keeperHtml(w)).not.toContain(en['own.patrons.short']);
    fadeUntil(w, 'tidewick', () => daysToFade(w.ports.tidewick, OWN_FACTION) <= 10);
    expect(patronStep(w.ports.tidewick, OWN_FACTION)).toBe(held + 1);
    html = portFleetHtml(w, 'tidewick', ui);
    expect(html).toContain(`<p class="note own-red">${en['own.patron.kept.short']}</p>`);
    expect(sw(html)).toContain('class="rule on"');
    page = keeperHtml(w);
    expect(page).toContain(`<small class="warn">${en['own.patrons.short']}</small>`);
    // the step slips while the purse is empty: the switch stays (to take the pledge back), and the block names the step it wants back
    fadeUntil(w, 'tidewick', () => patronStep(w.ports.tidewick, OWN_FACTION) === held);
    expect(patronPledge(w.ports.tidewick, OWN_FACTION)).toBe(held + 1);
    html = portFleetHtml(w, 'tidewick', ui);
    expect(read(html)).toContain(en['own.patron.kept.back'].replace('{step}', en['patron.step.' + (held + 1)]));
    expect(html).toContain(en['own.patron.kept.short']);
    // gold again: the purse makes it good the next day
    fill(w);
    dailyPatronage(w, w.ports.tidewick);
    expect(patronStep(w.ports.tidewick, OWN_FACTION)).toBe(held + 1);
    html = portFleetHtml(w, 'tidewick', ui);
    expect(html).not.toContain(en['own.patron.kept.short']);
    expect(read(html)).toContain(days('own.patron.kept', 'tidewick'));
    // taken back: the block speaks of slipping again
    expect(setPledge(w, 'tidewick', false)).toBe(true);
    expect(patronPledge(w.ports.tidewick, OWN_FACTION)).toBe(0);
    html = portFleetHtml(w, 'tidewick', ui);
    expect(sw(html)).toContain('aria-checked="false"');
    expect(read(html)).toContain(days('own.patron.fade', 'tidewick'));
    expect(keeperHtml(w)).not.toContain(`>${en['own.patrons.kept']}<`);
    // both languages say all of it
    for (const dict of [en, ko] as Record<string, string>[]) {
      for (const k of ['own.pledge', 'own.pledge.tip', 'own.patron.kept', 'own.patron.kept.back', 'own.patron.kept.short', 'own.patrons.kept', 'own.patrons.keptIn', 'own.patrons.short']) expect(dict[k], k).toBeTruthy();
    }
  });

  it('has a sentence in both languages for every gift, step and fading', () => {
    const w = afloat();
    const say = (type: string, step: number) => {
      emit(w, { type, tag: 'player', weight: 1, portId: 'tidewick', factions: [OWN_FACTION], pos: PORT.tidewick.dock, data: type === 'ev.own.patronFade' ? { step } : { gold: 500, step } });
      return eventHtml(w.chronicle[w.chronicle.length - 1]);
    };
    for (const [lang, dict] of [['ko', ko], ['en', en]] as const) {
      setLang(lang);
      const port = PORT.tidewick.name[lang];
      expect(say('ev.own.sponsor', 1)).toContain(port);
      expect(say('ev.own.sponsor', 1)).toContain('500');
      for (let step = 1; step <= PATRON_STEPS; step++) {
        expect(say('ev.own.patron', step)).toContain(dict['patron.step.' + step]);
        const fade = say('ev.own.patronFade', step - 1);
        expect(fade).toContain(port);
        // slipping out of patronage altogether is said in its own words, not as "step: not a patron"
        if (step > 1) expect(fade).toContain(dict['patron.step.' + (step - 1)]);
        else expect(fade).not.toContain(dict['patron.step.0']);
      }
      for (const s of [say('ev.own.sponsor', 2), say('ev.own.patron', 3), say('ev.own.patronFade', 2), say('ev.own.patronFade', 0), tx('why.patron', { port: 'tidewick' })]) {
        expect(read(s)).not.toMatch(raw);
        expect(s).not.toContain('[');
      }
      expect(tx('why.patron', { port: 'tidewick' })).toContain('data-sel="port:tidewick"');
    }
    // the keys the simulation asks for, and the ones the interface no longer uses
    for (const dict of [en, ko] as Record<string, string>[]) {
      for (const k of ['ev.own.sponsor', 'ev.own.patron', 'ev.own.patronFade', 'ev.own.patronFade.gone', 'ev.own.endow', 'why.patron', 'own.patronFull', 'own.noGold', 'own.badPort',
        'patron.step.0', 'patron.step.1', 'patron.step.2', 'patron.step.3']) expect(dict[k], k).toBeTruthy();
      for (const k of ['own.endow', 'own.endow.tip', 'own.endowed.toast']) expect(k in dict, k).toBe(false);
    }
    expect(PATRON_STEPS).toBe(3); // (a fourth step would need a name)
  });

  it('at a home of the flag’s house the block says what the flag gives already, and what a gift would really add', () => {
    for (const [lang, dict] of [['ko', ko], ['en', en]] as const) {
      setLang(lang);
      const w = afloat();
      bindWorld(w);
      expect(joinHouse(w, 'lowwater')).toBe(true);
      const home = houseHomes('lowwater')[0];
      const port = w.ports[home];
      fill(w);
      const rows = (id: string) => [...(/<ul class="checks perks">([^]*?)<\/ul>/.exec(portFleetHtml(w, id, ui))?.[1] ?? '').matchAll(/<li class="(\w+)"><i>(.)<\/i><span>([^<]*)<\/span>/g)].map((m) => ({ cls: m[1], mark: m[2], text: m[3] }));
      // (the flag's repair is as good as a patron's, and a patron's price better than kin's: what the lines below rest on)
      expect(FLAG.repair).toBeLessThanOrEqual(PATRON.repair);
      expect(PATRON.edge[2]).toBeGreaterThan(FLAG.edge);
      // the harbour asks dues of the house's ships just now: the first step would add that, and only that
      port.standing.lowwater = port.standing[OWN_FACTION] = 0;
      const dues = Math.round(fleetDues(w, port) * 100);
      expect(dues).toBeGreaterThan(0);
      let got = rows(home);
      expect(got).toHaveLength(PATRON_STEPS);
      expect(got[0]).toEqual({ cls: 'no', mark: '·', text: dict['own.patron.perk.1.kin'].replace('{dues}', String(dues)) });
      expect(got[0].text).not.toBe(dict['own.patron.perk.1'].replace('{pct}', pct(1 - PATRON.repair)));
      // a patron's price takes the place of kin's — it is not added to it
      expect(got[1].text).toBe(dict['own.patron.perk.2.kin'].replace(/\{pct\}/g, pct(PATRON.edge[2])).replace('{kin}', pct(FLAG.edge)));
      expect(got[2].text).toBe(dict['own.patron.perk.more.kin'].replace(/\{pct\}/g, pct(PATRON.edge[3])).replace('{kin}', pct(FLAG.edge)));
      const block = portFleetHtml(w, home, ui);
      expect(read(block)).toContain(read(dict['own.patron.kin']).replace('{house}', FACTION.lowwater.name[lang]));
      expect(read(block)).not.toMatch(raw);
      // the house is welcome enough to be asked nothing: then the flag covers the whole first step, and the row is ticked in the flag's colour
      port.standing.lowwater = 100;
      expect(fleetDues(w, port)).toBe(0);
      got = rows(home);
      expect(got[0]).toEqual({ cls: 'kin', mark: '✓', text: dict['own.patron.perk.1.kin.free'] });
      // a patron in earnest: the step is had, and told as any patron's
      sponsorTo(w, home, 1);
      got = rows(home);
      expect(got[0]).toEqual({ cls: 'ok', mark: '✓', text: dict['own.patron.perk.1'].replace('{pct}', pct(1 - PATRON.repair)) });
      expect(got[1].text).toBe(dict['own.patron.perk.2.kin'].replace(/\{pct\}/g, pct(PATRON.edge[2])).replace('{kin}', pct(FLAG.edge)));
      sponsorTo(w, home, 2);
      expect(rows(home)[1]).toEqual({ cls: 'ok', mark: '✓', text: dict['own.patron.perk.2'].replace(/\{pct\}/g, pct(PATRON.edge[2])) });
      // a harbour that is no home of the flag's house: the lines are the plain ones, and nothing is said of the flag
      const away = portFleetHtml(w, 'tidewick', ui);
      expect(away).not.toContain('patron-kin');
      expect(rows('tidewick').map((r) => r.text)).toEqual([
        dict['own.patron.perk.1'].replace('{pct}', pct(1 - PATRON.repair)),
        dict['own.patron.perk.2'].replace(/\{pct\}/g, pct(PATRON.edge[2])),
        dict['own.patron.perk.more'].replace(/\{pct\}/g, pct(PATRON.edge[3])),
      ]);
    }
  });

  it('harbour dues go by one name, and the figure beside each house is said to be the dues its ships pay', () => {
    // one word for one thing: no "tariff" beside "harbour dues"
    for (const [k, v] of Object.entries(ko)) expect(v, k).not.toContain('관세');
    for (const [k, v] of Object.entries(en)) expect(v, k).not.toMatch(/tariff/i);
    for (const [lang, dict] of [['ko', ko], ['en', en]] as const) {
      setLang(lang);
      const w = afloat();
      bindWorld(w);
      const port = w.ports.tidewick;
      const panel = inspectorHtml(w, { kind: 'port', id: 'tidewick' }, false, ui);
      // the headline figure is the full rate; the list says what its two columns are, and how the dues come down from that rate
      expect(panel).toContain(`<span>${dict['port.tariff']}</span><b>${Math.round(port.tariff * 100)}%</b>`);
      expect(read(panel)).toContain(dict['port.standing']);
      expect(panel).toContain(`<div class="kv-head"><span>${dict['port.welcome']}</span><b>${dict['port.dues']}</b></div>`);
      expect(read(panel)).toContain(dict['port.standing.hint'].replace('{pct}', String(Math.round(port.tariff * 100))));
      expect(panel).toMatch(new RegExp(`data-sel="faction:compact"[^]*?<b title="[^"]*">${Math.round(tariffFor(port, 'compact') * 100)}%</b>`));
      // "in harbour now" heads the block once, not twice in a row
      expect(panel.split(dict['port.inHarbour']).length - 1).toBe(1);
      expect(read(panel)).not.toMatch(raw);
    }
  });
});
