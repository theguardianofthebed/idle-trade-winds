// Procedural captain portraits: flat, storybook-style busts drawn in SVG.
// Everything derives from the captain's seed, traits and faction colours.
import { FACTION } from '../sim/data';
import type { Captain, ShipKind } from '../sim/types';

function rng(seed: number) {
  let s = seed | 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SKIN = ['#f3d2b3', '#e8b98f', '#d49a6a', '#b97a4c', '#8f5a36', '#f6dcc6', '#c98d62'];
const HAIR = ['#2a1d16', '#4a2f1d', '#7a4a22', '#b5762f', '#d9b36a', '#8a8f9c', '#d8d8dc', '#6b2418', '#1c2230'];

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(k < 0 ? c * (1 + k) : c + (255 - c) * k)));
  const r = f((n >> 16) & 255), g = f((n >> 8) & 255), b = f(n & 255);
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}

export function portraitSvg(c: Captain, factionId: string, kind: ShipKind, size = 96): string {
  // the player may have picked another face for the captain of one of their own ships
  const seed = c.face ?? c.portraitSeed;
  const r = rng(seed);
  const f = FACTION[factionId];
  const tr = c.traits;
  const id = 'p' + seed.toString(36);
  const skin = SKIN[Math.floor(r() * SKIN.length)];
  const old = c.age > 50;
  let hair = HAIR[Math.floor(r() * HAIR.length)];
  if (old && r() < 0.7) hair = r() < 0.5 ? '#c9c9cf' : '#8a8f9c';
  const faceW = 19 + r() * 4;
  const faceH = 23 + r() * 4;
  const jaw = 0.55 + r() * 0.35; // squareness
  const coat = kind === 'pirate' ? shade(f.sail, 0.12) : kind === 'warden' ? '#2f4a78' : shade(f.color, -0.35);
  const trim = kind === 'warden' ? '#e8c66a' : f.accent;
  const bg1 = kind === 'pirate' ? '#231a26' : shade(f.color, -0.55);
  const bg2 = kind === 'pirate' ? shade(f.color, -0.5) : shade(f.color, -0.15);

  const hairStyle = Math.floor(r() * 5); // 0 short 1 long 2 bun 3 bald 4 wild
  const hatRoll = r();
  const hat = kind === 'warden' ? 'cap' : kind === 'pirate' ? (hatRoll < 0.4 ? 'bandana' : hatRoll < 0.72 ? 'tricorn' : hatRoll < 0.86 ? 'hood' : 'none') : hatRoll < 0.3 ? 'beret' : hatRoll < 0.55 ? 'brim' : hatRoll < 0.72 ? 'tricorn' : 'none';
  const beard = r() < (kind === 'pirate' ? 0.5 : 0.32) ? Math.floor(r() * 3) + 1 : 0; // 1 stubble/short 2 full 3 moustache
  const patch = kind === 'pirate' && r() < 0.3;
  const scar = r() < (kind === 'pirate' ? 0.45 : 0.12);
  const earring = r() < (kind === 'pirate' ? 0.6 : 0.2);
  const freckles = r() < 0.2;
  const eyeCol = ['#2b2118', '#3a4a5c', '#3f5a3a', '#5a3a22'][Math.floor(r() * 4)];

  const cx = 50;
  const cy = 50;
  // --- expression from temperament
  const browTilt = (tr.bold - 0.5) * 7; // bold: brows drawn down toward the nose
  const eyeOpen = 2.3 + (1 - tr.cunning) * 1.3; // cunning: narrowed eyes
  const smile = (tr.honor - 0.45) * 7 + (tr.greed - 0.5) * 2; // warm vs thin
  const smirk = tr.greed > 0.62 || tr.honor < 0.35 ? 2.2 : 0;

  let out = `<svg class="portrait" viewBox="0 0 100 100" width="${size}" height="${size}" role="img">`;
  out += `<defs><radialGradient id="${id}bg" cx="50%" cy="38%" r="75%"><stop offset="0" stop-color="${bg2}"/><stop offset="1" stop-color="${bg1}"/></radialGradient><clipPath id="${id}c"><circle cx="50" cy="50" r="48"/></clipPath></defs>`;
  out += `<g clip-path="url(#${id}c)">`;
  out += `<rect width="100" height="100" fill="url(#${id}bg)"/>`;
  // backdrop motif: sea line & a tiny moon / sun
  out += `<circle cx="${22 + r() * 56}" cy="${16 + r() * 8}" r="${kind === 'pirate' ? 5 : 7}" fill="${kind === 'pirate' ? '#e8f4ff' : '#fff2c4'}" opacity="${kind === 'pirate' ? 0.5 : 0.35}"/>`;
  out += `<path d="M0 70 Q25 64 50 70 T100 70 V100 H0Z" fill="#0b1524" opacity=".28"/>`;

  // long hair behind shoulders
  if (hairStyle === 1 && hat !== 'hood') out += `<path d="M${cx - faceW - 3} ${cy - 6} Q${cx - faceW - 8} ${cy + 26} ${cx - faceW + 2} ${cy + 40} H${cx + faceW - 2} Q${cx + faceW + 8} ${cy + 26} ${cx + faceW + 3} ${cy - 6}Z" fill="${hair}"/>`;

  // shoulders & coat
  out += `<path d="M10 104 Q12 78 34 74 L50 80 L66 74 Q88 78 90 104Z" fill="${coat}"/>`;
  out += `<path d="M34 74 L50 92 L66 74 L60 72 L50 82 L40 72Z" fill="${trim}" opacity=".9"/>`;
  if (kind === 'warden') out += `<circle cx="38" cy="88" r="2" fill="#e8c66a"/><circle cx="62" cy="88" r="2" fill="#e8c66a"/><path d="M22 80l10-3M78 80l-10-3" stroke="#e8c66a" stroke-width="2" stroke-linecap="round"/>`;
  if (kind === 'merchant') out += `<path d="M50 84v16" stroke="${shade(coat, -0.3)}" stroke-width="1.200"/><circle cx="50" cy="90" r="1.300" fill="${trim}"/>`;
  if (kind === 'pirate') out += `<path d="M30 78 L70 96" stroke="${shade(f.color, -0.1)}" stroke-width="4" opacity=".85"/>`;
  // neck
  out += `<path d="M${cx - 7} ${cy + 18} h14 v10 q-7 6 -14 0z" fill="${shade(skin, -0.14)}"/>`;

  // head
  const jw = faceW * jaw;
  const head = `M${cx - faceW} ${cy - 6} Q${cx - faceW} ${cy - faceH} ${cx} ${cy - faceH} Q${cx + faceW} ${cy - faceH} ${cx + faceW} ${cy - 6} Q${cx + faceW} ${cy + 10} ${cx + jw} ${cy + 18} Q${cx} ${cy + faceH + 3} ${cx - jw} ${cy + 18} Q${cx - faceW} ${cy + 10} ${cx - faceW} ${cy - 6}Z`;
  // ears
  out += `<ellipse cx="${cx - faceW}" cy="${cy}" rx="3" ry="4.500" fill="${shade(skin, -0.1)}"/><ellipse cx="${cx + faceW}" cy="${cy}" rx="3" ry="4.500" fill="${shade(skin, -0.1)}"/>`;
  if (earring) out += `<circle cx="${cx - faceW - 0.5}" cy="${cy + 5.5}" r="1.600" fill="none" stroke="#f0c75e" stroke-width="1.100"/>`;
  out += `<path d="${head}" fill="${skin}"/>`;
  // soft shade on one side
  out += `<path d="M${cx + 4} ${cy - faceH} Q${cx + faceW} ${cy - faceH} ${cx + faceW} ${cy - 6} Q${cx + faceW} ${cy + 10} ${cx + jw} ${cy + 18} Q${cx + 6} ${cy + faceH} ${cx + 2} ${cy + faceH + 1} Q${cx + 14} ${cy + 4} ${cx + 4} ${cy - faceH}Z" fill="${shade(skin, -0.2)}" opacity=".35"/>`;
  // cheeks
  out += `<ellipse cx="${cx - faceW * 0.55}" cy="${cy + 7}" rx="4" ry="2.600" fill="#e2725b" opacity=".2"/><ellipse cx="${cx + faceW * 0.55}" cy="${cy + 7}" rx="4" ry="2.600" fill="#e2725b" opacity=".2"/>`;
  if (freckles) for (let i = 0; i < 7; i++) out += `<circle cx="${cx - 9 + r() * 18}" cy="${cy + 3 + r() * 5}" r=".500" fill="${shade(skin, -0.4)}" opacity=".7"/>`;

  // hair on top
  const top = cy - faceH;
  if (hat === 'none' || hat === 'bandana') {
    if (hairStyle === 0 || hairStyle === 1) out += `<path d="M${cx - faceW - 1} ${cy - 4} Q${cx - faceW - 2} ${top - 5} ${cx} ${top - 4} Q${cx + faceW + 2} ${top - 5} ${cx + faceW + 1} ${cy - 4} Q${cx + faceW - 3} ${top + 8} ${cx + 3} ${top + 8} Q${cx - 6} ${top + 13} ${cx - faceW + 1} ${top + 12}Z" fill="${hair}"/>`;
    else if (hairStyle === 2) out += `<circle cx="${cx}" cy="${top - 5}" r="6.500" fill="${hair}"/><path d="M${cx - faceW} ${cy - 6} Q${cx - faceW} ${top - 3} ${cx} ${top - 3} Q${cx + faceW} ${top - 3} ${cx + faceW} ${cy - 6} Q${cx} ${top + 12} ${cx - faceW} ${cy - 6}Z" fill="${hair}"/>`;
    else if (hairStyle === 4) {
      let d = `M${cx - faceW - 2} ${cy - 2}`;
      for (let i = 0; i <= 8; i++) {
        const a = Math.PI + (i / 8) * Math.PI;
        const rr = faceW + 5 + (i % 2 ? 5 : 0) + r() * 3;
        d += ` L${(cx + Math.cos(a) * rr).toFixed(1)} ${(cy - 8 + Math.sin(a) * (faceH + (i % 2 ? 4 : -2))).toFixed(1)}`;
      }
      d += ` L${cx + faceW + 2} ${cy - 2} Q${cx} ${top + 14} ${cx - faceW - 2} ${cy - 2}Z`;
      out += `<path d="${d}" fill="${hair}"/>`;
    }
    // bald: nothing
  }

  // brows & eyes
  const ey = cy - 2;
  const ex = faceW * 0.45;
  out += `<path d="M${cx - ex - 5} ${ey - 6 - browTilt * 0.3} L${cx - ex + 5} ${ey - 6 + browTilt * 0.5}" stroke="${shade(hair, -0.2)}" stroke-width="${1.8 + tr.bold}" stroke-linecap="round"/>`;
  out += `<path d="M${cx + ex + 5} ${ey - 6 - browTilt * 0.3} L${cx + ex - 5} ${ey - 6 + browTilt * 0.5}" stroke="${shade(hair, -0.2)}" stroke-width="${1.8 + tr.bold}" stroke-linecap="round"/>`;
  const eye = (x: number) => `<ellipse cx="${x}" cy="${ey}" rx="3.300" ry="${eyeOpen.toFixed(2)}" fill="#fbf7ef"/><circle cx="${x + 0.4}" cy="${ey + 0.2}" r="${Math.min(2, eyeOpen - 0.3).toFixed(2)}" fill="${eyeCol}"/><circle cx="${x + 1}" cy="${ey - 0.5}" r=".600" fill="#fff"/><path d="M${x - 3.6} ${ey - eyeOpen * 0.55} Q${x} ${ey - eyeOpen - 1} ${x + 3.6} ${ey - eyeOpen * 0.55}" stroke="${shade(skin, -0.45)}" stroke-width=".900" fill="none"/>`;
  out += eye(cx + ex);
  if (patch) {
    out += `<path d="M${cx - faceW} ${ey - 9} L${cx + faceW} ${ey - 13}" stroke="#15151c" stroke-width="1.400"/><ellipse cx="${cx - ex}" cy="${ey}" rx="5.200" ry="4.600" fill="#15151c"/>`;
  } else out += eye(cx - ex);
  if (old) out += `<path d="M${cx - ex - 5} ${ey + 4} q3 1.500 6 0M${cx + ex - 1} ${ey + 4} q3 1.500 6 0" stroke="${shade(skin, -0.3)}" stroke-width=".700" fill="none"/>`;
  // nose
  out += `<path d="M${cx + 0.5} ${ey + 2} q${2 + r() * 2} ${6 + r() * 2} -1.500 ${8 + r() * 2}" stroke="${shade(skin, -0.32)}" stroke-width="1.200" fill="none" stroke-linecap="round"/>`;
  // mouth
  const my = cy + 13;
  out += `<path d="M${cx - 5.5} ${my - smirk * 0.2} Q${cx} ${my + smile} ${cx + 5.5} ${my - smirk}" stroke="#7a3b32" stroke-width="1.500" fill="none" stroke-linecap="round"/>`;
  if (scar) out += `<path d="M${cx + ex - 3} ${ey - 10} L${cx + ex + 3} ${ey + 9}" stroke="${shade(skin, 0.35)}" stroke-width="1.100" stroke-linecap="round" opacity=".9"/>`;

  // beard
  if (beard === 1) out += `<path d="M${cx - jw - 1} ${cy + 12} Q${cx} ${cy + faceH + 7} ${cx + jw + 1} ${cy + 12} Q${cx} ${cy + 20} ${cx - jw - 1} ${cy + 12}Z" fill="${hair}" opacity=".55"/>`;
  else if (beard === 2) out += `<path d="M${cx - faceW + 1} ${cy + 4} Q${cx - faceW} ${cy + 22} ${cx} ${cy + faceH + 12} Q${cx + faceW} ${cy + 22} ${cx + faceW - 1} ${cy + 4} Q${cx + 8} ${cy + 12} ${cx + 6} ${my - 3} Q${cx} ${my - 5} ${cx - 6} ${my - 3} Q${cx - 8} ${cy + 12} ${cx - faceW + 1} ${cy + 4}Z" fill="${hair}"/><path d="M${cx - 4.5} ${my} Q${cx} ${my + Math.max(0.5, smile)} ${cx + 4.5} ${my}" stroke="#5a2a24" stroke-width="1.200" fill="none"/>`;
  else if (beard === 3) out += `<path d="M${cx - 8} ${my - 3} Q${cx - 3} ${my - 6} ${cx} ${my - 3.5} Q${cx + 3} ${my - 6} ${cx + 8} ${my - 3} Q${cx + 3} ${my - 2} ${cx} ${my - 2.500} Q${cx - 3} ${my - 2} ${cx - 8} ${my - 3}Z" fill="${hair}"/>`;

  // headwear
  const hatCol = kind === 'pirate' ? '#1b1820' : shade(f.color, -0.25);
  if (hat === 'bandana') {
    out += `<path d="M${cx - faceW - 1} ${cy - 9} Q${cx} ${top - 10} ${cx + faceW + 1} ${cy - 9} Q${cx} ${top + 4} ${cx - faceW - 1} ${cy - 9}Z" fill="${f.color}"/><path d="M${cx + faceW} ${cy - 10} l7 3 -3 3 5 4" stroke="${f.color}" stroke-width="2.600" fill="none" stroke-linecap="round"/>`;
    for (let i = 0; i < 4; i++) out += `<circle cx="${cx - 10 + i * 7}" cy="${top + 3 + (i % 2)}" r="1" fill="${f.accent}" opacity=".7"/>`;
  } else if (hat === 'tricorn') {
    out += `<path d="M${cx - faceW - 12} ${top + 6} Q${cx - 10} ${top - 13} ${cx} ${top - 6} Q${cx + 10} ${top - 13} ${cx + faceW + 12} ${top + 6} Q${cx} ${top + 15} ${cx - faceW - 12} ${top + 6}Z" fill="${hatCol}"/><path d="M${cx - faceW - 10} ${top + 6} Q${cx} ${top + 12} ${cx + faceW + 10} ${top + 6}" stroke="${trim}" stroke-width="1.300" fill="none"/>`;
    if (kind === 'pirate') out += `<circle cx="${cx}" cy="${top + 1}" r="2.400" fill="${f.accent}"/>`;
    else out += `<path d="M${cx + 8} ${top - 2} q8 -12 14 -8" stroke="${f.accent}" stroke-width="2" fill="none" stroke-linecap="round"/>`;
  } else if (hat === 'hood') {
    out += `<path d="M${cx - faceW - 6} ${cy + 22} Q${cx - faceW - 10} ${top - 12} ${cx} ${top - 12} Q${cx + faceW + 10} ${top - 12} ${cx + faceW + 6} ${cy + 22} L${cx + faceW - 1} ${cy + 6} Q${cx + faceW} ${top + 4} ${cx} ${top + 4} Q${cx - faceW} ${top + 4} ${cx - faceW + 1} ${cy + 6}Z" fill="${shade(f.sail, 0.1)}"/><path d="M${cx - faceW + 1} ${cy + 6} Q${cx - faceW} ${top + 4} ${cx} ${top + 4} Q${cx + faceW} ${top + 4} ${cx + faceW - 1} ${cy + 6}" stroke="${f.color}" stroke-width="1" fill="none" opacity=".7"/>`;
  } else if (hat === 'beret') {
    out += `<path d="M${cx - faceW - 3} ${top + 9} Q${cx - faceW - 6} ${top - 9} ${cx + 2} ${top - 9} Q${cx + faceW + 12} ${top - 7} ${cx + faceW + 3} ${top + 8} Q${cx} ${top + 3} ${cx - faceW - 3} ${top + 9}Z" fill="${hatCol}"/><circle cx="${cx + 3}" cy="${top - 9.5}" r="1.600" fill="${trim}"/>`;
  } else if (hat === 'brim') {
    out += `<ellipse cx="${cx}" cy="${top + 6}" rx="${faceW + 13}" ry="5" fill="${hatCol}"/><path d="M${cx - faceW + 2} ${top + 6} Q${cx - faceW + 3} ${top - 10} ${cx} ${top - 10} Q${cx + faceW - 3} ${top - 10} ${cx + faceW - 2} ${top + 6}Z" fill="${shade(hatCol, 0.08)}"/><path d="M${cx - faceW + 2} ${top + 3} Q${cx} ${top + 7} ${cx + faceW - 2} ${top + 3}" stroke="${trim}" stroke-width="2" fill="none"/>`;
  } else if (hat === 'cap') {
    out += `<path d="M${cx - faceW - 1} ${top + 8} Q${cx - faceW} ${top - 9} ${cx} ${top - 9} Q${cx + faceW} ${top - 9} ${cx + faceW + 1} ${top + 8}Z" fill="#2f4a78"/><path d="M${cx - faceW - 4} ${top + 8} Q${cx} ${top + 14} ${cx + faceW + 4} ${top + 8} Q${cx} ${top + 5} ${cx - faceW - 4} ${top + 8}Z" fill="#1c2f52"/><path d="M${cx} ${top - 4}l1.400 2.800 3 .4-2.200 2.100.6 3-2.800-1.500-2.800 1.500.6-3-2.200-2.100 3-.4z" fill="#e8c66a"/>`;
  }
  out += `</g><circle cx="50" cy="50" r="48" fill="none" stroke="${f.color}" stroke-width="2" opacity=".9"/><circle cx="50" cy="50" r="45.500" fill="none" stroke="#fff" stroke-width=".600" opacity=".25"/></svg>`;
  return out;
}

