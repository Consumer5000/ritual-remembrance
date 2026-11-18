import { PhotoItem, ColorLabel, SupportedExtension, MediaType } from '../types/photo';

interface FolderTheme {
  folderName: string;
  folderPath: string;
  baseHues: number[];
  titles: string[];
  locations: { name: string; lat: number; lng: number }[];
  cameras: { make: string; model: string; lens: string }[];
  tags: string[];
  motif: 'kyoto' | 'nordic' | 'mojave' | 'amalfi' | 'cosmos' | 'studio';
}

const FOLDER_THEMES: FolderTheme[] = [
  {
    folderName: 'Kyoto Sanctuary & Torii',
    folderPath: 'C:\\Pictures\\Ritual Archive\\Kyoto Sanctuary & Torii',
    baseHues: [14, 28, 352, 42],
    titles: [
      'Fushimi Vermilion Corridor',
      'Arashiyama Mist Bamboo',
      'Kinkaku-ji Golden Reflection',
      'Philosopher Path Maple',
      'Gion Lantern Rain',
      'Ryoan-ji Zen Gravel',
      'Kiyomizu Cedar Terrace',
      'Nanzen-ji Aqueduct Arch',
    ],
    locations: [
      { name: 'Kyoto, Japan', lat: 35.0116, lng: 135.7681 },
      { name: 'Arashiyama, Japan', lat: 35.0094, lng: 135.667 },
    ],
    cameras: [
      { make: 'Leica', model: 'Leica M11', lens: 'Summilux-M 35mm f/1.4 ASPH' },
      { make: 'Fujifilm', model: 'GFX 100 II', lens: 'GF 55mm f/1.7 R WR' },
    ],
    tags: ['Japan', 'Kyoto', 'Architecture', 'Sanctuary', 'Autumn'],
    motif: 'kyoto',
  },
  {
    folderName: 'Nordic Fjords & Aurora',
    folderPath: 'C:\\Pictures\\Ritual Archive\\Nordic Fjords & Aurora',
    baseHues: [168, 192, 210, 145],
    titles: [
      'Lofoten Magnetite Spire',
      'Solar Substorm Over Tromsø',
      'Reynisfjara Basalt Columns',
      'Geiranger Silent Fjord',
      'Skógafoss Veil in Twilight',
      'Svalbard Glacial Cathedral',
      'Senja Granite Ridge',
      'Vestrahorn Mirror Tide',
    ],
    locations: [
      { name: 'Lofoten, Norway', lat: 68.2086, lng: 13.8825 },
      { name: 'Vik, Iceland', lat: 63.4186, lng: -19.006 },
    ],
    cameras: [
      { make: 'Sony', model: 'Alpha 1', lens: 'FE 14mm f/1.8 GM' },
      { make: 'Hasselblad', model: 'X2D 100C', lens: 'XCD 38V f/2.5' },
    ],
    tags: ['Nordic', 'Aurora', 'Fjord', 'Landscape', 'Winter'],
    motif: 'nordic',
  },
  {
    folderName: 'Mojave Brutalist Monoliths',
    folderPath: 'C:\\Pictures\\Ritual Archive\\Mojave Brutalist Monoliths',
    baseHues: [24, 36, 48, 18],
    titles: [
      'Concrete Horizon Pavilion',
      'Joshua Tree Solstice Shadow',
      'Alkali Salt Flats Mirage',
      'Travertine Sun Dial',
      'Dune Crest Geometry',
      'Ochre Canyon Aperture',
      'Cinder Cone Observatory',
      'Monolith at Golden Hour',
    ],
    locations: [
      { name: 'Mojave Desert, USA', lat: 35.011, lng: -115.4734 },
      { name: 'Death Valley, USA', lat: 36.5323, lng: -116.9325 },
    ],
    cameras: [
      { make: 'Hasselblad', model: 'X2D 100C', lens: 'XCD 55V f/2.5' },
      { make: 'Canon', model: 'EOS R5', lens: 'RF 28-70mm f/2L USM' },
    ],
    tags: ['Desert', 'Brutalism', 'Minimal', 'Monolith', 'Warm'],
    motif: 'mojave',
  },
  {
    folderName: 'Amalfi Coastal Film',
    folderPath: 'C:\\Pictures\\Ritual Archive\\Amalfi Coastal Film',
    baseHues: [200, 45, 185, 32],
    titles: [
      'Ravello Cliffside Pergola',
      'Tyrrhenian Cobalt Cove',
      'Positano Terracotta Steps',
      'Capri Faraglioni Dawn',
      'Lemon Grove Colonnade',
      'Atrani Piazza Dusk',
      'Sorrento Pier Kodachrome',
      'Villa Cimbrone Horizon',
    ],
    locations: [
      { name: 'Ravello, Italy', lat: 40.6489, lng: 14.6128 },
      { name: 'Positano, Italy', lat: 40.6281, lng: 14.485 },
    ],
    cameras: [
      { make: 'Leica', model: 'Leica MP (35mm Film)', lens: 'Summicron-M 50mm f/2' },
      { make: 'Contax', model: 'Contax G2', lens: 'Planar 45mm f/2' },
    ],
    tags: ['Italy', 'Coast', 'Film', 'Mediterranean', 'Summer'],
    motif: 'amalfi',
  },
  {
    folderName: 'Deep Field Observatory',
    folderPath: 'C:\\Pictures\\Ritual Archive\\Deep Field Observatory',
    baseHues: [262, 288, 228, 320],
    titles: [
      'Cygnus Hydrogen Veil',
      'Orion Molecular Cloud Core',
      'Andromeda Dust Lanes',
      'Carina Pillar Ionization',
      'Pleiades Merope Reflection',
      'Lagoon Nebula Emission',
      'Rosette Stellar Nursery',
      'Cassini Division Transit',
    ],
    locations: [
      { name: 'Atacama Desert, Chile', lat: -24.5, lng: -69.25 },
      { name: 'Mauna Kea, Hawaii', lat: 19.8207, lng: -155.4681 },
    ],
    cameras: [
      { make: 'ZWO', model: 'ASI6200MM Pro', lens: 'Takahashi FSQ-106EDX4' },
      { make: 'Nikon', model: 'Z8 Astromod', lens: 'NIKKOR Z 135mm f/1.8 S Plena' },
    ],
    tags: ['Astrophotography', 'Nebula', 'Cosmos', 'DeepSpace', 'Night'],
    motif: 'cosmos',
  },
  {
    folderName: 'Studio Portraits & Still Life',
    folderPath: 'C:\\Pictures\\Ritual Archive\\Studio Portraits & Still Life',
    baseHues: [38, 12, 120, 215],
    titles: [
      'Alabaster Vessel & Chiaroscuro',
      'Botanical Study No. 14',
      'Bronze Pendulum in Motion',
      'Linen Drapery & North Light',
      'Obsidian Mirror Still Life',
      'Ceramic Ikebana Silhouette',
      'Prism Caustics on Parchment',
      'Smoked Glass Decanter',
    ],
    locations: [
      { name: 'Copenhagen Studio', lat: 55.6761, lng: 12.5683 },
      { name: 'Zurich Atelier', lat: 47.3769, lng: 8.5417 },
    ],
    cameras: [
      { make: 'Phase One', model: 'IQ4 150MP', lens: 'Schneider Kreuznach 80mm LS' },
      { make: 'Leica', model: 'SL3', lens: 'APO-Summicron-SL 90mm f/2' },
    ],
    tags: ['Studio', 'StillLife', 'Minimal', 'Editorial', 'Sculpture'],
    motif: 'studio',
  },
];

