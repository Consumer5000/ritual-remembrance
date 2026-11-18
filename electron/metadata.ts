import * as fs from 'fs';
import * as path from 'path';
import exifr from 'exifr';

export interface ParsedImageMetadata {
  width: number;
  height: number;
  isAnimatedGif: boolean;
  dateTaken: string;
  title: string;
  description: string;
  favorite: boolean;
  rating: number;
  colorLabel: 'none' | 'red' | 'amber' | 'emerald' | 'azure' | 'violet';
  tags: string[];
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
}

export interface XmpWritePayload {
  title: string;
  description: string;
  favorite: boolean;
  rating: number;
  colorLabel: 'none' | 'red' | 'amber' | 'emerald' | 'azure' | 'violet';
  tags: string[];
  dateTaken: string;
}

const XMP_NAMESPACE_HEADER = Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'ascii');

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescapeXml(str: string): string {
  return str
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/**
 * Generates an Adobe-compliant & Windows Explorer-compatible XMP packet
 */
export function buildXmpPacket(payload: XmpWritePayload): string {
  const rating = Math.max(0, Math.min(5, Math.round(payload.rating || 0)));
  const msRatingMap: Record<number, number> = { 0: 0, 1: 1, 2: 25, 3: 50, 4: 75, 5: 99 };
  const msRating = msRatingMap[rating] ?? 0;

  const allTags = Array.from(new Set(payload.tags.map((t) => t.trim()).filter(Boolean)));
  if (payload.favorite && !allTags.includes('Favorite')) {
    allTags.push('Favorite');
  }

  const labelValue =
    payload.colorLabel !== 'none'
      ? payload.colorLabel
      : payload.favorite
      ? 'Favorite'
      : '';

  const tagsBagItems = allTags
    .map((tag) => `          <rdf:li>${escapeXml(tag)}</rdf:li>`)
    .join('\n');

  const dateIso = payload.dateTaken ? escapeXml(payload.dateTaken) : '';

  return [
    '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>',
    '<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="Ritual Remembrance 1.0">',
    '  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">',
    '    <rdf:Description rdf:about=""',
    '      xmlns:xmp="http://ns.adobe.com/xap/1.0/"',
    '      xmlns:dc="http://purl.org/dc/elements/1.1/"',
    '      xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/"',
    '      xmlns:exif="http://ns.adobe.com/exif/1.0/"',
    '      xmlns:MicrosoftPhoto="http://ns.microsoft.com/photo/1.0/"',
    '      xmlns:ritual="https://ritualremembrance.app/ns/1.0/"',
    `      xmp:Rating="${rating}"`,
    `      MicrosoftPhoto:Rating="${msRating}"`,
    `      xmp:Label="${escapeXml(labelValue)}"`,
    `      ritual:Favorite="${payload.favorite ? 'true' : 'false'}"`,
    `      ritual:ColorLabel="${escapeXml(payload.colorLabel)}"`,
    dateIso ? `      photoshop:DateCreated="${dateIso}"` : '',
    dateIso ? `      exif:DateTimeOriginal="${dateIso}"` : '',
    '    >',
    payload.title
      ? `      <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${escapeXml(payload.title)}</rdf:li></rdf:Alt></dc:title>`
      : '',
    payload.description
      ? `      <dc:description><rdf:Alt><rdf:li xml:lang="x-default">${escapeXml(payload.description)}</rdf:li></rdf:Alt></dc:description>`
      : '',
    allTags.length > 0
      ? `      <dc:subject>\n        <rdf:Bag>\n${tagsBagItems}\n        </rdf:Bag>\n      </dc:subject>`
      : '',
    '    </rdf:Description>',
    '  </rdf:RDF>',
    '</x:xmpmeta>',
    '<?xpacket end="w"?>',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Parses an embedded XMP XML string for fields written by Ritual Remembrance, Lightroom, Explorer, or Bridge
 */
export function parseXmpXml(xml: string): Partial<XmpWritePayload> {
  const result: Partial<XmpWritePayload> = {};

  const ratingMatch =
    xml.match(/xmp:Rating="(-?\d+)"/i) ||
    xml.match(/<xmp:Rating>(-?\d+)<\/xmp:Rating>/i);
  if (ratingMatch) {
    result.rating = Math.max(0, Math.min(5, parseInt(ratingMatch[1], 10) || 0));
  }

  const favMatch = xml.match(/ritual:Favorite="(true|false)"/i);
  if (favMatch) {
    result.favorite = favMatch[1].toLowerCase() === 'true';
  }

  const colorMatch = xml.match(
    /ritual:ColorLabel="(none|red|amber|emerald|azure|violet)"/i
  );
  if (colorMatch) {
    result.colorLabel = colorMatch[1].toLowerCase() as XmpWritePayload['colorLabel'];
  } else {
    const xmpLabelMatch = xml.match(/xmp:Label="([^"]*)"/i);
    if (xmpLabelMatch) {
      const lbl = xmpLabelMatch[1].toLowerCase();
      if (lbl === 'favorite') result.favorite = true;
      if (['red', 'amber', 'emerald', 'azure', 'violet'].includes(lbl)) {
        result.colorLabel = lbl as XmpWritePayload['colorLabel'];
      }
    }
  }

  const dateMatch =
    xml.match(/exif:DateTimeOriginal="([^"]+)"/i) ||
    xml.match(/photoshop:DateCreated="([^"]+)"/i);
  if (dateMatch) {
    result.dateTaken = unescapeXml(dateMatch[1]);
  }

  const titleMatch = xml.match(
    /<dc:title>[\s\S]*?<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>[\s\S]*?<\/dc:title>/i
  );
  if (titleMatch) {
    result.title = unescapeXml(titleMatch[1].trim());
  }

  const descMatch = xml.match(
    /<dc:description>[\s\S]*?<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>[\s\S]*?<\/dc:description>/i
  );
  if (descMatch) {
    result.description = unescapeXml(descMatch[1].trim());
  }

  const subjectMatch = xml.match(/<dc:subject>([\s\S]*?)<\/dc:subject>/i);
  if (subjectMatch) {
    const liMatches = Array.from(
      subjectMatch[1].matchAll(/<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/gi)
    );
    const parsedTags = liMatches.map((m) => unescapeXml(m[1].trim())).filter(Boolean);
    if (parsedTags.includes('Favorite') && result.favorite === undefined) {
      result.favorite = true;
    }
    result.tags = parsedTags.filter((t) => t !== 'Favorite');
  }

  return result;
}

