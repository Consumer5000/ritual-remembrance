import { DominantHSL } from '../types/photo';

export function rgbToHsl(r: number, g: number, b: number): DominantHSL {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h /= 6;
  }
  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return '#' + [clamp(r), clamp(g), clamp(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export interface SampledColors {
  dominantHex: string;
  secondaryHex: string;
  dominantHsl: DominantHSL;
}

/**
 * Picks a perceptually "dominant" color: pixels are bucketed by hue (12 buckets),
 * weighted by saturation, so a vivid sunset beats a grey sky. Grayscale images
 * fall back to the plain average.
 */
export function sampleCanvasColors(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): SampledColors {
  const data = ctx.getImageData(0, 0, Math.max(1, w), Math.max(1, h)).data;
  const buckets = Array.from({ length: 12 }, () => ({ r: 0, g: 0, b: 0, w: 0 }));
  let ar = 0;
  let ag = 0;
  let ab = 0;
  let n = 0;
  const totalPx = data.length / 4;
  const stride = Math.max(1, Math.floor(totalPx / 1600));
  for (let px = 0; px < totalPx; px += stride) {
    const i = px * 4;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    ar += r;
    ag += g;
    ab += b;
    n++;
    const hsl = rgbToHsl(r, g, b);
    if (hsl.s < 12 || hsl.l < 8 || hsl.l > 94) continue;
    const bucket = buckets[Math.floor(hsl.h / 30) % 12];
    const weight = hsl.s / 100;
    bucket.r += r * weight;
    bucket.g += g * weight;
    bucket.b += b * weight;
    bucket.w += weight;
  }
  if (n === 0) {
    return { dominantHex: '#808080', secondaryHex: '#404040', dominantHsl: { h: 0, s: 0, l: 50 } };
  }
  const avg = { r: ar / n, g: ag / n, b: ab / n };
  const sorted = buckets
    .map((bk, idx) => ({ ...bk, idx }))
    .filter((bk) => bk.w > 0)
    .sort((a, b) => b.w - a.w);
  const avgHex = rgbToHex(avg.r, avg.g, avg.b);
  if (sorted.length === 0 || sorted[0].w < n * 0.04) {
    return { dominantHex: avgHex, secondaryHex: avgHex, dominantHsl: rgbToHsl(avg.r, avg.g, avg.b) };
  }
  const d = sorted[0];
  const dr = d.r / d.w;
  const dg = d.g / d.w;
  const db = d.b / d.w;
  const s = sorted[1];
  const secondaryHex = s ? rgbToHex(s.r / s.w, s.g / s.w, s.b / s.w) : avgHex;
  return { dominantHex: rgbToHex(dr, dg, db), secondaryHex, dominantHsl: rgbToHsl(dr, dg, db) };
}
