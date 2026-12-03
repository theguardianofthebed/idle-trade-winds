// Tiny SVG charts.
export function spark(values: number[], w = 120, h = 28, color = 'var(--gold)', fill = true): string {
  if (!values || values.length < 2) return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"></svg>`;
  let min = Infinity, max = -Infinity;
  for (const v of values) { if (v < min) min = v; if (v > max) max = v; }
  if (max - min < 1e-6) { max += 1; min -= 1; }
  const pad = 2;
  const pts = values.map((v, i) => {
    const x = pad + (i / (values.length - 1)) * (w - pad * 2);
    const y = h - pad - ((v - min) / (max - min)) * (h - pad * 2);
    return [x, y];
  });
  const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('');
  const area = `${line}L${pts[pts.length - 1][0].toFixed(1)} ${h}L${pts[0][0].toFixed(1)} ${h}Z`;
  const last = pts[pts.length - 1];
  // zero line when the series crosses zero
  const zero = min < 0 && max > 0 ? `<line x1="0" x2="${w}" y1="${(h - pad - ((0 - min) / (max - min)) * (h - pad * 2)).toFixed(1)}" y2="${(h - pad - ((0 - min) / (max - min)) * (h - pad * 2)).toFixed(1)}" stroke="currentColor" opacity=".25" stroke-dasharray="2 3"/>` : '';
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" style="color:${color}">${zero}${fill ? `<path d="${area}" fill="currentColor" opacity=".14"/>` : ''}<path d="${line}" fill="none" stroke="currentColor" stroke-width="1.500" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="2" fill="currentColor"/></svg>`;
}

export function bars(values: number[], w = 120, h = 28, color = 'var(--rose)'): string {
  if (!values || !values.length) return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"></svg>`;
  const max = Math.max(1, ...values);
  const bw = w / values.length;
  let out = '';
  values.forEach((v, i) => {
    const bh = Math.max(v > 0 ? 2 : 0.6, (v / max) * (h - 2));
    out += `<rect x="${(i * bw + 0.6).toFixed(1)}" y="${(h - bh).toFixed(1)}" width="${Math.max(1, bw - 1.2).toFixed(1)}" height="${bh.toFixed(1)}" rx="1" fill="currentColor" opacity="${v > 0 ? 0.9 : 0.25}"/>`;
  });
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" style="color:${color}">${out}</svg>`;
}

/** horizontal meter 0..1 */
export function meter(v: number, tone = 'gold', label = ''): string {
  const pct = Math.round(Math.max(0, Math.min(1, v)) * 100);
  return `<div class="meter meter-${tone}" title="${label}"><i style="width:${pct}%"></i></div>`;
}

/** a bar that grows from the centre: negative left, positive right (-1..1) */
export function biMeter(v: number): string {
  const c = Math.max(-1, Math.min(1, v));
  const w = Math.abs(c) * 50;
  return `<div class="bimeter"><i class="${c < 0 ? 'neg' : 'pos'}" style="width:${w}%;${c < 0 ? `right:50%` : `left:50%`}"></i></div>`;
}