/**
 * Extracts raw XMP XML string from a binary image buffer if present
 */
export function extractEmbeddedXmpString(buf: Buffer): string | null {
  const startMarker = Buffer.from('<x:xmpmeta', 'utf8');
  const endMarker = Buffer.from('</x:xmpmeta>', 'utf8');
  const startIdx = buf.indexOf(startMarker);
  if (startIdx === -1) return null;
  const endIdx = buf.indexOf(endMarker, startIdx);
  if (endIdx === -1) return null;
  return buf.subarray(startIdx, endIdx + endMarker.length).toString('utf8');
}

/**
 * Fast binary header dimension & animated GIF parser
 */
export function parseDimensionsAndAnimation(buf: Buffer): {
  width: number;
  height: number;
  isAnimatedGif: boolean;
} {
  // PNG
  if (
    buf.length >= 24 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return {
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20),
      isAnimatedGif: false,
    };
  }

  // GIF
  if (
    buf.length >= 10 &&
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46
  ) {
    const width = buf.readUInt16LE(6);
    const height = buf.readUInt16LE(8);
    // Check for NETSCAPE2.0 loop extension or multiple image descriptors (0x2C)
    const netscapeIdx = buf.indexOf(Buffer.from('NETSCAPE2.0', 'ascii'));
    return {
      width,
      height,
      isAnimatedGif: netscapeIdx !== -1,
    };
  }

  // WebP
  if (
    buf.length >= 30 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    const chunkType = buf.toString('ascii', 12, 16);
    if (chunkType === 'VP8 ' && buf.length >= 30) {
      return {
        width: buf.readUInt16LE(26) & 0x3fff,
        height: buf.readUInt16LE(28) & 0x3fff,
        isAnimatedGif: false,
      };
    }
    if (chunkType === 'VP8L' && buf.length >= 25) {
      const b0 = buf[21];
      const b1 = buf[22];
      const b2 = buf[23];
      const b3 = buf[24];
      return {
        width: 1 + (((b1 & 0x3f) << 8) | b0),
        height: 1 + (((b3 & 0xf) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)),
        isAnimatedGif: false,
      };
    }
    if (chunkType === 'VP8X' && buf.length >= 30) {
      const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
      const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
      const isAnimated = (buf[20] & 0x02) !== 0;
      return { width: w, height: h, isAnimatedGif: isAnimated };
    }
  }

  // JPEG
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buf.length) {
      if (buf[offset] !== 0xff) {
        offset++;
        continue;
      }
      const marker = buf[offset + 1];
      if (marker === 0xff) {
        offset++;
        continue;
      }
      if (marker === 0xd9 || marker === 0xda) break;
      const segLen = buf.readUInt16BE(offset + 2);
      // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        const height = buf.readUInt16BE(offset + 5);
        const width = buf.readUInt16BE(offset + 7);
        if (width > 0 && height > 0) {
          return { width, height, isAnimatedGif: false };
        }
      }
      if (segLen < 2) break;
      offset += 2 + segLen;
    }
  }

  return { width: 1600, height: 1200, isAnimatedGif: false };
}

