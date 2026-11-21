import * as THREE from 'three';
import { PhotoItem } from '../types/photo';

interface VideoEntry {
  kind: 'video';
  video: HTMLVideoElement;
  texture: THREE.VideoTexture;
  audio?: THREE.PositionalAudio;
  ready: boolean;
  failed: boolean;
}

interface AnimatedEntry {
  kind: 'animated';
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture | null;
  decoder: any;
  frameCount: number;
  frameIndex: number;
  nextFrameAt: number;
  decoding: boolean;
  disposed: boolean;
  ready: boolean;
  failed: boolean;
}

export type LiveEntry = VideoEntry | AnimatedEntry;

export interface AcquireOptions {
  spatialAudio: boolean;
  listener: THREE.AudioListener;
  volume: number;
  parentObject: THREE.Object3D;
}

/**
 * Owns live <video> elements (THREE.VideoTexture + optional PositionalAudio) and
 * WebCodecs ImageDecoder loops for animated GIF/WebP.
 * Call `release(id)` when a frame leaves view to free decoders and GPU slots.
 */
export class LiveMediaManager {
  private entries = new Map<string, LiveEntry>();

  public get(photoId: string): LiveEntry | undefined {
    return this.entries.get(photoId);
  }

  public has(photoId: string): boolean {
    return this.entries.has(photoId);
  }

  public acquire(photo: PhotoItem, opts: AcquireOptions): LiveEntry | null {
    const existing = this.entries.get(photo.id);
    if (existing) return existing;

    if (photo.mediaType === 'video') {
      if (!photo.fullUrl || photo.unplayable) return null;
      return this.createVideoEntry(photo, opts);
    }

    if (photo.isAnimatedGif && photo.fullUrl) {
      return this.createAnimatedEntry(photo);
    }

    return null;
  }

  private createVideoEntry(photo: PhotoItem, opts: AcquireOptions): VideoEntry {
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.loop = true;
    video.playsInline = true;
    video.preload = 'auto';
    const wantAudio = opts.spatialAudio && opts.volume > 0.001 && photo.hasAudio !== false;
    video.muted = !wantAudio;
    video.volume = wantAudio ? 1 : 0;
    video.src = photo.fullUrl!;

    const texture = new THREE.VideoTexture(video);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;

    let audio: THREE.PositionalAudio | undefined;
    if (wantAudio) {
      try {
        const ctx = opts.listener.context;
        if (ctx.state === 'suspended') ctx.resume().catch(() => undefined);
        audio = new THREE.PositionalAudio(opts.listener);
        audio.setMediaElementSource(video);
        audio.setRefDistance(2.4);
        audio.setRolloffFactor(1.6);
        audio.setMaxDistance(22);
        audio.setVolume(opts.volume);
        opts.parentObject.add(audio);
      } catch {
        video.muted = true;
        audio = undefined;
      }
    }

    const entry: VideoEntry = { kind: 'video', video, texture, audio, ready: false, failed: false };
    video.addEventListener('playing', () => {
      entry.ready = true;
    });
    video.addEventListener('error', () => {
      entry.failed = true;
    });

    video.play().catch(() => {
      video.muted = true;
      video.play().catch(() => {
        entry.failed = true;
      });
    });

    this.entries.set(photo.id, entry);
    return entry;
  }

  private createAnimatedEntry(photo: PhotoItem): AnimatedEntry | null {
    const ImageDecoderCtor = (window as any).ImageDecoder;
    if (!ImageDecoderCtor || !photo.fullUrl) return null;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d')!;
    const entry: AnimatedEntry = {
      kind: 'animated',
      canvas,
      ctx,
      texture: null,
      decoder: null,
      frameCount: 0,
      frameIndex: 0,
      nextFrameAt: 0,
      decoding: false,
      disposed: false,
      ready: false,
      failed: false,
    };
    this.entries.set(photo.id, entry);

    const mime = photo.extension === 'webp' ? 'image/webp' : 'image/gif';
    fetch(photo.fullUrl)
      .then((r) => r.arrayBuffer())
      .then((buf) => {
        if (entry.disposed) return;
        const decoder = new ImageDecoderCtor({ data: buf, type: mime });
        entry.decoder = decoder;
        return decoder.tracks.ready.then(() => {
          if (entry.disposed) return;
          const track = decoder.tracks.selectedTrack;
          entry.frameCount = track?.frameCount || 1;
          this.stepAnimated(entry, performance.now());
        });
      })
      .catch(() => {
        entry.failed = true;
      });

    return entry;
  }

