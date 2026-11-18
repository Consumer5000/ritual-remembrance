import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import {
  readImageMetadata,
  readSidecarXmp,
  writeImageMetadataLossless,
} from '../dist-electron/metadata.js';
import { readVideoMetadata } from '../dist-electron/videoMetadata.js';

// Minimal valid 1x1 PNG
const pngBase64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
// Minimal valid 1x1 GIF
const gifBase64 = 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

function box(type, payload) {
  const buf = Buffer.alloc(8 + payload.length);
  buf.writeUInt32BE(buf.length, 0);
  buf.write(type, 4, 4, 'latin1');
  payload.copy(buf, 8);
  return buf;
}

function buildSyntheticMp4() {
  const ftyp = box('ftyp', Buffer.from('isom\x00\x00\x02\x00isomiso2mp41', 'latin1'));

  // mvhd v0: creation (4B), mod (4B), timescale=1000 (4B), duration=14500 (4B) => 14.5s
  const mvhdPayload = Buffer.alloc(100);
  const unixSec = Math.floor(new Date('2024-07-04T18:00:00Z').getTime() / 1000);
  const macSec = unixSec + 2082844800;
  mvhdPayload.writeUInt32BE(macSec >>> 0, 4);
  mvhdPayload.writeUInt32BE(1000, 12);
  mvhdPayload.writeUInt32BE(14500, 16);
  const mvhd = box('mvhd', mvhdPayload);

  // tkhd v0: base = ds + 24; volume at base+12, matrix a at base+16, b at base+20, w at base+52, h at base+56
  const tkhdPayload = Buffer.alloc(84);
  tkhdPayload.writeUInt16BE(0x0100, 24 + 12); // audio volume present
  tkhdPayload.writeInt32BE(0x00010000, 24 + 16); // matrix a = 1.0 (landscape)
  tkhdPayload.writeUInt32BE(1920 * 65536, 24 + 52);
  tkhdPayload.writeUInt32BE(1080 * 65536, 24 + 56);
  const trak = box('trak', box('tkhd', tkhdPayload));

  const udta = box(
    'udta',
    Buffer.from('+35.0116+135.7681/ iPhone 15 Pro 2024-07-04T19:30:00+09:00', 'latin1')
  );
  const moov = box('moov', Buffer.concat([mvhd, trak, udta]));
  return Buffer.concat([ftyp, moov]);
}

async function runTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ritual-test-'));
  const pngPath = path.join(tmpDir, 'sample.png');
  const gifPath = path.join(tmpDir, 'sample.gif');
  const mp4Path = path.join(tmpDir, 'sample.mp4');

  fs.writeFileSync(pngPath, Buffer.from(pngBase64, 'base64'));
  fs.writeFileSync(gifPath, Buffer.from(gifBase64, 'base64'));
  fs.writeFileSync(mp4Path, buildSyntheticMp4());

  await writeImageMetadataLossless(
    pngPath,
    {
      title: 'Kyoto Bamboo Sanctuary',
      description: 'Early dawn light in Arashiyama',
      favorite: true,
      rating: 5,
      colorLabel: 'amber',
      tags: ['Japan', 'Kyoto', 'Architecture'],
      dateTaken: '2024-11-16T07:30:00.000Z',
    },
    { keepOriginalBackup: true, writeSidecar: true }
  );

  const parsedPng = await readImageMetadata(pngPath);
  if (parsedPng.title !== 'Kyoto Bamboo Sanctuary') {
    throw new Error(`Expected title match, got: ${parsedPng.title}`);
  }
  if (parsedPng.rating !== 5 || !parsedPng.favorite) {
    throw new Error(`Expected rating=5 and favorite=true`);
  }
  if (!parsedPng.tags.includes('Kyoto')) {
    throw new Error(`Expected tags to include Kyoto, got: ${parsedPng.tags}`);
  }
  if (parsedPng.colorLabel !== 'amber') {
    throw new Error(`Expected colorLabel=amber, got: ${parsedPng.colorLabel}`);
  }
  if (!fs.existsSync(path.join(tmpDir, 'sample_original.png'))) {
    throw new Error('Expected _original backup file to be created');
  }

  await writeImageMetadataLossless(
    gifPath,
    {
      title: 'Orbital Time-Lapse',
      description: 'Starfield rotation',
      favorite: false,
      rating: 4,
      colorLabel: 'azure',
      tags: ['Astrophotography', 'GIF'],
      dateTaken: '2023-08-12T22:15:00.000Z',
    },
    { keepOriginalBackup: false }
  );
  const parsedGif = await readImageMetadata(gifPath);
  if (parsedGif.title !== 'Orbital Time-Lapse' || parsedGif.rating !== 4) {
    throw new Error(`GIF XMP roundtrip failed: ${JSON.stringify(parsedGif)}`);
  }

  // Video moov parser + non-destructive XMP sidecar test
  const vMeta = await readVideoMetadata(mp4Path);
  if (vMeta.width !== 1920 || vMeta.height !== 1080 || vMeta.durationSec !== 14.5) {
    throw new Error(`Unexpected video dimensions/duration: ${JSON.stringify(vMeta)}`);
  }
  if (!vMeta.hasAudio || vMeta.cameraMake !== 'Apple' || !vMeta.gpsLat) {
    throw new Error(`Unexpected video telemetry: ${JSON.stringify(vMeta)}`);
  }

  const mp4Before = fs.readFileSync(mp4Path);
  await writeImageMetadataLossless(
    mp4Path,
    {
      title: 'Kyoto Vermilion Walk',
      description: 'Handheld 4K60 reel',
      favorite: true,
      rating: 5,
      colorLabel: 'emerald',
      tags: ['Reel', 'Kyoto'],
      dateTaken: vMeta.dateTaken,
    },
    { keepOriginalBackup: true, writeSidecar: true }
  );
  const mp4After = fs.readFileSync(mp4Path);
  if (!mp4Before.equals(mp4After)) {
    throw new Error('Video binary must never be modified directly!');
  }
  const sidecar = await readSidecarXmp(mp4Path);
  if (sidecar.title !== 'Kyoto Vermilion Walk' || !sidecar.favorite || sidecar.rating !== 5) {
    throw new Error(`Video sidecar roundtrip failed: ${JSON.stringify(sidecar)}`);
  }

  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log('Lossless XMP + MP4/MOV moov parser + video .xmp sidecar verified!');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