/**
 * Reads full EXIF + XMP metadata from an image file on disk
 */
export async function readImageMetadata(filePath: string): Promise<ParsedImageMetadata> {
  const buf = await fs.promises.readFile(filePath);
  const stats = await fs.promises.stat(filePath);
  const { width, height, isAnimatedGif } = parseDimensionsAndAnimation(buf);

  let exifData: Record<string, any> = {};
  try {
    const parsed = await exifr.parse(buf, {
      tiff: true,
      exif: true,
      gps: true,
      xmp: true,
      iptc: true,
    });
    if (parsed && typeof parsed === 'object') {
      exifData = parsed;
    }
  } catch {
    // Ignore malformed EXIF segments
  }

  // Also check raw XMP packet or sidecar .xmp
  let xmpParsed: Partial<XmpWritePayload> = {};
  const embeddedXmp = extractEmbeddedXmpString(buf);
  if (embeddedXmp) {
    xmpParsed = parseXmpXml(embeddedXmp);
  }
  const sidecarPath = `${filePath}.xmp`;
  if (fs.existsSync(sidecarPath)) {
    try {
      const sidecarXml = await fs.promises.readFile(sidecarPath, 'utf8');
      xmpParsed = { ...xmpParsed, ...parseXmpXml(sidecarXml) };
    } catch {
      // ignore
    }
  }

  // Determine Date Taken: XMP override -> EXIF DateTimeOriginal -> CreateDate -> file mtime
  let dateTaken = xmpParsed.dateTaken || '';
  if (!dateTaken) {
    const rawDate =
      exifData.DateTimeOriginal || exifData.CreateDate || exifData.ModifyDate;
    if (rawDate instanceof Date && !isNaN(rawDate.getTime())) {
      dateTaken = rawDate.toISOString();
    } else if (typeof rawDate === 'string' && rawDate.trim()) {
      const normalized = rawDate.replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3');
      const d = new Date(normalized);
      if (!isNaN(d.getTime())) {
        dateTaken = d.toISOString();
      }
    }
  }
  if (!dateTaken && stats.mtime) {
    dateTaken = stats.mtime.toISOString();
  }

  const finalWidth = Number(exifData.ExifImageWidth || exifData.ImageWidth || width) || 1600;
  const finalHeight =
    Number(exifData.ExifImageHeight || exifData.ImageHeight || height) || 1200;

  // Format shutter speed & aperture cleanly
  let shutterSpeed: string | undefined;
  if (typeof exifData.ExposureTime === 'number' && exifData.ExposureTime > 0) {
    shutterSpeed =
      exifData.ExposureTime < 1
        ? `1/${Math.round(1 / exifData.ExposureTime)}s`
        : `${exifData.ExposureTime}s`;
  }
  let aperture: string | undefined;
  if (typeof exifData.FNumber === 'number' && exifData.FNumber > 0) {
    aperture = `f/${Number(exifData.FNumber.toFixed(1))}`;
  }
  let focalLength: string | undefined;
  if (typeof exifData.FocalLength === 'number' && exifData.FocalLength > 0) {
    focalLength = `${Math.round(exifData.FocalLength)}mm`;
  }

  const baseTitle =
    xmpParsed.title ||
    (typeof exifData.XPTitle === 'string' ? exifData.XPTitle : '') ||
    path.basename(filePath, path.extname(filePath));

  const baseDesc =
    xmpParsed.description ||
    (typeof exifData.ImageDescription === 'string' ? exifData.ImageDescription : '') ||
    '';

  const baseRating =
    xmpParsed.rating ??
    (typeof exifData.Rating === 'number'
      ? Math.max(0, Math.min(5, Math.round(exifData.Rating)))
      : 0);

  const baseTags =
    xmpParsed.tags && xmpParsed.tags.length > 0
      ? xmpParsed.tags
      : Array.isArray(exifData.subject)
      ? exifData.subject.map(String)
      : [];

  return {
    width: finalWidth,
    height: finalHeight,
    isAnimatedGif,
    dateTaken,
    title: baseTitle,
    description: baseDesc,
    favorite: xmpParsed.favorite ?? baseRating === 5,
    rating: baseRating,
    colorLabel: xmpParsed.colorLabel ?? 'none',
    tags: baseTags,
    exif: {
      cameraMake: exifData.Make ? String(exifData.Make).trim() : undefined,
      cameraModel: exifData.Model ? String(exifData.Model).trim() : undefined,
      lensModel: exifData.LensModel ? String(exifData.LensModel).trim() : undefined,
      iso: typeof exifData.ISO === 'number' ? exifData.ISO : undefined,
      aperture,
      shutterSpeed,
      focalLength,
      gpsLat: typeof exifData.latitude === 'number' ? exifData.latitude : undefined,
      gpsLng: typeof exifData.longitude === 'number' ? exifData.longitude : undefined,
    },
  };
}

