import exifr from 'exifr';
import { PhotoItem, SupportedExtension } from '../types/photo';

const SUPPORTED = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif']);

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
    const parts = relPath.split('/');
    const folderName =
      parts.length > 1 ? parts[parts.length - 2] : 'Imported Collection';
    if (i === 0 && parts.length > 1) {
      rootFolderName = parts[0];
    }

    const ext = (file.name.split('.').pop()?.toLowerCase() || 'jpg') as SupportedExtension;
    const objectUrl = URL.createObjectURL(file);

    let width = 1600;
    let height = 1200;
    let thumb256Url = objectUrl;
    let dominantHex = '#c89d66';
    let secondaryHex = '#384b6b';
    let dominantHsl = { h: 34, s: 48, l: 59 };

    try {
      const bmp = await createImageBitmap(file);
      width = bmp.width || 1600;
      height = bmp.height || 1200;

      const thumbW = Math.min(256, width);
      const thumbH = Math.max(1, Math.round((thumbW / width) * height));
      const canvas = document.createElement('canvas');
      canvas.width = thumbW;
      canvas.height = thumbH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(bmp, 0, 0, thumbW, thumbH);
        thumb256Url = canvas.toDataURL('image/jpeg', 0.82);

        const imgData = ctx.getImageData(0, 0, thumbW, thumbH).data;
        let rSum = 0,
          gSum = 0,
          bSum = 0,
          cnt = 0;
        let r2 = 0,
          g2 = 0,
          b2 = 0,
          cnt2 = 0;
        const step = Math.max(4, Math.floor(imgData.length / 256) * 4);
        for (let p = 0; p + 3 < imgData.length; p += step) {
          if (p % (step * 2) === 0) {
            rSum += imgData[p];
            gSum += imgData[p + 1];
            bSum += imgData[p + 2];
            cnt++;
          } else {
            r2 += imgData[p];
            g2 += imgData[p + 1];
            b2 += imgData[p + 2];
            cnt2++;
          }
        }
        if (cnt > 0) {
          dominantHex = rgbToHex(rSum / cnt, gSum / cnt, bSum / cnt);
          dominantHsl = rgbToHsl(rSum / cnt, gSum / cnt, bSum / cnt);
        }
        if (cnt2 > 0) {
          secondaryHex = rgbToHex(r2 / cnt2, g2 / cnt2, b2 / cnt2);
        }
      }
      bmp.close();
    } catch {
      // Fallback
    }

    let exifObj: any = {};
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
      folderPath: folderName,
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
      thumb1024Url: objectUrl,
      fullUrl: objectUrl,
      isAnimatedGif: ext === 'gif',
      isDemo: false,
    });

    if (onProgress && (i % 4 === 0 || i === validFiles.length - 1)) {
      onProgress(i + 1, validFiles.length);
    }
  }

  return { folderName: rootFolderName, photos };
}
