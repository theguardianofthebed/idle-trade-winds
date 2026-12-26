// Small hand-drawn SVG icons (no emoji: they render differently on every OS).
import { GOOD } from '../sim/data';
import type { GoodId } from '../sim/types';

const svg = (body: string, cls = 'ico', vb = '0 0 24 24') => `<svg class="${cls}" viewBox="${vb}" aria-hidden="true">${body}</svg>`;
const S = 'fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';

export const ICON: Record<string, string> = {
  trade: svg(`<g ${S}><path d="M12 4v16M5 8h14M5 8l-2.5 6a3 3 0 0 0 5 0L5 8zM19 8l-2.5 6a3 3 0 0 0 5 0L19 8zM8 20h8"/></g>`),
  coin: svg(`<g ${S}><ellipse cx="12" cy="8" rx="7" ry="3.2"/><path d="M5 8v4c0 1.8 3.1 3.2 7 3.2s7-1.4 7-3.2V8M5 12v4c0 1.8 3.1 3.2 7 3.2s7-1.4 7-3.2v-4"/></g>`),
  piracy: svg(`<g ${S}><path d="M5 5l14 14M19 5L5 19M5 5l1 3M5 5l3 1M19 5l-1 3M19 5l-3 1"/><circle cx="12" cy="12" r="2.2"/></g>`),
  skull: svg(`<g ${S}><path d="M6 11a6 6 0 1 1 12 0c0 2.2-1 3.6-2 4.4V18H8v-2.6C7 14.6 6 13.200 6 11z"/><circle cx="9.700" cy="11" r="1.200"/><circle cx="14.300" cy="11" r="1.200"/><path d="M10.500 18v2M13.500 18v2"/></g>`),
  weather: svg(`<g ${S}><path d="M7 15a4 4 0 0 1 .5-8 5 5 0 0 1 9.600 1.300A3.400 3.400 0 0 1 17 15H7z"/><path d="M12 15l-2 3.500h3L11 22"/></g>`),
  port: svg(`<g ${S}><path d="M4 20h16M6 20v-7l4-3 4 3v7M14 14h4v6M9 20v-3h2v3M10 10V5l3 1.500-3 1.500"/></g>`),
  crew: svg(`<g ${S}><circle cx="12" cy="5" r="2"/><path d="M12 7v13M8 11h8M5 14c0 3.500 3 6 7 6s7-2.500 7-6"/></g>`),
  faction: svg(`<g ${S}><path d="M6 21V4M6 5c3-1.500 5 1.500 8 0s4-1 4-1v8s-1-.5-4 1-5-1.500-8 0"/></g>`),
  player: svg(`<g ${S}><path d="M4 9c3-3 6 3 9 0s4-2 7 0M4 15c3-3 6 3 9 0s4-2 7 0"/><circle cx="18.500" cy="5" r="1" fill="currentColor"/></g>`),
  world: svg(`<g ${S}><circle cx="12" cy="12" r="8"/><path d="M12 4l2.500 8-2.500 8-2.500-8z"/></g>`),
  storm: svg(`<g ${S}><path d="M7 14a4 4 0 0 1 .5-8 5 5 0 0 1 9.600 1.300A3.400 3.400 0 0 1 17 14H7zM9 17l-1 3M13 17l-1 3M17 17l-1 3"/></g>`),
  sun: svg(`<g ${S}><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600l1.400 1.400M17 17l1.400 1.400M5.600 18.400L7 17M17 7l1.400-1.400"/></g>`),
  moon: svg(`<g ${S}><path d="M19 14.500A8 8 0 0 1 9.500 5a7 7 0 1 0 9.500 9.500z"/></g>`),
  cloud: svg(`<g ${S}><path d="M7 17a4 4 0 0 1 .5-8 5 5 0 0 1 9.600 1.300A3.400 3.400 0 0 1 17 17H7z"/></g>`),
  fog: svg(`<g ${S}><path d="M4 9h13M7 13h13M4 17h11"/></g>`),
  rain: svg(`<g ${S}><path d="M7 13a4 4 0 0 1 .5-8 5 5 0 0 1 9.600 1.300A3.400 3.400 0 0 1 17 13H7zM9 16v3M12 17v3M15 16v3"/></g>`),
  book: svg(`<g ${S}><path d="M4 5c3-1 5-1 8 1 3-2 5-2 8-1v13c-3-1-5-1-8 1-3-2-5-2-8-1V5zM12 6v13"/></g>`),
  wind: svg(`<g ${S}><path d="M3 9h10a2.500 2.500 0 1 0-2.500-2.500M3 13h15a2.500 2.500 0 1 1-2.500 2.500M3 17h7"/></g>`),
  eye: svg(`<g ${S}><path d="M2.500 12S6 6 12 6s9.500 6 9.500 6-3.500 6-9.500 6-9.500-6-9.500-6z"/><circle cx="12" cy="12" r="2.500"/></g>`),
  tag: svg(`<g ${S}><path d="M4 12V5h7l9 9-7 7-9-9z"/><circle cx="8" cy="9" r="1"/></g>`),
  pause: svg(`<g fill="currentColor"><rect x="7" y="5" width="3.400" height="14" rx="1"/><rect x="13.600" y="5" width="3.400" height="14" rx="1"/></g>`),
  play: svg(`<path fill="currentColor" d="M8 5.500v13a.8.800 0 0 0 1.200.7l10.300-6.500a.8.800 0 0 0 0-1.400L9.200 4.800A.8.800 0 0 0 8 5.500z"/>`),
  ff: svg(`<path fill="currentColor" d="M4 6v12a.7.700 0 0 0 1.100.6L12 13.500V18a.7.700 0 0 0 1.100.6l7.400-6a.7.700 0 0 0 0-1.200l-7.400-6A.7.700 0 0 0 12 6v4.500L5.100 5.400A.7.700 0 0 0 4 6z"/>`),
  close: svg(`<g ${S}><path d="M6 6l12 12M18 6L6 18"/></g>`),
  menu: svg(`<g ${S}><path d="M5 7h14M5 12h14M5 17h14"/></g>`),
  target: svg(`<g ${S}><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></g>`),
  spark: svg(`<path fill="currentColor" d="M12 2l1.800 6.200L20 10l-6.200 1.800L12 18l-1.800-6.200L4 10l6.200-1.800z"/>`),
  shield: svg(`<g ${S}><path d="M12 3l7 2.500v5.500c0 4.500-3 8-7 10-4-2-7-5.500-7-10V5.500L12 3z"/></g>`),
  ship: svg(`<g ${S}><path d="M3 15h18l-2.500 5h-13L3 15zM12 15V3M12 4c4 1.500 6 4.500 6.500 8H12M12 6c-2.500 1.500-4 3.500-4.500 6H12"/></g>`),
  lantern: svg(`<g ${S}><path d="M9 7h6l1.500 3v6L15 19H9l-1.500-3v-6L9 7zM10 4h4M12 4v3M12 11v4"/></g>`),
  up: svg(`<path fill="currentColor" d="M12 5l7 9H5z"/>`),
  down: svg(`<path fill="currentColor" d="M12 19l7-9H5z"/>`),
  film: svg(`<g ${S}><rect x="4" y="6" width="16" height="12" rx="2"/><path d="M10 9.500v5l4.500-2.500z"/></g>`),
  help: svg(`<g ${S}><circle cx="12" cy="12" r="8.500"/><path d="M9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.7.400-1 .9-1 1.700M12 16.500v.2"/></g>`),
};

