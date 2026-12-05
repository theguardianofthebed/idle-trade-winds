// Petition cards (bottom right).
//
// A card is built once, when its petition arrives, and is then left alone: only the
// countdown text and the buttons' availability are touched in place. (Rebuilding the
// whole card whenever the countdown changed made it rise into view again every game
// hour, which read as the same request arriving over and over.)
import type { Petition, World } from '../sim/types';
import { ICON } from './icons';
import { getLang, t, tx } from './i18n';

/** the words and buttons of a card: nothing in here may depend on the hour or on the player's Favour */
export function petitionBody(p: Petition): string {
  const params: Record<string, string | number> = { ...p.data };
  if (getLang() === 'ko' && params.stormKo) params.storm = params.stormKo;
  if (p.portId) params.port = p.portId;
  if (p.shipId) params.ship = p.shipId;
  if (p.waterId) params.water = p.waterId;
  if (p.good) params.good = p.good;
  const btns = p.choices.map((c) =>
    `<button class="btn ${c.key === 'decline' ? 'ghost' : 'primary'}" data-pet="${p.id}" data-choice="${c.key}" data-cost="${c.cost}">${t('pet.choice.' + c.key)}${c.cost ? `<span class="deed-cost">${ICON.spark}${c.cost}</span>` : ''}</button>`).join('');
  return `<header>${ICON.lantern}<b>${t('pet.title')}</b><small></small></header><p>${tx(p.type, params)}</p><div class="pet-btns">${btns}</div>`;
}

/** how long the petition still stands: in days while there is more than a day, then in hours */
export function petitionExpiry(w: World, p: Petition): string {
  const left = p.expiresT - w.t;
  if (left >= 24) return t('pet.expires.days', { n: Math.round(left / 24) });
  return t('pet.expires', { n: Math.max(1, Math.round(left)) });
}

/** the id of the card a petition is shown in (a change of language makes a new card) */
export function petitionKey(p: Petition): string {
  return `${p.id}:${getLang()}`;
}

/**
 * Bring the cards in `host` in line with the world's petitions without rebuilding the ones
 * already there. `mode`: 'cards' = all cards, 'chip' = only a small lantern with a count,
 * 'both' = the lantern and, under it, the cards (the player opened the lantern).
 */
export function syncPetitions(host: HTMLElement, w: World, mode: 'cards' | 'chip' | 'both'): void {
  const pets = w.petitions;
  // the lantern
  let chip = host.querySelector<HTMLElement>('.pet-chip');
  if (mode === 'cards' || !pets.length) chip?.remove();
  else {
    if (!chip) {
      chip = document.createElement('button');
      chip.className = 'pet-chip panel';
      chip.dataset.act = 'pets-peek';
      chip.innerHTML = `${ICON.lantern}<span></span>`;
      host.prepend(chip);
    }
    const label = t('pet.chip', { n: pets.length });
    const span = chip.querySelector('span')!;
    if (span.textContent !== label) span.textContent = label;
    chip.classList.toggle('on', mode === 'both');
  }
  // the cards
  const want = new Map(mode === 'chip' ? [] : pets.map((p) => [petitionKey(p), p] as const));
  const have = new Map<string, HTMLElement>();
  for (const el of Array.from(host.querySelectorAll<HTMLElement>('.petition'))) {
    if (want.has(el.dataset.key!)) have.set(el.dataset.key!, el);
    else el.remove();
  }
  for (const [key, p] of want) {
    let el = have.get(key);
    if (!el) {
      el = document.createElement('div');
      el.className = 'petition panel';
      el.dataset.key = key;
      el.innerHTML = petitionBody(p);
      host.appendChild(el);
    }
    const small = el.querySelector('small')!;
    const left = petitionExpiry(w, p);
    if (small.textContent !== left) small.textContent = left;
    for (const b of Array.from(el.querySelectorAll<HTMLButtonElement>('button[data-cost]'))) {
      const off = +b.dataset.cost! > w.player.favor;
      if (b.disabled !== off) b.disabled = off;
    }
  }
}
