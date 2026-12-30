import exifr from 'exifr';
import {
  IMAGE_EXTENSIONS,
  MediaType,
  PhotoItem,
  SupportedExtension,
  VIDEO_EXTENSIONS,
} from '../types/photo';
import { sampleCanvasColors } from './colorSampling';

const VIDEO_SET = new Set<string>(VIDEO_EXTENSIONS);
const SUPPORTED = new Set<string>([...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS]);

/**
 * Recursively extracts File objects from a drag-and-drop DataTransfer
 * (using webkitGetAsEntry so dropped folders and nested subfolders are traversed).
 */
export async function extractFilesFromDataTransfer(
  dataTransfer: DataTransfer
): Promise<{ files: File[]; nativeFolderPaths: string[] }> {
  const nativePathSet = new Set<string>();
  const rawFiles = Array.from(dataTransfer.files || []);
  const getPathForFile = (window as any)?.ritualAPI?.getPathForFile;
  for (const f of rawFiles) {
    let electronPath = '';
    if (typeof getPathForFile === 'function') {
      try {
        electronPath = getPathForFile(f) || '';
      } catch {
        electronPath = '';
      }
    }
    if (!electronPath && typeof (f as any).path === 'string') {
      electronPath = (f as any).path;
    }
    if (electronPath && electronPath.length > 0) {
      nativePathSet.add(electronPath);
    }
  }
  const nativeFolderPaths = Array.from(nativePathSet);
  if (nativeFolderPaths.length > 0) {
    return { files: [], nativeFolderPaths };
  }

  const items = Array.from(dataTransfer.items || []);
  const entries: any[] = [];
  for (const item of items) {
    if (item.kind === 'file') {
      const entry = (item as any).webkitGetAsEntry?.();
      if (entry) entries.push(entry);
    }
  }

  if (entries.length === 0) {
    return { files: rawFiles, nativeFolderPaths };
  }

  const collected: File[] = [];

  async function walkEntry(entry: any, prefix: string): Promise<void> {
    if (!entry) return;
    if (entry.isFile) {
      const file: File | null = await new Promise((resolve) =>
        entry.file((f: File) => resolve(f), () => resolve(null))
      );
      if (file) {
        const rel = prefix ? `${prefix}/${file.name}` : file.name;
        try {
          Object.defineProperty(file, 'webkitRelativePath', {
            value: rel,
            configurable: true,
          });
        } catch {
          // ignore
        }
        collected.push(file);
      }
    } else if (entry.isDirectory) {
      const dirReader = entry.createReader();
      const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
      const children: any[] = [];
      while (true) {
        const batch: any[] = await new Promise((resolve) =>
          dirReader.readEntries((b: any[]) => resolve(b || []), () => resolve([]))
        );
        if (!batch.length) break;
        children.push(...batch);
      }
      for (const child of children) {
        await walkEntry(child, nextPrefix);
      }
    }
  }

  for (const entry of entries) {
    await walkEntry(entry, '');
  }

  return { files: collected.length > 0 ? collected : rawFiles, nativeFolderPaths };
}

async function isAnimatedImageFile(file: File, ext: string): Promise<boolean> {
  if (ext !== 'gif' && ext !== 'webp') return false;
  try {
    const slice = await file.slice(0, 65536).arrayBuffer();
    const bytes = new Uint8Array(slice);
    if (ext === 'webp') {
      if (bytes.length > 20 && String.fromCharCode(...bytes.slice(12, 16)) === 'VP8X') {
        return (bytes[20] & 0x02) !== 0;
      }
      return false;
    }
    const text = new TextDecoder('latin1').decode(bytes);
    if (text.includes('NETSCAPE2.0') || text.includes('ANIMEXTS1.0')) return true;
    let gceCount = 0;
    for (let i = 0; i + 2 < bytes.length; i++) {
      if (bytes[i] === 0x21 && bytes[i + 1] === 0xf9) {
        gceCount++;
        if (gceCount > 1) return true;
      }
    }
  } catch {
    // ignore
  }
  return false;
}