export function iconFor(type: string, tag: string): string {
  if (type.startsWith('ev.sunk') || type === 'ev.captured' || type === 'ev.wanted' || type === 'ev.wantedEnd') return ICON.skull;
  if (type.startsWith('ev.storm')) return ICON.storm;
  if (type === 'ev.festival' || type === 'ev.deed.festival' || type === 'ev.feastSoon' || type === 'ev.orderFeast') return ICON.lantern;
  if (type.startsWith('ev.warden') || type === 'ev.newCutter') return ICON.shield;
  if (type.startsWith('ev.trade') || type === 'ev.endow' || type === 'ev.find.flotsam') return ICON.coin;
  if (type.startsWith('ev.find.') || type.startsWith('ev.luck.')) return ICON.spark;
  if (type === 'ev.own.sponsor' || type === 'ev.own.patron' || type === 'ev.own.pledge' || type === 'ev.own.endow') return ICON.coin;
  if (type.startsWith('ev.own.')) return ICON.ship;
  return ICON[tag] ?? ICON.world;
}

// --- goods -------------------------------------------------------------------
const G: Record<GoodId, string> = {
  grain: `<path d="M8 15V6" stroke-width="1.200"/><path d="M8 6c-1.600-.6-2-2-1.500-3.200C7.700 3.200 8.300 4.500 8 6zm0 3C6.200 8.700 5.300 7.500 5.400 6 6.800 6 8 7.200 8 9zm0 3C6.200 11.700 5.300 10.500 5.400 9 6.800 9 8 10.200 8 12zm0-3c1.800-.3 2.700-1.500 2.600-3C9.200 6 8 7.200 8 9zm0 3c1.800-.3 2.700-1.500 2.600-3C9.200 9 8 10.200 8 12z" fill="currentColor" stroke="none"/>`,
  fish: `<path d="M2 8c2-3 6-3.500 9-1l3-2v6l-3-2c-3 2.500-7 2-9-1z" fill="currentColor" stroke="none"/><circle cx="5" cy="7.500" r=".8" fill="#0b1524" stroke="none"/>`,
  salt: `<path d="M2.500 13L8 4l5.500 9z" fill="currentColor" stroke="none"/><path d="M6 10l1 1M9.500 9l1 1.500M8 7l.6.8" stroke="#8fa3b8" stroke-width=".9"/>`,
  timber: `<rect x="2" y="4" width="12" height="3.600" rx="1.800" fill="currentColor" stroke="none"/><rect x="2" y="8.600" width="12" height="3.600" rx="1.800" fill="currentColor" stroke="none" opacity=".8"/><circle cx="12.200" cy="5.800" r=".9" fill="#5a3d24" stroke="none"/><circle cx="12.200" cy="10.400" r=".9" fill="#5a3d24" stroke="none"/>`,
  ore: `<path d="M3 11l2-6 4-2 4 4-1 5-5 2z" fill="currentColor" stroke="none"/><path d="M5 5l3 3 5-1M8 8l-1 6" stroke="#4b5066" stroke-width=".8" fill="none"/>`,
  cloth: `<path d="M3 4c2-1 3 1 5 0s3-1 5 0v8c-2-1-3 0-5 1s-3-1-5 0z" fill="currentColor" stroke="none"/><path d="M3 7c2-1 3 1 5 0s3-1 5 0" stroke="#8d7aa8" stroke-width=".8" fill="none"/>`,
  tea: `<path d="M3 13C3 7 7 3 13 3c0 6-4 10-10 10z" fill="currentColor" stroke="none"/><path d="M3.500 12.500L11 5" stroke="#3d7a4a" stroke-width=".9"/>`,
  wine: `<path d="M5 2.500h6c.4 3.500-.8 5.800-3 6.200-2.200-.4-3.400-2.700-3-6.200z" fill="currentColor" stroke="none"/><path d="M8 8.700V13M5.500 13.500h5" stroke="currentColor" stroke-width="1.200"/>`,
  spice: `<path d="M8 1.500l1.500 4 4.200-.6-2.800 3.200 2.300 3.600-4-1.200L8 14.500l-1.200-4-4 1.200 2.300-3.600L2.300 4.900l4.200.6z" fill="currentColor" stroke="none"/>`,
  glass: `<path d="M8 1.500l5 4-2 8H5l-2-8z" fill="currentColor" stroke="none"/><path d="M8 1.500L6.500 5.500 5 13.500M8 1.500l1.500 4 1.500 8M3 5.500h10" stroke="#e8ffff" stroke-width=".7" fill="none" opacity=".8"/>`,
};
export function goodIcon(id: GoodId): string {
  return `<svg class="gico" viewBox="0 0 16 16" style="color:${GOOD[id].color}" stroke="currentColor" aria-hidden="true">${G[id]}</svg>`;
}