/**
 * CRC32 calculation for lossless PNG iTXt chunk injection
 */
const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Injects or replaces the APP1 XMP segment in a JPEG buffer losslessly
 */
function injectJpegXmp(buf: Buffer, xmpXml: string): Buffer {
  const xmpBody = Buffer.concat([XMP_NAMESPACE_HEADER, Buffer.from(xmpXml, 'utf8')]);
  if (xmpBody.length + 2 > 65535) {
    throw new Error('XMP packet exceeds JPEG APP1 64KB segment limit.');
  }
  const segHeader = Buffer.alloc(4);
  segHeader[0] = 0xff;
  segHeader[1] = 0xe1; // APP1
  segHeader.writeUInt16BE(xmpBody.length + 2, 2);
  const newSegment = Buffer.concat([segHeader, xmpBody]);

  // Scan existing segments to see if an XMP APP1 segment already exists
  let offset = 2;
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1];
    if (marker === 0xda || marker === 0xd9) break; // SOS or EOI
    const segLen = buf.readUInt16BE(offset + 2);
    if (segLen < 2 || offset + 2 + segLen > buf.length) break;

    if (
      marker === 0xe1 &&
      segLen > XMP_NAMESPACE_HEADER.length + 2 &&
      buf
        .subarray(offset + 4, offset + 4 + XMP_NAMESPACE_HEADER.length)
        .equals(XMP_NAMESPACE_HEADER)
    ) {
      // Replace existing XMP APP1 segment in-place
      return Buffer.concat([
        buf.subarray(0, offset),
        newSegment,
        buf.subarray(offset + 2 + segLen),
      ]);
    }
    offset += 2 + segLen;
  }

  // Otherwise insert right after SOI (0xFFD8)
  return Buffer.concat([buf.subarray(0, 2), newSegment, buf.subarray(2)]);
}

