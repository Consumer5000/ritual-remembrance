import { DominantHSL, MediaType } from '../types/photo';
import { sampleCanvasColors } from './colorSampling';

export interface GeneratedThumb {
  thumb256: string;
  thumb1024: string;
  dominantHex: string;
  secondaryHex: string;
  dominantHsl: DominantHSL;
  width: number;
  height: number;
  durationSec?: number;
  unplayable?: boolean;
}

function fitSize(w: number, h: number, max: number): [number, number] {
  if (w <= 0 || h <= 0) return [max, Math.round(max / 1.5)];
  const scale = Math.min(1, max / Math.max(w, h));
  return [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
}

function renderThumbs(source: CanvasImageSource, w: number, h: number): Omit<GeneratedThumb, 'width' | 'height'> {
  const [w1, h1] = fitSize(w, h, 1024);
  const big = document.createElement('canvas');
  big.width = w1;
  big.height = h1;
  const bctx = big.getContext('2d')!;
  bctx.drawImage(source, 0, 0, w1, h1);

  const [w2, h2] = fitSize(w, h, 256);
  const small = document.createElement('canvas');
  small.width = w2;
  small.height = h2;
  const sctx = small.getContext('2d', { willReadFrequently: true })!;
  sctx.drawImage(big, 0, 0, w2, h2);
  const colors = sampleCanvasColors(sctx, w2, h2);
  return {
    thumb256: small.toDataURL('image/jpeg', 0.82),
    thumb1024: big.toDataURL('image/jpeg', 0.86),
    ...colors,
  };
}

function placeholderPoster(label: string, mediaType: MediaType): GeneratedThumb {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 576;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 1024, 576);
  g.addColorStop(0, '#20242b');
  g.addColorStop(1, '#0d0f12');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1024, 576);
  ctx.strokeStyle = 'rgba(230,220,200,0.35)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(512, 250, 70, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(230,220,200,0.55)';
  ctx.beginPath();
  ctx.moveTo(490, 210);
  ctx.lineTo(490, 290);
  ctx.lineTo(560, 250);
  ctx.closePath();
  ctx.fill();
  ctx.font = '500 28px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(230,220,200,0.75)';
  ctx.fillText(label.slice(0, 48), 512, 400);
  ctx.font = '400 20px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(230,220,200,0.45)';
  ctx.fillText(
    mediaType === 'video' ? 'CODEC NOT SUPPORTED · OPEN EXTERNALLY' : 'PREVIEW UNAVAILABLE',
    512,
    440
  );
  const thumbs = renderThumbs(c, 1024, 576);
  return { ...thumbs, width: 1920, height: 1080, unplayable: true };
}

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = window.setTimeout(() => reject(new Error(`${label} timed out`)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      }
    );
  });
}

async function thumbFromVideo(url: string): Promise<GeneratedThumb> {
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.preload = 'auto';
  video.playsInline = true;
  try {
    await withTimeout(
      new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error('video decode error'));
        video.src = url;
      }),
      12000,
      'metadata'
    );
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    if (!video.videoWidth || !video.videoHeight) throw new Error('no video track');
    const seekTo = Math.min(8, Math.max(0.4, duration * 0.12));
    await withTimeout(
      new Promise<void>((resolve, reject) => {
        video.onseeked = () => resolve();
        video.onerror = () => reject(new Error('seek error'));
        video.currentTime = Math.min(seekTo, Math.max(0, duration - 0.05));
      }),
      10000,
      'seek'
    );
    const thumbs = renderThumbs(video, video.videoWidth, video.videoHeight);
    return {
      ...thumbs,
      width: video.videoWidth,
      height: video.videoHeight,
      durationSec: duration || undefined,
    };
  } finally {
    video.removeAttribute('src');
    video.load();
  }
}

async function thumbFromImage(url: string): Promise<GeneratedThumb> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  const bmp = await createImageBitmap(blob);
  try {
    const thumbs = renderThumbs(bmp, bmp.width, bmp.height);
    return { ...thumbs, width: bmp.width, height: bmp.height };
  } finally {
    bmp.close();
  }
}

/** Generates 256px + 1024px JPEG posters and dominant colors for a video, GIF or WebP. */
export async function generateThumbForMedia(
  url: string,
  mediaType: MediaType,
  label: string
): Promise<GeneratedThumb> {
  try {
    return mediaType === 'video' ? await thumbFromVideo(url) : await thumbFromImage(url);
  } catch {
    return placeholderPoster(label, mediaType);
  }
}

/** Grabs the currently displayed frame of a playing <video> as a new poster. */
export function captureVideoFrame(video: HTMLVideoElement): GeneratedThumb | null {
  if (!video.videoWidth || !video.videoHeight) return null;
  try {
    const thumbs = renderThumbs(video, video.videoWidth, video.videoHeight);
    return {
      ...thumbs,
      width: video.videoWidth,
      height: video.videoHeight,
      durationSec: Number.isFinite(video.duration) ? video.duration : undefined,
    };
  } catch {
    return null;
  }
}

/** Strips the data-URL prefix so the payload can be sent to the main process as base64. */
export function toPayload(thumb: GeneratedThumb): { thumb256Base64: string; thumb1024Base64: string } {
  const strip = (u: string) => u.slice(u.indexOf(',') + 1);
  return { thumb256Base64: strip(thumb.thumb256), thumb1024Base64: strip(thumb.thumb1024) };
}

/** Tiny promise queue with fixed concurrency. */
export function createTaskQueue(concurrency: number) {
  const queue: Array<() => Promise<void>> = [];
  let active = 0;
  const pump = () => {
    while (active < concurrency && queue.length > 0) {
      const job = queue.shift()!;
      active++;
      job()
        .catch(() => undefined)
        .finally(() => {
          active--;
          pump();
        });
    }
  };
  return {
    push(job: () => Promise<void>) {
      queue.push(job);
      pump();
    },
    clear() {
      queue.length = 0;
    },
    get size() {
      return queue.length + active;
    },
  };
}