export async function processBrowserFileList(
  files: FileList | File[],
  onProgress?: (done: number, total: number) => void
): Promise<{ folderName: string; photos: PhotoItem[] }> {
  const validFiles: File[] = [];
  for (const file of Array.from(files)) {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (SUPPORTED.has(ext) && !file.name.includes('_original')) {
      validFiles.push(file);
    }
  }

  const photos: PhotoItem[] = [];
  let rootFolderName = 'Selected Folder';
  const now = new Date();

  for (let i = 0; i < validFiles.length; i++) {
    const file = validFiles[i];
    const relPath = (file as any).webkitRelativePath || file.name;
    const parts = relPath.split(/[\\/]+/).filter(Boolean);
    const folderName = parts.length > 1 ? parts[parts.length - 2] : 'Imported Collection';
    const folderPath = parts.length > 1 ? parts.slice(0, -1).join('/') : folderName;
    if (i === 0 && parts.length > 1) {
      rootFolderName = parts[0];
    }

    const ext = (file.name.split('.').pop()?.toLowerCase() || 'jpg') as SupportedExtension;
    const mediaType: MediaType = VIDEO_SET.has(ext) ? 'video' : 'image';
    const objectUrl = URL.createObjectURL(file);

    let width = mediaType === 'video' ? 1920 : 1600;
    let height = mediaType === 'video' ? 1080 : 1200;
    let thumb256Url: string | undefined = mediaType === 'video' ? undefined : objectUrl;
    let dominantHex = '#c89d66';
    let secondaryHex = '#384b6b';
    let dominantHsl = { h: 34, s: 48, l: 59 };
    let needsThumb = mediaType === 'video';

    if (mediaType === 'image') {
      try {
        const bmp = await createImageBitmap(file);
        width = bmp.width || 1600;
        height = bmp.height || 1200;
        const thumbW = Math.min(256, width);
        const thumbH = Math.max(1, Math.round((thumbW / width) * height));
        const canvas = document.createElement('canvas');
        canvas.width = thumbW;
        canvas.height = thumbH;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(bmp, 0, 0, thumbW, thumbH);
          thumb256Url = canvas.toDataURL('image/jpeg', 0.82);
          const sampled = sampleCanvasColors(ctx, thumbW, thumbH);
          dominantHex = sampled.dominantHex;
          secondaryHex = sampled.secondaryHex;
          dominantHsl = sampled.dominantHsl;
        }
        bmp.close();
      } catch {
        needsThumb = true;
      }
    }

    let exifObj: any = {};
    if (mediaType === 'image') {
      try {
        exifObj =
          (await exifr.parse(file, {
            tiff: true,
            exif: true,
            gps: true,
            xmp: true,
          })) || {};
      } catch {
        // Ignore
      }
    }

    const isAnimatedGif = mediaType === 'image' ? await isAnimatedImageFile(file, ext) : false;

    let dateTaken = '';
    const rawDate = exifObj.DateTimeOriginal || exifObj.CreateDate;
    if (rawDate instanceof Date && !isNaN(rawDate.getTime())) {
      dateTaken = rawDate.toISOString();
    } else if (file.lastModified) {
      dateTaken = new Date(file.lastModified).toISOString();
    }

    const dObj = dateTaken ? new Date(dateTaken) : null;
    const year = dObj && !isNaN(dObj.getTime()) ? dObj.getFullYear() : null;
    const month = dObj && !isNaN(dObj.getTime()) ? dObj.getMonth() + 1 : null;
    const day = dObj && !isNaN(dObj.getTime()) ? dObj.getDate() : null;
    const isOnThisDay = Boolean(
      month === now.getMonth() + 1 &&
        day !== null &&
        Math.abs(day - now.getDate()) <= 1 &&
        year !== now.getFullYear()
    );

    const baseTitle = file.name.replace(/\.[^.]+$/, '');

    photos.push({
      id: `local-${i}-${Date.now()}`,
      fileName: file.name,
      filePath: relPath,
      folderName,
      folderPath,
      extension: ext,
      fileSizeBytes: file.size,
      width,
      height,
      aspectRatio: Number((width / Math.max(1, height)).toFixed(4)),
      dateTaken,
      year,
      month,
      day,
      isOnThisDay,
      title: exifObj.title?.value || exifObj.XPTitle || baseTitle,
      description: exifObj.ImageDescription || '',
      favorite: exifObj.Rating === 5,
      rating: typeof exifObj.Rating === 'number' ? Math.max(0, Math.min(5, exifObj.Rating)) : 0,
      colorLabel: 'none',
      tags: Array.isArray(exifObj.subject) ? exifObj.subject.map(String) : [folderName],
      dominantHex,
      secondaryHex,
      dominantHsl,
      exif: {
        cameraMake: exifObj.Make ? String(exifObj.Make) : undefined,
        cameraModel: exifObj.Model ? String(exifObj.Model) : undefined,
        lensModel: exifObj.LensModel ? String(exifObj.LensModel) : undefined,
        iso: typeof exifObj.ISO === 'number' ? exifObj.ISO : undefined,
        aperture:
          typeof exifObj.FNumber === 'number' ? `f/${exifObj.FNumber.toFixed(1)}` : undefined,
        shutterSpeed:
          typeof exifObj.ExposureTime === 'number' && exifObj.ExposureTime > 0
            ? exifObj.ExposureTime < 1
              ? `1/${Math.round(1 / exifObj.ExposureTime)}s`
              : `${exifObj.ExposureTime}s`
            : undefined,
        focalLength:
          typeof exifObj.FocalLength === 'number'
            ? `${Math.round(exifObj.FocalLength)}mm`
            : undefined,
        gpsLat: typeof exifObj.latitude === 'number' ? exifObj.latitude : undefined,
        gpsLng: typeof exifObj.longitude === 'number' ? exifObj.longitude : undefined,
      },
      thumb256Url,
      thumb1024Url: mediaType === 'video' ? undefined : objectUrl,
      fullUrl: objectUrl,
      isAnimatedGif,
      mediaType,
      hasAudio: mediaType === 'video' ? true : undefined,
      needsThumb,
    });

    if (onProgress && (i % 4 === 0 || i === validFiles.length - 1)) {
      onProgress(i + 1, validFiles.length);
    }
  }

  return { folderName: rootFolderName, photos };
}