/**
 * Injects or replaces the XML:com.adobe.xmp iTXt chunk in a PNG buffer losslessly
 */
function injectPngXmp(buf: Buffer, xmpXml: string): Buffer {
  const keyword = Buffer.from('XML:com.adobe.xmp\0\0\0\0\0', 'ascii'); // keyword + null + compFlag(0) + compMethod(0) + langTag("") + null + transKeyword("") + null
  const xmlBytes = Buffer.from(xmpXml, 'utf8');
  const chunkData = Buffer.concat([keyword, xmlBytes]);
  const chunkType = Buffer.from('iTXt', 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(chunkData.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([chunkType, chunkData])), 0);
  const fullChunk = Buffer.concat([lenBuf, chunkType, chunkData, crcBuf]);

  // Walk PNG chunks, remove any existing XML:com.adobe.xmp iTXt chunk, and insert before IEND
  const parts: Buffer[] = [buf.subarray(0, 8)];
  let offset = 8;
  let inserted = false;
  const xmpKeyPrefix = Buffer.from('XML:com.adobe.xmp\0', 'ascii');

  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const totalChunkLen = 12 + length;
    if (offset + totalChunkLen > buf.length) break;

    if (
      type === 'iTXt' &&
      length >= xmpKeyPrefix.length &&
      buf.subarray(offset + 8, offset + 8 + xmpKeyPrefix.length).equals(xmpKeyPrefix)
    ) {
      // Skip old XMP chunk
      offset += totalChunkLen;
      continue;
    }

    if (type === 'IEND' && !inserted) {
      parts.push(fullChunk);
      inserted = true;
    }

    parts.push(buf.subarray(offset, offset + totalChunkLen));
    offset += totalChunkLen;
  }

  if (!inserted) {
    parts.push(fullChunk);
  }
  return Buffer.concat(parts);
}

/**
 * Injects or replaces the RIFF 'XMP ' chunk in a WebP buffer losslessly
 */
function injectWebpXmp(buf: Buffer, xmpXml: string): Buffer {
  const xmlBytes = Buffer.from(xmpXml, 'utf8');
  const padByte = xmlBytes.length % 2 === 1 ? Buffer.from([0]) : Buffer.alloc(0);
  const chunkHeader = Buffer.alloc(8);
  chunkHeader.write('XMP ', 0, 4, 'ascii');
  chunkHeader.writeUInt32LE(xmlBytes.length, 4);
  const newXmpChunk = Buffer.concat([chunkHeader, xmlBytes, padByte]);

  // Walk RIFF chunks after 'RIFF....WEBP'
  const chunks: Buffer[] = [];
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const fourCC = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const paddedSize = chunkSize + (chunkSize % 2);
    const end = Math.min(buf.length, offset + 8 + paddedSize);
    if (fourCC !== 'XMP ') {
      const chunkCopy = Buffer.from(buf.subarray(offset, end));
      if (fourCC === 'VP8X' && chunkCopy.length >= 12) {
        // Set bit 2 (0x04) in VP8X flags to indicate XMP chunk presence
        chunkCopy[8] = chunkCopy[8] | 0x04;
      }
      chunks.push(chunkCopy);
    }
    offset = end;
  }
  chunks.push(newXmpChunk);

  const body = Buffer.concat([Buffer.from('WEBP', 'ascii'), ...chunks]);
  const riffHeader = Buffer.alloc(8);
  riffHeader.write('RIFF', 0, 4, 'ascii');
  riffHeader.writeUInt32LE(body.length, 4);
  return Buffer.concat([riffHeader, body]);
}

/**
 * Injects XMP Application Extension in a GIF buffer before the trailer (0x3B)
 */
