import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { nativeImage } from 'electron';
import {
  readImageMetadata,
  writeImageMetadataLossless,
  XmpWritePayload,
} from './metadata';

export interface StoredPhotoRecord {
  id: string;
  fileName: string;
  filePath: string;
  folderName: string;
  folderPath: string;
  extension: 'jpg' | 'jpeg' | 'png' | 'webp' | 'gif';
  fileSizeBytes: number;
  mtimeMs: number;
  width: number;
  height: number;
  aspectRatio: number;
  dateTaken: string;
  year: number | null;
  month: number | null;
  day: number | null;
  isOnThisDay: boolean;
  title: string;
  description: string;
  favorite: boolean;
  rating: number;
  colorLabel: 'none' | 'red' | 'amber' | 'emerald' | 'azure' | 'violet';
  tags: string[];
  dominantHex: string;
  dominantHsl: { h: number; s: number; l: number };
  secondaryHex: string;
  exif: {
    cameraMake?: string;
    cameraModel?: string;
    lensModel?: string;
    iso?: number;
    aperture?: string;
    shutterSpeed?: string;
    focalLength?: string;
    gpsLat?: number;
    gpsLng?: number;
  };
  thumb256Url: string;
  thumb1024Url: string;
  fullUrl: string;
  isAnimatedGif: boolean;
  hasOriginalBackup: boolean;
}

export interface UndoEntry {
  id: string;
  timestamp: string;
  photoId: string;
  summary: string;
  previousFilePath: string;
  currentFilePath: string;
  previousState: {
    fileName: string;
    title: string;
    description: string;
    favorite: boolean;
    rating: number;
    colorLabel: 'none' | 'red' | 'amber' | 'emerald' | 'azure' | 'violet';
    tags: string[];
    dateTaken: string;
  };
  backupFilePath?: string;
}

const SUPPORTED_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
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
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      case bn:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }

  return {
    h: Math.round(h * 360),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('')
  );
}

function parseDateParts(iso: string): {
  year: number | null;
  month: number | null;
  day: number | null;
  isOnThisDay: boolean;
} {
  if (!iso) {
    return { year: null, month: null, day: null, isOnThisDay: false };
  }
  const d = new Date(iso);
  if (isNaN(d.getTime())) {
    return { year: null, month: null, day: null, isOnThisDay: false };
  }
  const now = new Date();
  const year = d.getFullYear();
  const month = d.getMonth() + 1;
  const day = d.getDate();
  const isOnThisDay =
    month === now.getMonth() + 1 &&
    Math.abs(day - now.getDate()) <= 1 &&
    year !== now.getFullYear();
  return { year, month, day, isOnThisDay };
}

export class LibraryStore {
  private userDataDir: string;
  private thumbDir: string;
  private dbFilePath: string;
  private folders: string[] = [];
  private records: Map<string, StoredPhotoRecord> = new Map();
  private undoStack: UndoEntry[] = [];
  private watchers: Map<string, fs.FSWatcher> = new Map();

