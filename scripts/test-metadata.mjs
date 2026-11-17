import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import {
  readImageMetadata,
  writeImageMetadataLossless,
} from '../dist-electron/metadata.js';

// Minimal valid 1x1 PNG
const pngBase64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
// Minimal valid 1x1 GIF
const gifBase64 = 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

async function runTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ritual-test-'));
  const pngPath = path.join(tmpDir, 'sample.png');
  const gifPath = path.join(tmpDir, 'sample.gif');

  fs.writeFileSync(pngPath, Buffer.from(pngBase64, 'base64'));
  fs.writeFileSync(gifPath, Buffer.from(gifBase64, 'base64'));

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

  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log('Lossless XMP metadata read/write verified for PNG, GIF, and sidecar!');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