/** heraldic roundel for a faction */
export function crestSvg(factionId: string, size = 56): string {
  const f = FACTION[factionId];
  const id = 'c' + factionId;
  const dark = shade(f.color, -0.6);
  let motif = '';
  switch (factionId) {
    case 'compact': motif = `<circle cx="50" cy="50" r="15" fill="none" stroke="${f.accent}" stroke-width="3"/><path d="M50 26v48M26 50h48M33 33l34 34M67 33L33 67" stroke="${f.accent}" stroke-width="1.500" opacity=".7"/><circle cx="50" cy="50" r="6" fill="${f.accent}"/>`; break;
    case 'freesails': motif = `<path d="M50 24v52M50 28c16 6 22 20 22 36H50M50 34c-10 6-15 16-16 30h16" fill="${f.accent}" fill-opacity=".85" stroke="${f.accent}" stroke-width="2" stroke-linejoin="round"/>`; break;
    case 'saffron': motif = `<path d="M50 24l7 17 18 2-14 12 5 18-16-10-16 10 5-18-14-12 18-2z" fill="${f.accent}" opacity=".9"/><circle cx="50" cy="50" r="5" fill="${dark}"/>`; break;
    case 'lowwater': motif = `<path d="M26 44c8-8 16 8 24 0s16-8 24 0M26 58c8-8 16 8 24 0s16-8 24 0" stroke="${f.accent}" stroke-width="3.500" fill="none" stroke-linecap="round"/><circle cx="50" cy="30" r="4" fill="${f.accent}"/>`; break;
    case 'gulls': motif = `<path d="M22 46c10-10 20-8 28 4 8-12 18-14 28-4-10-2-18 2-22 10l-6 12-6-12c-4-8-12-12-22-10z" fill="${f.accent}"/>`; break;
    case 'lanterns': motif = `<path d="M42 34h16l5 9v16l-5 9H42l-5-9V43zM44 28h12M50 28v6" stroke="${f.accent}" stroke-width="2.500" fill="${f.color}" fill-opacity=".35" stroke-linejoin="round"/><path d="M50 44c4 5 4 9 0 13-4-4-4-8 0-13z" fill="${f.accent}"/><path d="M28 74c8-5 14 5 22 0s14-5 22 0" stroke="${f.accent}" stroke-width="2" fill="none" opacity=".6"/>`; break;
    case 'keeper': motif = `<path d="M27 44h30a8 8 0 1 0-8-8M27 56h40a8 8 0 1 1-8 8M27 68h20" stroke="${f.accent}" stroke-width="3.500" fill="none" stroke-linecap="round"/><path d="M71 27l2.200 6.800 6.800 2.200-6.800 2.200L71 45l-2.200-6.800-6.800-2.200 6.800-2.200z" fill="${f.accent}"/>`; break;
    default: motif = `<path d="M50 24l20 7v16c0 13-9 22-20 28-11-6-20-15-20-28V31z" fill="none" stroke="${f.accent}" stroke-width="3"/><path d="M50 36v26M40 46h20" stroke="${f.accent}" stroke-width="3" stroke-linecap="round"/>`;
  }
  return `<svg class="crest" viewBox="0 0 100 100" width="${size}" height="${size}"><defs><radialGradient id="${id}" cx="50%" cy="35%" r="75%"><stop offset="0" stop-color="${shade(f.color, -0.2)}"/><stop offset="1" stop-color="${dark}"/></radialGradient></defs><circle cx="50" cy="50" r="47" fill="url(#${id})" stroke="${f.color}" stroke-width="2.500"/><circle cx="50" cy="50" r="41" fill="none" stroke="${f.accent}" stroke-width=".800" opacity=".5" stroke-dasharray="1 4"/>${motif}</svg>`;
}