function injectGifXmp(buf: Buffer, xmpXml: string): Buffer {
  const appHeader = Buffer.from('\x21\xff\x0bXMP DataXMP', 'binary');
  const xmlBytes = Buffer.from(xmpXml, 'utf8');
  // Magic trailer for GIF XMP: 0x01, 0xFF..0x00, 0x00
  const magicTrailer = Buffer.alloc(258);
  magicTrailer[0] = 0x01;
  for (let i = 0; i < 256; i++) {
    magicTrailer[1 + i] = 255 - i;
  }
  magicTrailer[257] = 0x00;

  const xmpExt = Buffer.concat([appHeader, xmlBytes, magicTrailer]);

  // Remove previous XMP DataXMP block if present
  const existingIdx = buf.indexOf(appHeader);
  let cleanBuf = buf;
  if (existingIdx !== -1) {
    const trailerEnd = buf.indexOf(magicTrailer, existingIdx);
    if (trailerEnd !== -1) {
      cleanBuf = Buffer.concat([
        buf.subarray(0, existingIdx),
        buf.subarray(trailerEnd + magicTrailer.length),
      ]);
    }
  }

  if (cleanBuf[cleanBuf.length - 1] === 0x3b) {
    return Buffer.concat([
      cleanBuf.subarray(0, cleanBuf.length - 1),
      xmpExt,
      Buffer.from([0x3b]),
    ]);
  }
  return Buffer.concat([cleanBuf, xmpExt, Buffer.from([0x3b])]);
}

/**
 * Losslessly writes XMP metadata into JPG, PNG, WebP, or GIF on disk,
 * optionally creating an `_original` backup first and/or `.xmp` sidecar.
 */
export async function writeImageMetadataLossless(
  filePath: string,
  payload: XmpWritePayload,
  options: { keepOriginalBackup?: boolean; writeSidecar?: boolean } = {}
): Promise<{ backupFilePath?: string }> {
  const ext = path.extname(filePath).toLowerCase();
  const dir = path.dirname(filePath);
  const base = path.basename(filePath, ext);
  const backupPath = path.join(dir, `${base}_original${ext}`);

  // Video streams are never rewritten (multi-GB, fragile containers): metadata lives in a
  // standard `<file>.xmp` sidecar, which Lightroom/Bridge/digiKam understand.
  if (isVideoPath(filePath)) {
    await fs.promises.writeFile(`${filePath}.xmp`, buildXmpPacket(payload), 'utf8');
    return {};
  }

  const originalBuf = await fs.promises.readFile(filePath);
  let createdBackupPath: string | undefined;

  if (options.keepOriginalBackup && !fs.existsSync(backupPath)) {
    await fs.promises.writeFile(backupPath, originalBuf);
    createdBackupPath = backupPath;
  }

  const xmpXml = buildXmpPacket(payload);
  let updatedBuf: Buffer;

  if (ext === '.jpg' || ext === '.jpeg') {
    updatedBuf = injectJpegXmp(originalBuf, xmpXml);
  } else if (ext === '.png') {
    updatedBuf = injectPngXmp(originalBuf, xmpXml);
  } else if (ext === '.webp') {
    updatedBuf = injectWebpXmp(originalBuf, xmpXml);
  } else if (ext === '.gif') {
    updatedBuf = injectGifXmp(originalBuf, xmpXml);
  } else {
    updatedBuf = originalBuf;
  }

  // Write atomically via temporary file in the same directory
  const tmpPath = path.join(dir, `.${base}.ritual-tmp${ext}`);
  await fs.promises.writeFile(tmpPath, updatedBuf);
  await fs.promises.rename(tmpPath, filePath);

  if (options.writeSidecar) {
    await fs.promises.writeFile(`${filePath}.xmp`, xmpXml, 'utf8');
  }

  return { backupFilePath: createdBackupPath };
}

const VIDEO_EXTS_SET = new Set(['.mp4', '.m4v', '.mov', '.webm', '.mkv', '.ogv']);

export function isVideoPath(filePath: string): boolean {
  return VIDEO_EXTS_SET.has(path.extname(filePath).toLowerCase());
}

/** Reads `<file>.xmp` written by Ritual Remembrance or other DAM tools. */
export async function readSidecarXmp(filePath: string): Promise<Partial<XmpWritePayload>> {
  const sidecarPath = `${filePath}.xmp`;
  try {
    const xml = await fs.promises.readFile(sidecarPath, 'utf8');
    return parseXmpXml(xml);
  } catch {
    return {};
  }
}
