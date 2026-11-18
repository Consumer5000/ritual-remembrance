import * as fs from 'fs';
import * as path from 'path';

export interface ParsedVideoMetadata {
  width: number; // 0 when unknown (renderer fills it in from the decoded stream)
  height: number;
  durationSec: number;
  hasAudio: boolean;
  dateTaken: string; // ISO, '' when unknown
  gpsLat?: number;
  gpsLng?: number;
  cameraMake?: string;
  cameraModel?: string;
}

/** Seconds between the QuickTime epoch (1904-01-01) and the Unix epoch. */
const MAC_EPOCH_OFFSET = 2082844800;
const MAX_MOOV_BYTES = 64 * 1024 * 1024;
const CONTAINER_BOXES = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'dinf']);
const ISO_BMFF_EXTS = new Set(['.mp4', '.m4v', '.mov']);

async function readBytes(fh: fs.promises.FileHandle, position: number, length: number): Promise<Buffer> {
  const buf = Buffer.alloc(length);
  const { bytesRead } = await fh.read(buf, 0, length, position);
  return buf.subarray(0, bytesRead);
}

function walkBoxes(
  buf: Buffer,
  start: number,
  end: number,
  visit: (type: string, dataStart: number, boxEnd: number) => void,
  depth = 0
): void {
  let off = start;
  while (off + 8 <= end) {
    let size = buf.readUInt32BE(off);
    const type = buf.toString('latin1', off + 4, off + 8);
    let header = 8;
    if (size === 1) {
      if (off + 16 > end) break;
      size = Number(buf.readBigUInt64BE(off + 8));
      header = 16;
    } else if (size === 0) {
      size = end - off;
    }
    if (size < header || off + size > end) break;
    visit(type, off + header, off + size);
    if (depth < 8 && CONTAINER_BOXES.has(type)) {
      walkBoxes(buf, off + header, off + size, visit, depth + 1);
    }
    off += size;
  }
}

function macSecondsToIso(seconds: number): string {
  let unix = seconds - MAC_EPOCH_OFFSET;
  // Some encoders wrongly write Unix time into the QuickTime field.
  if (unix < 0 && seconds > 946684800) unix = seconds;
  if (unix <= 0) return '';
  const ms = unix * 1000;
  if (ms > Date.now() + 86_400_000) return '';
  const d = new Date(ms);
  return isNaN(d.getTime()) ? '' : d.toISOString();
}