/** small emblem for a harbour, by kind */
export function portEmblem(kind: string, color = '#e8c27a', size = 56): string {
  const S = `fill="none" stroke="${color}" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round"`;
  let m = '';
  switch (kind) {
    case 'capital': m = `<g ${S}><path d="M26 72h48M32 72V50l18-14 18 14v22M44 72V58h12v14"/><path d="M50 36V24l8 4-8 4"/><circle cx="50" cy="48" r="3"/></g>`; break;
    case 'major': m = `<g ${S}><path d="M26 72h48M32 72V48h14v24M54 72V40h14v32M36 56h6M58 48h6M58 58h6"/></g>`; break;
    case 'minor': m = `<g ${S}><path d="M26 72h48M34 72V54l10-8 10 8v18M58 72V60h10v12"/></g>`; break;
    case 'village': m = `<g ${S}><path d="M28 72h44M38 72V58l12-9 12 9v14M47 72v-8h6v8"/></g>`; break;
    case 'haven': m = `<g ${S}><path d="M30 32l40 40M70 32L30 72"/><circle cx="50" cy="52" r="8"/></g>`; break;
    default: m = `<g ${S}><path d="M38 40h24l5 12v10l-5 6H38l-5-6V52zM50 30v10M50 68v6M44 76h12"/></g>`;
  }
  return `<svg class="crest" viewBox="0 0 100 100" width="${size}" height="${size}"><circle cx="50" cy="50" r="47" fill="rgba(10,20,36,.7)" stroke="${color}" stroke-width="2"/><circle cx="50" cy="50" r="41" fill="none" stroke="${color}" stroke-width=".800" opacity=".45" stroke-dasharray="1 4"/>${m}</svg>`;
}