function hslToHex(h: number, s: number, l: number): string {
  const sn = s / 100;
  const ln = l / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = ln - c / 2;
  let r = 0,
    g = 0,
    b = 0;
  if (h >= 0 && h < 60) {
    r = c;
    g = x;
  } else if (h >= 60 && h < 120) {
    r = x;
    g = c;
  } else if (h >= 120 && h < 180) {
    g = c;
    b = x;
  } else if (h >= 180 && h < 240) {
    g = x;
    b = c;
  } else if (h >= 240 && h < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  const toHex = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

const ASPECT_PRESETS: { w: number; h: number }[] = [
  { w: 4000, h: 2667 }, // 3:2 Landscape
  { w: 3840, h: 2160 }, // 16:9 Cinema
  { w: 3000, h: 4000 }, // 3:4 Portrait
  { w: 3200, h: 3200 }, // 1:1 Medium format square
  { w: 4500, h: 3000 }, // 3:2 Landscape
  { w: 2800, h: 3500 }, // 4:5 Editorial portrait
];

const COLOR_LABELS: ColorLabel[] = ['none', 'none', 'amber', 'emerald', 'azure', 'red', 'violet'];
const EXTENSIONS: SupportedExtension[] = [
  'jpg',
  'jpg',
  'jpg',
  'png',
  'webp',
  'gif',
  'jpg',
  'mp4',
  'mov',
];

/**
 * Generates 216 rich starter items (photos, animated GIFs, and motion reels)
 * spanning 2021-2026 across all 12 months, including "On This Day" matches and undated archival pieces.
 */
export function generateStarterLibrary(): PhotoItem[] {
  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const currentDay = now.getDate();

  const items: PhotoItem[] = [];
  const years = [2021, 2022, 2023, 2024, 2025, 2026];

  for (let i = 0; i < 216; i++) {
    const themeIdx = i % FOLDER_THEMES.length;
    const theme = FOLDER_THEMES[themeIdx];
    const titleBase = theme.titles[Math.floor(i / FOLDER_THEMES.length) % theme.titles.length];
    const editionNum = Math.floor(i / (FOLDER_THEMES.length * theme.titles.length)) + 1;
    const title = editionNum > 1 ? `${titleBase} · Series ${editionNum}` : titleBase;

    const ext = EXTENSIONS[i % EXTENSIONS.length];
    const mediaType: MediaType = ext === 'mp4' || ext === 'mov' ? 'video' : 'image';
    const isAnimatedGif = ext === 'gif';
    const durationSec = mediaType === 'video' ? 8 + ((i * 7) % 34) : undefined;
    const paddedIndex = String(i + 1).padStart(4, '0');
    const fileName = `RR_${paddedIndex}_${titleBase.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 18)}.${ext}`;
    const filePath = `${theme.folderPath}\\${fileName}`;

    const dim = mediaType === 'video' ? { w: 3840, h: 2160 } : ASPECT_PRESETS[i % ASPECT_PRESETS.length];
    const baseHue = theme.baseHues[i % theme.baseHues.length];
    const hue = (baseHue + ((i * 17) % 36) - 18 + 360) % 360;
    const sat = 46 + ((i * 13) % 44);
    const light = 32 + ((i * 19) % 42);
    const dominantHex = hslToHex(hue, sat, light);
    const secondaryHue = (hue + 42 + (i % 60)) % 360;
    const secondaryHex = hslToHex(secondaryHue, Math.max(30, sat - 12), Math.min(82, light + 18));

    const isUndated = i >= 210;
    const isOnThisDayItem = !isUndated && i < 10;

    let year: number | null = null;
    let month: number | null = null;
    let day: number | null = null;
    let dateTaken = '';

    if (!isUndated) {
      if (isOnThisDayItem) {
        year = 2021 + (i % 5);
        month = currentMonth;
        day = currentDay;
      } else {
        year = years[i % years.length];
        month = ((i * 5 + Math.floor(i / 6)) % 12) + 1;
        day = ((i * 7) % 27) + 1;
      }
      const hour = (6 + (i * 3) % 16).toString().padStart(2, '0');
      const min = ((i * 11) % 60).toString().padStart(2, '0');
      const mStr = String(month).padStart(2, '0');
      const dStr = String(day).padStart(2, '0');
      dateTaken = `${year}-${mStr}-${dStr}T${hour}:${min}:00.000Z`;
    }

    const cam = theme.cameras[i % theme.cameras.length];
    const loc = theme.locations[i % theme.locations.length];
    const favorite = i % 5 === 0 || isOnThisDayItem;
    const rating = favorite ? 5 : (i % 4) + 2;
    const colorLabel = COLOR_LABELS[i % COLOR_LABELS.length];

    const itemTags = [...theme.tags];
    if (isOnThisDayItem) itemTags.push('OnThisDay');
    if (isAnimatedGif) itemTags.push('Animated');
    if (mediaType === 'video') itemTags.push('MotionReel');

    items.push({
      id: `demo-photo-${paddedIndex}`,
      fileName,
      filePath,
      folderName: theme.folderName,
      folderPath: theme.folderPath,
      extension: ext,
      fileSizeBytes: mediaType === 'video' ? 18_000_000 + ((i * 1_100_000) % 45_000_000) : 2_400_000 + ((i * 317_400) % 14_800_000),
      width: dim.w,
      height: dim.h,
      aspectRatio: Number((dim.w / dim.h).toFixed(4)),
      dateTaken,
      year,
      month,
      day,
      isOnThisDay: isOnThisDayItem,
      title,
      description: `${title} captured in ${loc.name} on ${cam.model} (${cam.lens}).`,
      favorite,
      rating,
      colorLabel,
      tags: itemTags,
      dominantHex,
      secondaryHex,
      dominantHsl: { h: hue, s: sat, l: light },
      exif: {
        cameraMake: cam.make,
        cameraModel: cam.model,
        lensModel: cam.lens,
        iso: [64, 100, 160, 400, 800, 1600][i % 6],
        aperture: ['f/1.4', 'f/1.8', 'f/2.0', 'f/2.8', 'f/4.0', 'f/5.6'][i % 6],
        shutterSpeed: mediaType === 'video' ? '24fps · 180°' : ['1/1000s', '1/500s', '1/250s', '1/125s', '1/60s', '2.5s'][i % 6],
        focalLength: ['14mm', '24mm', '35mm', '50mm', '80mm', '135mm'][i % 6],
        gpsLat: Number((loc.lat + ((i % 9) - 4) * 0.012).toFixed(4)),
        gpsLng: Number((loc.lng + ((i % 7) - 3) * 0.015).toFixed(4)),
        locationName: loc.name,
      },
      isAnimatedGif,
      isDemo: true,
      mediaType,
      durationSec,
      hasAudio: false,
    });
  }

  return items;
}