  constructor(userDataDir: string) {
    this.userDataDir = userDataDir;
    this.thumbDir = path.join(userDataDir, 'thumbnails');
    this.dbFilePath = path.join(userDataDir, 'library-index.json');
    fs.mkdirSync(this.thumbDir, { recursive: true });
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    if (!fs.existsSync(this.dbFilePath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.dbFilePath, 'utf8'));
      if (Array.isArray(raw.folders)) {
        this.folders = raw.folders.filter((f: string) => fs.existsSync(f));
      }
      if (Array.isArray(raw.records)) {
        for (const r of raw.records) {
          if (r && r.filePath && fs.existsSync(r.filePath)) {
            this.records.set(r.id, r);
          }
        }
      }
      if (Array.isArray(raw.undoStack)) {
        this.undoStack = raw.undoStack.slice(0, 50);
      }
    } catch {
      // Start fresh if index file is corrupted
    }
  }

  public saveToDisk(): void {
    try {
      const payload = {
        folders: this.folders,
        records: Array.from(this.records.values()),
        undoStack: this.undoStack.slice(0, 50),
      };
      fs.writeFileSync(this.dbFilePath, JSON.stringify(payload, null, 2), 'utf8');
    } catch {
      // Ignore write error
    }
  }

  public getFolders(): string[] {
    return [...this.folders];
  }

  public getPhotos(): StoredPhotoRecord[] {
    return Array.from(this.records.values());
  }

  public getUndoStack(): UndoEntry[] {
    return [...this.undoStack];
  }

  public async addFolder(
    folderPath: string,
    onProgress?: (scanned: number, total: number) => void
  ): Promise<StoredPhotoRecord[]> {
    const normalized = path.resolve(folderPath);
    if (!fs.existsSync(normalized)) {
      throw new Error(`Folder does not exist: ${normalized}`);
    }
    if (!this.folders.includes(normalized)) {
      this.folders.push(normalized);
    }
    await this.scanFolder(normalized, onProgress);
    this.watchFolder(normalized);
    this.saveToDisk();
    return this.getPhotos();
  }

  public removeFolder(folderPath: string): StoredPhotoRecord[] {
    const normalized = path.resolve(folderPath);
    this.folders = this.folders.filter((f) => f !== normalized);
    const watcher = this.watchers.get(normalized);
    if (watcher) {
      watcher.close();
      this.watchers.delete(normalized);
    }
    for (const [id, rec] of this.records.entries()) {
      if (rec.filePath.startsWith(normalized)) {
        this.records.delete(id);
      }
    }
    this.saveToDisk();
    return this.getPhotos();
  }

  private watchFolder(folderPath: string): void {
    if (this.watchers.has(folderPath)) return;
    try {
      const watcher = fs.watch(
        folderPath,
        { recursive: true },
        async (_eventType, filename) => {
          if (!filename) return;
          const ext = path.extname(filename).toLowerCase();
          if (!SUPPORTED_EXTS.has(ext)) return;
          if (filename.includes('_original') || filename.includes('.ritual-tmp')) return;
          const fullPath = path.join(folderPath, filename);
          if (fs.existsSync(fullPath)) {
            await this.indexSingleFile(fullPath).catch(() => {});
            this.saveToDisk();
          }
        }
      );
      this.watchers.set(folderPath, watcher);
    } catch {
      // Recursive fs.watch may not be supported on some network mounts
    }
  }

  private collectImageFiles(dir: string, acc: string[] = []): string[] {
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return acc;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        this.collectImageFiles(fullPath, acc);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (
          SUPPORTED_EXTS.has(ext) &&
          !entry.name.endsWith(`_original${ext}`) &&
          !entry.name.includes('.ritual-tmp')
        ) {
          acc.push(fullPath);
        }
      }
    }
    return acc;
  }

  public async scanFolder(
    folderPath: string,
    onProgress?: (scanned: number, total: number) => void
  ): Promise<void> {
    const files = this.collectImageFiles(folderPath);
    const total = files.length;
    for (let i = 0; i < total; i++) {
      await this.indexSingleFile(files[i]);
      if (onProgress && (i % 5 === 0 || i === total - 1)) {
        onProgress(i + 1, total);
      }
    }
  }

  private generateThumbnailsAndColors(
    filePath: string,
    hashId: string
  ): {
    thumb256Path: string;
    thumb1024Path: string;
    dominantHex: string;
    secondaryHex: string;
    dominantHsl: { h: number; s: number; l: number };
  } {
    const thumb256Path = path.join(this.thumbDir, `${hashId}_256.jpg`);
    const thumb1024Path = path.join(this.thumbDir, `${hashId}_1024.jpg`);

    let dominantHex = '#c89d66';
    let secondaryHex = '#384b6b';
    let dominantHsl = { h: 34, s: 48, l: 59 };

    try {
      const img = nativeImage.createFromPath(filePath);
      if (!img.isEmpty()) {
        const size = img.getSize();
        // Sample 16x16 resized bitmap for dominant color
        const tiny = img.resize({ width: 16, height: 16, quality: 'good' });
        const bmp = tiny.toBitmap();
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let count = 0;
        let r2 = 0;
        let g2 = 0;
        let b2 = 0;
        let count2 = 0;

        for (let i = 0; i + 3 < bmp.length; i += 4) {
          // BGRA in Electron nativeImage bitmap
          const b = bmp[i];
          const g = bmp[i + 1];
          const r = bmp[i + 2];
          const a = bmp[i + 3];
          if (a < 32) continue;
          if ((i / 4) % 2 === 0) {
            rSum += r;
            gSum += g;
            bSum += b;
            count++;
          } else {
            r2 += r;
            g2 += g;
            b2 += b;
            count2++;
          }
        }

        if (count > 0) {
          const avgR = rSum / count;
          const avgG = gSum / count;
          const avgB = bSum / count;
          dominantHex = rgbToHex(avgR, avgG, avgB);
          dominantHsl = rgbToHsl(avgR, avgG, avgB);
        }
        if (count2 > 0) {
          secondaryHex = rgbToHex(r2 / count2, g2 / count2, b2 / count2);
        }

        if (!fs.existsSync(thumb256Path)) {
          const w256 = Math.min(256, size.width || 256);
          const resized256 = img.resize({ width: w256, quality: 'good' });
          fs.writeFileSync(thumb256Path, resized256.toJPEG(82));
        }

        if (!fs.existsSync(thumb1024Path)) {
          const w1024 = Math.min(1024, size.width || 1024);
          const resized1024 = img.resize({ width: w1024, quality: 'better' });
          fs.writeFileSync(thumb1024Path, resized1024.toJPEG(88));
        }
      }
    } catch {
      // Fallback to original file URL if thumbnail generation fails
    }

    return {
      thumb256Path,
      thumb1024Path,
      dominantHex,
      secondaryHex,
      dominantHsl,
    };
  }

  public async indexSingleFile(filePath: string): Promise<StoredPhotoRecord> {
    const stats = await fs.promises.stat(filePath);
    const id = crypto.createHash('sha1').update(filePath).digest('hex').slice(0, 16);

    const existing = this.records.get(id);
    if (existing && existing.mtimeMs === stats.mtimeMs) {
      return existing;
    }

    const meta = await readImageMetadata(filePath);
    const {
      thumb256Path,
      thumb1024Path,
      dominantHex,
      secondaryHex,
      dominantHsl,
    } = this.generateThumbnailsAndColors(filePath, id);

    const ext = path.extname(filePath).replace('.', '').toLowerCase() as StoredPhotoRecord['extension'];
    const dir = path.dirname(filePath);
    const base = path.basename(filePath, path.extname(filePath));
    const backupPath = path.join(dir, `${base}_original.${ext}`);

    const { year, month, day, isOnThisDay } = parseDateParts(meta.dateTaken);

    const toRitualUrl = (p: string) =>
      `ritual://local?path=${encodeURIComponent(p)}&v=${Math.round(stats.mtimeMs)}`;

    const record: StoredPhotoRecord = {
      id,
      fileName: path.basename(filePath),
      filePath,
      folderName: path.basename(dir),
      folderPath: dir,
      extension: ext,
      fileSizeBytes: stats.size,
      mtimeMs: stats.mtimeMs,
      width: meta.width,
      height: meta.height,
      aspectRatio: Number((meta.width / Math.max(1, meta.height)).toFixed(4)),
      dateTaken: meta.dateTaken,
      year,
      month,
      day,
      isOnThisDay,
      title: meta.title,
      description: meta.description,
      favorite: meta.favorite,
      rating: meta.rating,
      colorLabel: meta.colorLabel,
      tags: meta.tags,
      dominantHex,
      secondaryHex,
      dominantHsl,
      exif: meta.exif,
      thumb256Url: fs.existsSync(thumb256Path) ? toRitualUrl(thumb256Path) : toRitualUrl(filePath),
      thumb1024Url: fs.existsSync(thumb1024Path)
        ? toRitualUrl(thumb1024Path)
        : toRitualUrl(filePath),
      fullUrl: toRitualUrl(filePath),
      isAnimatedGif: meta.isAnimatedGif,
      hasOriginalBackup: fs.existsSync(backupPath),
    };

    this.records.set(id, record);
    return record;
  }

  /**
   * Renames file on disk and/or writes XMP metadata into the actual image file,
   * recording an UndoEntry so the user can revert up to 50 edits.
   */
  public async updatePhotoOnDisk(
    photoId: string,
    patch: {
      newFileName?: string;
      title?: string;
      description?: string;
      favorite?: boolean;
      rating?: number;
      colorLabel?: 'none' | 'red' | 'amber' | 'emerald' | 'azure' | 'violet';
      tags?: string[];
      dateTaken?: string;
    },
    options: { keepOriginalBackup?: boolean; writeXmpSidecar?: boolean } = {}
  ): Promise<{ updated: StoredPhotoRecord; undoStack: UndoEntry[] }> {
    const existing = this.records.get(photoId);
    if (!existing) {
      throw new Error('Photo not found in index.');
    }

    const previousState = {
      fileName: existing.fileName,
      title: existing.title,
      description: existing.description,
      favorite: existing.favorite,
      rating: existing.rating,
      colorLabel: existing.colorLabel,
      tags: [...existing.tags],
      dateTaken: existing.dateTaken,
    };

    let currentFilePath = existing.filePath;
    let currentFileName = existing.fileName;

    // 1. Handle file rename on disk if requested
    if (patch.newFileName && patch.newFileName.trim() !== existing.fileName) {
      let cleanName = patch.newFileName.trim().replace(/[<>:"/\\|?*\x00-\x1F]/g, '_');
      const origExt = path.extname(existing.fileName);
      if (!cleanName.toLowerCase().endsWith(origExt.toLowerCase())) {
        cleanName += origExt;
      }
      const targetPath = path.join(path.dirname(existing.filePath), cleanName);
      if (targetPath !== existing.filePath) {
        if (fs.existsSync(targetPath)) {
          throw new Error(`A file named "${cleanName}" already exists in that folder.`);
        }
        await fs.promises.rename(existing.filePath, targetPath);
        currentFilePath = targetPath;
        currentFileName = cleanName;
      }
    }

    // 2. Write XMP metadata losslessly into the file on disk
    const nextPayload: XmpWritePayload = {
      title: patch.title !== undefined ? patch.title : existing.title,
      description:
        patch.description !== undefined ? patch.description : existing.description,
      favorite: patch.favorite !== undefined ? patch.favorite : existing.favorite,
      rating: patch.rating !== undefined ? patch.rating : existing.rating,
      colorLabel:
        patch.colorLabel !== undefined ? patch.colorLabel : existing.colorLabel,
      tags: patch.tags !== undefined ? patch.tags : existing.tags,
      dateTaken: patch.dateTaken !== undefined ? patch.dateTaken : existing.dateTaken,
    };

    const { backupFilePath } = await writeImageMetadataLossless(
      currentFilePath,
      nextPayload,
      {
        keepOriginalBackup: options.keepOriginalBackup ?? true,
        writeSidecar: options.writeXmpSidecar ?? false,
      }
    );

    // 3. Re-index the updated file
    this.records.delete(photoId);
    const updated = await this.indexSingleFile(currentFilePath);

    // 4. Push onto 50-action Undo stack
    const undoEntry: UndoEntry = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      photoId: updated.id,
      summary:
        currentFileName !== existing.fileName
          ? `Renamed "${existing.fileName}" → "${currentFileName}"`
          : `Updated metadata on "${currentFileName}"`,
      previousFilePath: existing.filePath,
      currentFilePath,
      previousState,
      backupFilePath,
    };
    this.undoStack.unshift(undoEntry);
    if (this.undoStack.length > 50) {
      this.undoStack.length = 50;
    }

    this.saveToDisk();
    return { updated, undoStack: this.getUndoStack() };
  }

  /**
   * Reverts the most recent change on the Undo stack
   */
  public async undoLastAction(): Promise<{
    restored?: StoredPhotoRecord;
    removedPhotoId?: string;
    undoStack: UndoEntry[];
  }> {
    const entry = this.undoStack.shift();
    if (!entry) {
      return { undoStack: [] };
    }

    let targetPath = entry.currentFilePath;
    if (
      entry.previousFilePath !== entry.currentFilePath &&
      fs.existsSync(entry.currentFilePath)
    ) {
      await fs.promises.rename(entry.currentFilePath, entry.previousFilePath);
      targetPath = entry.previousFilePath;
    }

    await writeImageMetadataLossless(
      targetPath,
      {
        title: entry.previousState.title,
        description: entry.previousState.description,
        favorite: entry.previousState.favorite,
        rating: entry.previousState.rating,
        colorLabel: entry.previousState.colorLabel,
        tags: entry.previousState.tags,
        dateTaken: entry.previousState.dateTaken,
      },
      { keepOriginalBackup: false }
    );

    this.records.delete(entry.photoId);
    const restored = await this.indexSingleFile(targetPath);
    this.saveToDisk();

    return {
      restored,
      removedPhotoId: entry.photoId !== restored.id ? entry.photoId : undefined,
      undoStack: this.getUndoStack(),
    };
  }
}