  private stepAnimated(entry: AnimatedEntry, now: number): void {
    if (entry.disposed || entry.decoding || !entry.decoder || entry.frameCount < 1) return;
    entry.decoding = true;
    const idx = entry.frameIndex % Math.max(1, entry.frameCount);
    entry.decoder
      .decode({ frameIndex: idx })
      .then((result: any) => {
        const img = result.image;
        if (entry.disposed) {
          img.close?.();
          return;
        }
        if (!entry.texture) {
          const w = img.displayWidth || img.codedWidth || 256;
          const h = img.displayHeight || img.codedHeight || 256;
          const scale = Math.min(1, 512 / Math.max(w, h));
          entry.canvas.width = Math.max(1, Math.round(w * scale));
          entry.canvas.height = Math.max(1, Math.round(h * scale));
        }
        entry.ctx.clearRect(0, 0, entry.canvas.width, entry.canvas.height);
        entry.ctx.drawImage(img, 0, 0, entry.canvas.width, entry.canvas.height);
        const durUs = img.duration || 80_000;
        img.close?.();

        if (!entry.texture) {
          const tex = new THREE.CanvasTexture(entry.canvas);
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.minFilter = THREE.LinearFilter;
          tex.magFilter = THREE.LinearFilter;
          entry.texture = tex;
        } else {
          entry.texture.needsUpdate = true;
        }
        entry.ready = true;
        entry.frameIndex = (idx + 1) % Math.max(1, entry.frameCount);
        entry.nextFrameAt = now + Math.max(25, Math.min(2000, durUs / 1000));
        entry.decoding = false;
      })
      .catch(() => {
        entry.decoding = false;
        entry.failed = true;
      });
  }

  public tick(now: number): void {
    for (const entry of this.entries.values()) {
      if (entry.kind === 'animated') {
        if (entry.decoder && !entry.decoding && now >= entry.nextFrameAt && entry.frameCount > 1) {
          this.stepAnimated(entry, now);
        }
      }
    }
  }

  /** Normalized playback progress 0..1 for a live video. */
  public progress(photoId: string): number | null {
    const entry = this.entries.get(photoId);
    if (!entry || !entry.ready) return null;
    if (entry.kind === 'video') {
      const d = entry.video.duration;
      return d > 0 && Number.isFinite(d) ? (entry.video.currentTime % d) / d : 0;
    }
    return null;
  }

  public setVolume(volume: number): void {
    for (const entry of this.entries.values()) {
      if (entry.kind === 'video' && entry.audio) {
        entry.audio.setVolume(volume);
      }
    }
  }

  public release(photoId: string): void {
    const entry = this.entries.get(photoId);
    if (!entry) return;
    this.entries.delete(photoId);
    if (entry.kind === 'video') {
      try {
        if (entry.audio) {
          entry.audio.disconnect();
          entry.audio.parent?.remove(entry.audio);
        }
      } catch {
        // ignore
      }
      entry.video.pause();
      entry.video.removeAttribute('src');
      entry.video.load();
      entry.texture.dispose();
    } else if (entry.kind === 'animated') {
      entry.disposed = true;
      try {
        entry.decoder?.close?.();
      } catch {
        // ignore
      }
      entry.texture?.dispose();
    }
  }

  public releaseAll(): void {
    for (const id of Array.from(this.entries.keys())) {
      this.release(id);
    }
  }
}
