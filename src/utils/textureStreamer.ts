import * as THREE from 'three';
import { PhotoItem } from '../types/photo';

type LodLevel = 'low' | 'high';

interface CachedTextureEntry {
  texture: THREE.Texture;
  lastUsed: number;
  lod: LodLevel;
}

/**
 * GPU-friendly LOD Texture Streamer with strict LRU memory caps (480 low + 160 high).
 * Streams 256px thumbnails at mid-range and 1024px high-res textures when nearby,
 * with anisotropic filtering so angled gallery walls stay razor-sharp.
 * Never passes a raw video `fullUrl` to `THREE.TextureLoader`.
 */
export class TextureStreamer {
  private loader = new THREE.TextureLoader();
  private cache = new Map<string, CachedTextureEntry>();
  private loadingKeys = new Set<string>();
  private evictedTextures = new WeakSet<THREE.Texture>();
  private maxHighRes = 160;
  private maxLowRes = 480;
  private anisotropy = 4;

  public isEvicted(tex: THREE.Texture | null | undefined): boolean {
    return Boolean(tex && this.evictedTextures.has(tex));
  }

  public setMaxAnisotropy(maxAniso: number): void {
    this.anisotropy = Math.max(1, Math.min(8, maxAniso || 4));
  }

  public peek(photoId: string): THREE.Texture | null {
    return (
      this.cache.get(`${photoId}_high`)?.texture ??
      this.cache.get(`${photoId}_low`)?.texture ??
      null
    );
  }

  public getLoadedCount(): number {
    return this.cache.size;
  }

  public getOrLoadTexture(
    photo: PhotoItem,
    lod: LodLevel,
    onLoaded?: (tex: THREE.Texture) => void
  ): THREE.Texture | null {
    const key = `${photo.id}_${lod}`;
    const existing = this.cache.get(key);
    if (existing) {
      existing.lastUsed = performance.now();
      return existing.texture;
    }

    const fallbackLow = lod === 'high' ? this.cache.get(`${photo.id}_low`)?.texture ?? null : null;

    if (this.loadingKeys.has(key)) {
      return fallbackLow;
    }

    const imageFull = photo.mediaType === 'video' ? undefined : photo.fullUrl;
    const url =
      lod === 'high'
        ? photo.thumb1024Url || imageFull || photo.thumb256Url
        : photo.thumb256Url || photo.thumb1024Url || imageFull;

    if (!url) return fallbackLow;

    this.loadingKeys.add(key);
    this.loader.load(
      url,
      (tex) => {
        this.loadingKeys.delete(key);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = this.anisotropy;
        this.storeInCache(key, tex, lod);
        if (onLoaded) onLoaded(tex);
      },
      undefined,
      () => {
        this.loadingKeys.delete(key);
      }
    );

    return fallbackLow;
  }

  private storeInCache(key: string, texture: THREE.Texture, lod: LodLevel): void {
    this.cache.set(key, {
      texture,
      lastUsed: performance.now(),
      lod,
    });
    this.evictIfNeeded(lod);
  }

  private evictIfNeeded(lod: LodLevel): void {
    const limit = lod === 'high' ? this.maxHighRes : this.maxLowRes;
    const entries: [string, CachedTextureEntry][] = [];
    for (const [k, v] of this.cache.entries()) {
      if (v.lod === lod) entries.push([k, v]);
    }
    if (entries.length <= limit) return;

    entries.sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    const toRemove = entries.slice(0, entries.length - limit);
    for (const [k, entry] of toRemove) {
      this.evictedTextures.add(entry.texture);
      entry.texture.dispose();
      this.cache.delete(k);
    }
  }

  public invalidatePhoto(photoId: string): void {
    for (const suffix of ['low', 'high']) {
      const k = `${photoId}_${suffix}`;
      this.loadingKeys.delete(k);
      const entry = this.cache.get(k);
      if (entry) {
        this.evictedTextures.add(entry.texture);
        entry.texture.dispose();
        this.cache.delete(k);
      }
    }
  }

  public disposeAll(): void {
    for (const entry of this.cache.values()) {
      this.evictedTextures.add(entry.texture);
      entry.texture.dispose();
    }
    this.cache.clear();
    this.loadingKeys.clear();
  }
}

export const sharedTextureStreamer = new TextureStreamer();
