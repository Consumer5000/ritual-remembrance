import { PhotoItem } from '../types/photo';

const dataUrlCache = new Map<string, string>();

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Generates a fine-art photographic canvas composition for demo photos
 * or fallback previews. When `target` is passed, draws into that existing canvas
 * (so a Three.js CanvasTexture can be updated in place without reallocating).
 */
export function renderDemoPhotoCanvas(
  photo: PhotoItem,
  maxDimension = 256,
  animPhase = 0,
  target?: HTMLCanvasElement
): HTMLCanvasElement {
  const aspect = photo.aspectRatio || 1.5;
  const width =
    aspect >= 1 ? maxDimension : Math.max(64, Math.round(maxDimension * aspect));
  const height =
    aspect >= 1 ? Math.max(64, Math.round(maxDimension / aspect)) : maxDimension;

  const canvas = target ?? document.createElement('canvas');
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const seed = hashString(photo.id + photo.title);
  const rand = seededRandom(seed);
  const { h, s, l } = photo.dominantHsl;
  const isMoving = photo.mediaType === 'video' || Boolean(photo.isAnimatedGif);

  // Sky / Background gradient
  const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
  skyGrad.addColorStop(0, `hsl(${(h + 340) % 360}, ${Math.min(85, s + 8)}%, ${Math.max(10, l - 22)}%)`);
  skyGrad.addColorStop(0.55, photo.dominantHex);
  skyGrad.addColorStop(1, photo.secondaryHex || `hsl(${(h + 45) % 360}, ${s}%, ${Math.min(82, l + 16)}%)`);
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  // Atmospheric glow / celestial sun or moon
  const sunX = width * (0.28 + rand() * 0.44) + Math.sin(animPhase * 0.8) * (width * 0.055);
  const sunY = height * (0.24 + rand() * 0.28) + Math.cos(animPhase * 0.5) * (height * 0.025);
  const sunRadius = Math.min(width, height) * (0.14 + rand() * 0.16);

  const glow = ctx.createRadialGradient(sunX, sunY, sunRadius * 0.1, sunX, sunY, sunRadius * 2.4);
  glow.addColorStop(0, `hsla(${(h + 40) % 360}, 95%, 88%, 0.92)`);
  glow.addColorStop(0.35, `hsla(${h}, 85%, 68%, 0.45)`);
  glow.addColorStop(1, 'hsla(0, 0%, 0%, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // Crisp solar/lunar disc
  ctx.beginPath();
  ctx.arc(sunX, sunY, sunRadius * 0.52, 0, Math.PI * 2);
  ctx.fillStyle = `hsla(${(h + 45) % 360}, 92%, 92%, 0.86)`;
  ctx.fill();

  const folderLower = photo.folderName.toLowerCase();

  if (folderLower.includes('observatory') || folderLower.includes('deep')) {
    // Deep Space Nebula & Starfield
    for (let i = 0; i < (maxDimension >= 512 ? 160 : 60); i++) {
      const sx = rand() * width;
      const sy = rand() * height;
      const sr = (rand() * 1.8 + 0.4) * (maxDimension / 256);
      const twinkle = isMoving ? 0.5 + 0.5 * Math.sin(animPhase * 2.4 + i * 1.7) : 1;
      ctx.fillStyle = `hsla(${(h + i * 23) % 360}, 80%, 92%, ${(0.35 + rand() * 0.65) * twinkle})`;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
    // Nebula ribbon
    ctx.save();
    ctx.translate(width * 0.5, height * 0.5);
    ctx.rotate((rand() - 0.5) * 1.2 + (isMoving ? animPhase * 0.12 : 0));
    const nebGrad = ctx.createRadialGradient(0, 0, 4, 0, 0, width * 0.48);
    nebGrad.addColorStop(0, `hsla(${(h + 60) % 360}, 90%, 75%, 0.55)`);
    nebGrad.addColorStop(0.5, `hsla(${(h + 180) % 360}, 80%, 45%, 0.25)`);
    nebGrad.addColorStop(1, 'transparent');
    ctx.fillStyle = nebGrad;
    ctx.scale(1.6, 0.55);
    ctx.beginPath();
    ctx.arc(0, 0, width * 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else {
    // Layered mountain ridges / horizon silhouettes
    for (let layer = 0; layer < 3; layer++) {
      const baseY = height * (0.56 + layer * 0.13);
      ctx.beginPath();
      ctx.moveTo(0, height);
      ctx.lineTo(0, baseY);
      const steps = 10;
      for (let sIdx = 1; sIdx <= steps; sIdx++) {
        const px = (width / steps) * sIdx;
        const py =
          baseY -
          Math.sin(sIdx * 0.9 + layer * 2.1 + seed) * (height * (0.11 - layer * 0.025)) -
          (rand() - 0.5) * (height * 0.06);
        ctx.lineTo(px, py);
      }
      ctx.lineTo(width, height);
      ctx.closePath();
      const layerLight = Math.max(6, l - 18 - layer * 10);
      ctx.fillStyle = `hsl(${(h + layer * 12) % 360}, ${Math.max(18, s - 15)}%, ${layerLight}%)`;
      ctx.fill();
    }

    // Motif architectural silhouette
    if (folderLower.includes('kyoto')) {
      const gx = width * 0.5;
      const gy = height * 0.68;
      const gw = width * 0.28;
      const gh = height * 0.26;
      ctx.fillStyle = `hsl(${(h + 350) % 360}, 78%, 14%)`;
      ctx.fillRect(gx - gw * 0.36, gy - gh, gw * 0.07, gh);
      ctx.fillRect(gx + gw * 0.29, gy - gh, gw * 0.07, gh);
      ctx.fillRect(gx - gw * 0.52, gy - gh * 1.02, gw * 1.04, gh * 0.11);
      ctx.fillRect(gx - gw * 0.42, gy - gh * 0.76, gw * 0.84, gh * 0.07);
    } else if (folderLower.includes('mojave') || folderLower.includes('studio')) {
      const mw = width * 0.24;
      const mh = height * 0.38;
      const mx = width * 0.5 - mw * 0.5;
      const my = height * 0.78 - mh;
      ctx.fillStyle = `hsl(${h}, ${Math.max(15, s - 20)}%, ${Math.max(12, l - 24)}%)`;
      ctx.fillRect(mx, my, mw, mh);
      ctx.fillStyle = `hsla(${(h + 35) % 360}, 85%, 78%, 0.7)`;
      ctx.beginPath();
      ctx.arc(width * 0.5, my + mh * 0.55, mw * 0.26, Math.PI, 0);
      ctx.lineTo(width * 0.5 + mw * 0.26, my + mh);
      ctx.lineTo(width * 0.5 - mw * 0.26, my + mh);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Drifting motes / birds for animated reels
  if (isMoving) {
    ctx.fillStyle = `hsla(${(h + 45) % 360}, 90%, 92%, 0.72)`;
    for (let m = 0; m < 14; m++) {
      const mx = ((m * 0.173 + animPhase * (0.04 + (m % 3) * 0.015)) % 1 + 1) % 1;
      const my = 0.14 + ((m * 0.29) % 0.55) + Math.sin(animPhase * 1.6 + m) * 0.025;
      const mr = Math.max(1.2, (maxDimension / 256) * (1.2 + (m % 3) * 0.7));
      ctx.beginPath();
      ctx.arc(mx * width, my * height, mr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Water reflection lines in lower 22% (ripple gently when animated)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.11)';
  for (let r = 0; r < 8; r++) {
    const ry = height * (0.79 + r * 0.024);
    const rw = width * (0.35 - r * 0.03);
    const drift = isMoving ? Math.sin(animPhase * 2.2 + r * 0.9) * width * 0.025 : 0;
    ctx.fillRect(sunX - rw * 0.5 + drift, ry, rw, Math.max(1, height * 0.004));
  }

  // Subtle archival border & gallery plate on 1024px version
  const vig = ctx.createRadialGradient(
    width * 0.5,
    height * 0.5,
    Math.min(width, height) * 0.3,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.72
  );
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.38)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  if (maxDimension >= 1024) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.font = `500 ${Math.round(height * 0.022)}px "JetBrains Mono", monospace`;
    const dateLabel = photo.dateTaken ? photo.dateTaken.slice(0, 10) : 'ARCHIVAL · UNDATED';
    const prefix = photo.mediaType === 'video' ? '▶ REEL · ' : '';
    ctx.fillText(`${prefix}${photo.title.toUpperCase()}  ·  ${dateLabel}`, width * 0.04, height * 0.95);
  }

  return canvas;
}

export function getDemoPhotoDataUrl(photo: PhotoItem, maxDimension = 1024): string {
  const key = `${photo.id}_${maxDimension}`;
  const cached = dataUrlCache.get(key);
  if (cached) return cached;
  const canvas = renderDemoPhotoCanvas(photo, maxDimension);
  const url = canvas.toDataURL('image/jpeg', 0.88);
  dataUrlCache.set(key, url);
  return url;
}