/** Parses an in-memory `moov` box (including its header). Exported for tests. */
export function parseMoovBox(moov: Buffer, result: ParsedVideoMetadata): void {
  const headerLen = moov.readUInt32BE(0) === 1 ? 16 : 8;

  walkBoxes(moov, headerLen, moov.length, (type, ds, boxEnd) => {
    if (type === 'mvhd' && ds + 28 <= boxEnd) {
      const version = moov[ds];
      let creation = 0;
      let timescale = 0;
      let duration = 0;
      if (version === 1) {
        creation = Number(moov.readBigUInt64BE(ds + 4));
        timescale = moov.readUInt32BE(ds + 20);
        duration = Number(moov.readBigUInt64BE(ds + 24));
      } else {
        creation = moov.readUInt32BE(ds + 4);
        timescale = moov.readUInt32BE(ds + 12);
        duration = moov.readUInt32BE(ds + 16);
      }
      if (timescale > 0) result.durationSec = Number((duration / timescale).toFixed(2));
      const iso = creation > 0 ? macSecondsToIso(creation) : '';
      if (iso) result.dateTaken = iso;
    }

    if (type === 'tkhd') {
      const version = moov[ds];
      const base = version === 1 ? ds + 36 : ds + 24;
      if (base + 60 > boxEnd) return;
      const volume = moov.readUInt16BE(base + 12);
      if (volume > 0) result.hasAudio = true;
      const w = moov.readUInt32BE(base + 52) / 65536;
      const h = moov.readUInt32BE(base + 56) / 65536;
      if (w > 0 && h > 0) {
        const a = moov.readInt32BE(base + 16);
        const b = moov.readInt32BE(base + 20);
        const rotated90 = a === 0 && b !== 0; // portrait phone footage
        result.width = Math.round(rotated90 ? h : w);
        result.height = Math.round(rotated90 ? w : h);
      }
    }
  });

  const text = moov.toString('latin1');

  // Apple / Android local capture date (more accurate than mvhd, which is UTC encode time)
  const dateMatch = text.match(/(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})([+-]\d{2}):?(\d{2})/);
  if (dateMatch) {
    const d = new Date(`${dateMatch[1]}${dateMatch[2]}:${dateMatch[3]}`);
    if (!isNaN(d.getTime()) && d.getTime() < Date.now() + 86_400_000) {
      result.dateTaken = d.toISOString();
    }
  }

  // ISO 6709 location string, e.g. "+37.7749-122.4194+010.000/"
  const locMatch = text.match(/([+-]\d{1,2}\.\d{3,})([+-]\d{1,3}\.\d{3,})/);
  if (locMatch) {
    const lat = parseFloat(locMatch[1]);
    const lng = parseFloat(locMatch[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
      result.gpsLat = Number(lat.toFixed(5));
      result.gpsLng = Number(lng.toFixed(5));
    }
  }

  const deviceMatch = text.match(/(iPhone|iPad|Pixel|Galaxy|GoPro|DJI|HERO)[ A-Za-z0-9+-]{0,24}/);
  if (deviceMatch) {
    const model = deviceMatch[0].replace(/[^ -~]/g, '').trim();
    result.cameraModel = model;
    result.cameraMake = /iPhone|iPad/.test(model)
      ? 'Apple'
      : /Pixel/.test(model)
      ? 'Google'
      : /Galaxy/.test(model)
      ? 'Samsung'
      : /GoPro|HERO/.test(model)
      ? 'GoPro'
      : 'DJI';
  }
}

/**
 * Reads duration, dimensions (rotation-aware), capture date, GPS and device from MP4/MOV
 * by reading only the `moov` box — never the whole (possibly multi-GB) file.
 */
export async function readVideoMetadata(filePath: string): Promise<ParsedVideoMetadata> {
  const stats = await fs.promises.stat(filePath);
  const result: ParsedVideoMetadata = {
    width: 0,
    height: 0,
    durationSec: 0,
    hasAudio: false,
    dateTaken: '',
  };

  if (ISO_BMFF_EXTS.has(path.extname(filePath).toLowerCase())) {
    const fh = await fs.promises.open(filePath, 'r');
    try {
      let off = 0;
      for (let guard = 0; off + 8 <= stats.size && guard < 4096; guard++) {
        const hdr = await readBytes(fh, off, 16);
        if (hdr.length < 8) break;
        let boxSize = hdr.readUInt32BE(0);
        const type = hdr.toString('latin1', 4, 8);
        let headerLen = 8;
        if (boxSize === 1 && hdr.length >= 16) {
          boxSize = Number(hdr.readBigUInt64BE(8));
          headerLen = 16;
        } else if (boxSize === 0) {
          boxSize = stats.size - off;
        }
        if (boxSize < headerLen) break;
        if (type === 'moov') {
          const moov = await readBytes(fh, off, Math.min(boxSize, MAX_MOOV_BYTES));
          parseMoovBox(moov, result);
          break;
        }
        off += boxSize;
      }
    } catch {
      // Malformed container: fall back to file dates below
    } finally {
      await fh.close();
    }
  }

  if (!result.dateTaken) {
    const fileDate = stats.birthtimeMs > 0 && stats.birthtimeMs < stats.mtimeMs ? stats.birthtime : stats.mtime;
    result.dateTaken = fileDate.toISOString();
  }
  return result;
}
