import {
  BillboardMode,
  MazeSubMode,
  PhotoItem,
  RoomDescriptor,
  SpaceClusterMode,
  WorldId,
  WorldPlacement,
} from '../types/photo';
import { FolderTree } from './folderTree';

export interface WallSegment3D {
  id: string;
  start: [number, number]; // [x, z]
  end: [number, number]; // [x, z]
  height: number;
  baseY?: number;
  thickness: number;
  colorHex: string;
  accentHex?: string;
  isExterior?: boolean;
  isRoof?: boolean;
}

export interface SignLabel3D {
  id: string;
  text: string;
  subtext?: string;
  position: [number, number, number];
  rotationY: number;
  scale: number;
  accentHex: string;
}

export interface PortalDescriptor3D {
  position: [number, number, number];
  title: string;
  subtitle: string;
  photoIds: string[];
}

export interface DoorwayDescriptor {
  id: string;
  targetNodeId: string;
  label: string;
  sublabel: string;
  position: [number, number, number];
  rotationY: number;
  width: number;
  height: number;
  previewPhotoIds: string[];
  accentHex: string;
  isBack?: boolean;
  isVirtual?: boolean;
}

export interface BuiltWorldLayout {
  worldId: WorldId;
  spawnPosition: [number, number, number];
  spawnLookAt: [number, number, number];
  placements: WorldPlacement[];
  rooms: RoomDescriptor[];
  walls: WallSegment3D[];
  signs: SignLabel3D[];
  onThisDayPortal: PortalDescriptor3D;
  doorways?: DoorwayDescriptor[];
  spawnKey?: string;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function computeAverageColor(photos: PhotoItem[]): string {
  if (photos.length === 0) return '#d4a359';
  let r = 0,
    g = 0,
    b = 0;
  for (const p of photos) {
    const hex = p.dominantHex.replace('#', '');
    if (hex.length === 6) {
      r += parseInt(hex.slice(0, 2), 16);
      g += parseInt(hex.slice(2, 4), 16);
      b += parseInt(hex.slice(4, 6), 16);
    }
  }
  const n = photos.length;
  const toH = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v / n)))
      .toString(16)
      .padStart(2, '0');
  return `#${toH(r)}${toH(g)}${toH(b)}`;
}

function getPhotoScale(photo: PhotoItem, baseHeight = 1.65): [number, number] {
  const aspect = Math.max(0.55, Math.min(2.2, photo.aspectRatio || 1.4));
  const w = Number((baseHeight * aspect).toFixed(2));
  const h = Number(baseHeight.toFixed(2));
  return [w, h];
}

function resolveBillboardFlag(
  defaultIsBillboard: boolean,
  mode: BillboardMode
): boolean {
  if (mode === 'always-billboard') return true;
  if (mode === 'always-flat') return false;
  return defaultIsBillboard;
}

/**
 * Builds the "On This Day" Entrance Shrine placements shared/adapted per world
 */
function getOnThisDayPhotos(photos: PhotoItem[]): PhotoItem[] {
  const exact = photos.filter((p) => p.isOnThisDay);
  if (exact.length > 0) return exact.slice(0, 12);
  // If user's custom folder has no exact date match for today, highlight top favorites
  const favs = photos.filter((p) => p.favorite);
  if (favs.length > 0) return favs.slice(0, 8);
  return photos.slice(0, 8);
}

/**
 * WORLD 1: THE SANCTUARY GALLERY (Art Gallery by Folder + On This Day Rotunda)
 */
export function buildGalleryWorld(
  photos: PhotoItem[],
  billboardMode: BillboardMode
): BuiltWorldLayout {
  const placements: WorldPlacement[] = [];
  const rooms: RoomDescriptor[] = [];
  const walls: WallSegment3D[] = [];
  const signs: SignLabel3D[] = [];

  const otdPhotos = getOnThisDayPhotos(photos);
  const otdAccent = computeAverageColor(otdPhotos);

  // 1. Entrance Rotunda / "On This Day" Sanctuary at (0, 0, 0)
  rooms.push({
    id: 'rotunda-on-this-day',
    title: 'On This Day Rotunda',
    subtitle: `${otdPhotos.length} Temporal Echoes`,
    bounds: { minX: -12, maxX: 12, minZ: -10, maxZ: 12, centerY: 0 },
    spawnPoint: [0, 1.7, 8],
    accentHex: otdAccent,
    photoCount: otdPhotos.length,
  });

  // Rotunda perimeter walls with north opening (z = -10) leading to Main Promenade
  walls.push(
    { id: 'rot-w-left', start: [-12, 12], end: [-12, -10], height: 4.6, thickness: 0.35, colorHex: '#171920', accentHex: otdAccent },
    { id: 'rot-w-right', start: [12, 12], end: [12, -10], height: 4.6, thickness: 0.35, colorHex: '#171920', accentHex: otdAccent },
    { id: 'rot-w-south', start: [-12, 12], end: [12, 12], height: 4.6, thickness: 0.35, colorHex: '#171920', accentHex: otdAccent },
    { id: 'rot-w-nw', start: [-12, -10], end: [-3.5, -10], height: 4.6, thickness: 0.35, colorHex: '#171920', accentHex: otdAccent },
    { id: 'rot-w-ne', start: [3.5, -10], end: [12, -10], height: 4.6, thickness: 0.35, colorHex: '#171920', accentHex: otdAccent }
  );

  signs.push({
    id: 'sign-rotunda',
    text: 'ON THIS DAY SANCTUARY',
    subtext: 'MEMORIES ACROSS YEARS · WALK NORTH FOR COLLECTION WINGS',
    position: [0, 3.6, -9.7],
    rotationY: 0,
    scale: 1,
    accentHex: otdAccent,
  });

  // Hang "On This Day" photos along the Left and Right walls of the Rotunda
  otdPhotos.forEach((p, idx) => {
    const isLeft = idx % 2 === 0;
    const slot = Math.floor(idx / 2);
    const zPos = 8 - slot * 3.4;
    const xPos = isLeft ? -11.65 : 11.65;
    const rotY = isLeft ? Math.PI / 2 : -Math.PI / 2;
    placements.push({
      photoId: p.id,
      position: [xPos, 2.05, zPos],
      rotation: [0, rotY, 0],
      scale: getPhotoScale(p, 1.75),
      isBillboard: resolveBillboardFlag(false, billboardMode),
      roomLabel: 'On This Day Rotunda',
      accentColor: otdAccent,
    });
  });

  // Group all photos by folderName
  const folderMap = new Map<string, PhotoItem[]>();
  for (const p of photos) {
    const list = folderMap.get(p.folderName) || [];
    list.push(p);
    folderMap.set(p.folderName, list);
  }

  const folderEntries = Array.from(folderMap.entries());
  const spacingBetweenWings = 16;

  folderEntries.forEach(([folderName, folderPhotos], wingIdx) => {
    const sorted = [...folderPhotos].sort((a, b) =>
      (a.dateTaken || '').localeCompare(b.dateTaken || '')
    );
    const accent = computeAverageColor(sorted);
    const isLeftWing = wingIdx % 2 === 0;
    const rowIdx = Math.floor(wingIdx / 2);
    const centerZ = -18 - rowIdx * spacingBetweenWings;

    // Wing room dimensions grow dynamically with photo count
    const photosPerSide = Math.max(3, Math.ceil(sorted.length / 2));
    const roomLength = Math.max(14, photosPerSide * 3.5 + 4);
    const roomHalfDepth = 6.2;

    const minX = isLeftWing ? -4 - roomLength : 4;
    const maxX = isLeftWing ? -4 : 4 + roomLength;
    const minZ = centerZ - roomHalfDepth;
    const maxZ = centerZ + roomHalfDepth;

    const roomId = `gallery-wing-${wingIdx}`;
    rooms.push({
      id: roomId,
      title: folderName,
      subtitle: `${sorted.length} Works`,
      bounds: { minX, maxX, minZ, maxZ, centerY: 0 },
      spawnPoint: [isLeftWing ? -10 : 10, 1.7, centerZ],
      accentHex: accent,
      photoCount: sorted.length,
    });

    // Corridor segments along x = -4 and x = +4
    walls.push(
      // North & South long gallery walls of this wing
      {
        id: `${roomId}-north`,
        start: [minX, minZ],
        end: [maxX, minZ],
        height: 4.6,
        thickness: 0.3,
        colorHex: '#151821',
        accentHex: accent,
      },
      {
        id: `${roomId}-south`,
        start: [minX, maxZ],
        end: [maxX, maxZ],
        height: 4.6,
        thickness: 0.3,
        colorHex: '#151821',
        accentHex: accent,
      },
      // Far end wall of the wing
      {
        id: `${roomId}-end`,
        start: [isLeftWing ? minX : maxX, minZ],
        end: [isLeftWing ? minX : maxX, maxZ],
        height: 4.6,
        thickness: 0.3,
        colorHex: '#151821',
        accentHex: accent,
      }
    );

    // Wing portal sign at entrance from central promenade
    signs.push({
      id: `sign-${roomId}`,
      text: folderName.toUpperCase(),
      subtext: `${sorted.length} PHOTOGRAPHS · ROOM ${wingIdx + 1}`,
      position: [isLeftWing ? -4.2 : 4.2, 3.55, centerZ],
      rotationY: isLeftWing ? Math.PI / 2 : -Math.PI / 2,
      scale: 0.9,
      accentHex: accent,
    });

    // Hang photos on North wall (z = minZ + 0.25), South wall (z = maxZ - 0.25), and central divider if needed
    sorted.forEach((photo, idx) => {
      const onNorth = idx % 2 === 0;
      const slot = Math.floor(idx / 2);
      const xOffset = 3.2 + slot * 3.4;
      const xPos = isLeftWing ? -4 - xOffset : 4 + xOffset;
      const zPos = onNorth ? minZ + 0.25 : maxZ - 0.25;
      const rotY = onNorth ? 0 : Math.PI;

      placements.push({
        photoId: photo.id,
        position: [xPos, 2.05, zPos],
        rotation: [0, rotY, 0],
        scale: getPhotoScale(photo, 1.7),
        isBillboard: resolveBillboardFlag(false, billboardMode),
        roomLabel: folderName,
        accentColor: accent,
      });
    });
  });

  // Close the north end of the Grand Promenade
  const totalRows = Math.max(1, Math.ceil(folderEntries.length / 2));
  const farNorthZ = -18 - (totalRows - 1) * spacingBetweenWings - 7;
  walls.push({
    id: 'promenade-north-cap',
    start: [-4, farNorthZ],
    end: [4, farNorthZ],
    height: 4.6,
    thickness: 0.35,
    colorHex: '#171920',
    accentHex: '#d4a359',
  });

  return {
    worldId: 'gallery',
    spawnPosition: [0, 1.7, 8.5],
    spawnLookAt: [0, 1.8, -5],
    placements,
    rooms,
    walls,
    signs,
    onThisDayPortal: {
      position: [0, 0, 2],
      title: 'On This Day Rotunda',
      subtitle: `${otdPhotos.length} memories aligned with today`,
      photoIds: otdPhotos.map((p) => p.id),
    },
  };
}

/**
 * WORLD 2: AETHER EXPANSE (Space Flight + 3D Billboards + Color/Vibe Clustering)
 */
export function buildSpaceWorld(
  photos: PhotoItem[],
  clusterMode: SpaceClusterMode,
  billboardMode: BillboardMode
): BuiltWorldLayout {
  const placements: WorldPlacement[] = [];
  const rooms: RoomDescriptor[] = [];
  const signs: SignLabel3D[] = [];
  const otdPhotos = getOnThisDayPhotos(photos);

  // Central "On This Day" Constellation Ring at (0, 3, -10)
  signs.push({
    id: 'space-otd-ring',
    text: 'ON THIS DAY CONSTELLATION',
    subtext: `MODE: ${clusterMode.toUpperCase().replace('-', ' ')} · FLY WITH WASD + SPACE/CTRL`,
    position: [0, 6.2, -10],
    rotationY: 0,
    scale: 1.1,
    accentHex: '#f0b865',
  });

  if (clusterMode === 'color-vibe') {
    // FEATURE #5: 3D Color / Vibe Spectrum!
    // Angle = Hue (0..360 deg), Radius = Saturation (18..58m), Y = Luminance/Warmth (-16..+24m)
    const colorRegions = [
      { name: 'Crimson & Ember Spectrum', deg: 15, hex: '#e05a47' },
      { name: 'Solar Amber & Ochre', deg: 45, hex: '#e8a84b' },
      { name: 'Verdant Emerald Nebula', deg: 135, hex: '#48b885' },
      { name: 'Glacial Cyan & Fjord', deg: 195, hex: '#4ca8e0' },
      { name: 'Ultraviolet Deep Field', deg: 275, hex: '#9b6be8' },
    ];

    for (const reg of colorRegions) {
      const rad = (reg.deg * Math.PI) / 180;
      const rx = Math.cos(rad) * 34;
      const rz = Math.sin(rad) * 34;
      rooms.push({
        id: `space-color-${reg.deg}`,
        title: reg.name,
        subtitle: `Hue ~${reg.deg}°`,
        bounds: { minX: rx - 10, maxX: rx + 10, minZ: rz - 10, maxZ: rz + 10, centerY: 4 },
        spawnPoint: [rx * 0.75, 4, rz * 0.75],
        accentHex: reg.hex,
        photoCount: Math.round(photos.length / 5),
      });
      signs.push({
        id: `sign-color-${reg.deg}`,
        text: reg.name.toUpperCase(),
        subtext: `3D CHROMATIC CLUSTER · HUE ${reg.deg}°`,
        position: [rx, 11, rz],
        rotationY: -rad + Math.PI / 2,
        scale: 1.15,
        accentHex: reg.hex,
      });
    }

    photos.forEach((photo, idx) => {
      const { h, s, l } = photo.dominantHsl;
      const angle = (h * Math.PI) / 180 + (idx % 7) * 0.035;
      const radius = 16 + (s / 100) * 36 + (idx % 5) * 1.4;
      const y = ((l - 50) / 50) * 18 + 3 + Math.sin(idx * 1.7) * 1.6;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;

      placements.push({
        photoId: photo.id,
        position: [x, y, z],
        rotation: [0, 0, 0],
        scale: getPhotoScale(photo, 2.1),
        isBillboard: resolveBillboardFlag(true, billboardMode),
        roomLabel: `Hue ${h}° · Light ${l}%`,
        accentColor: photo.dominantHex,
      });
    });
  } else if (clusterMode === 'folder-galaxies') {
    const folderMap = new Map<string, PhotoItem[]>();
    for (const p of photos) {
      const arr = folderMap.get(p.folderName) || [];
      arr.push(p);
      folderMap.set(p.folderName, arr);
    }
    const entries = Array.from(folderMap.entries());
    entries.forEach(([folderName, list], gIdx) => {
      const galaxyAngle = (gIdx / Math.max(1, entries.length)) * Math.PI * 2;
      const galaxyDist = entries.length === 1 ? 0 : 38;
      const gx = Math.cos(galaxyAngle) * galaxyDist;
      const gz = Math.sin(galaxyAngle) * galaxyDist - 12;
      const gy = ((gIdx % 3) - 1) * 8 + 4;
      const accent = computeAverageColor(list);

      rooms.push({
        id: `galaxy-${gIdx}`,
        title: `${folderName} Galaxy`,
        subtitle: `${list.length} Stars`,
        bounds: { minX: gx - 16, maxX: gx + 16, minZ: gz - 16, maxZ: gz + 16, centerY: gy },
        spawnPoint: [gx, gy + 2, gz + 16],
        accentHex: accent,
        photoCount: list.length,
      });

      signs.push({
        id: `sign-galaxy-${gIdx}`,
        text: folderName.toUpperCase(),
        subtext: `${list.length} MEMORIES IN GALAXY CLUSTER`,
        position: [gx, gy + 8.5, gz],
        rotationY: 0,
        scale: 1.2,
        accentHex: accent,
      });

      list.forEach((p, idx) => {
        const armAngle = idx * 0.65;
        const armRadius = 4 + Math.sqrt(idx) * 2.8;
        const px = gx + Math.cos(armAngle) * armRadius;
        const pz = gz + Math.sin(armAngle) * armRadius;
        const py = gy + Math.sin(idx * 0.9) * 3.2;

        placements.push({
          photoId: p.id,
          position: [px, py, pz],
          rotation: [0, 0, 0],
          scale: getPhotoScale(p, 2.05),
          isBillboard: resolveBillboardFlag(true, billboardMode),
          roomLabel: folderName,
          accentColor: p.dominantHex,
        });
      });
    });
  } else if (clusterMode === 'chrono-spiral') {
    const sorted = [...photos].sort((a, b) =>
      (a.dateTaken || '9999').localeCompare(b.dateTaken || '9999')
    );
    sorted.forEach((p, idx) => {
      const t = idx * 0.36;
      const radius = 14 + (idx / Math.max(1, sorted.length)) * 18;
      const x = Math.cos(t) * radius;
      const y = 2 + idx * 0.22;
      const z = Math.sin(t) * radius - 14;
      placements.push({
        photoId: p.id,
        position: [x, y, z],
        rotation: [0, 0, 0],
        scale: getPhotoScale(p, 2.0),
        isBillboard: resolveBillboardFlag(true, billboardMode),
        roomLabel: p.year ? `${p.year}` : 'Undated',
        accentColor: p.dominantHex,
      });
    });
  } else {
    // Deep Scatter (Fibonacci golden sphere distribution)
    const n = photos.length;
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    photos.forEach((p, idx) => {
      const layerRadius = 18 + (idx % 7) * 7.5;
      const yNorm = 1 - (idx / Math.max(1, n - 1)) * 2;
      const rAtY = Math.sqrt(Math.max(0, 1 - yNorm * yNorm));
      const theta = goldenAngle * idx;
      const x = Math.cos(theta) * rAtY * layerRadius;
      const y = yNorm * layerRadius * 0.55 + 6;
      const z = Math.sin(theta) * rAtY * layerRadius - 15;
      placements.push({
        photoId: p.id,
        position: [x, y, z],
        rotation: [0, 0, 0],
        scale: getPhotoScale(p, 2.1),
        isBillboard: resolveBillboardFlag(true, billboardMode),
        roomLabel: p.folderName,
        accentColor: p.dominantHex,
      });
    });
  }

  return {
    worldId: 'space',
    spawnPosition: [0, 4, 18],
    spawnLookAt: [0, 4, -10],
    placements,
    rooms,
    walls: [],
    signs,
    onThisDayPortal: {
      position: [0, 2, -10],
      title: 'On This Day Star Ring',
      subtitle: `${otdPhotos.length} orbital memories from this day`,
      photoIds: otdPhotos.map((p) => p.id),
    },
  };
}

/**
 * WORLD 3: TIMELINE TOWN
 * A field with Houses by Year and Rooms by Month, organized on walls by Date.
 * Outdoors features Year signs and floating Billboard previews; indoors features flat framed photos sorted chronologically.
 */
export function buildTimelineTownWorld(
  photos: PhotoItem[],
  billboardMode: BillboardMode
): BuiltWorldLayout {
  const placements: WorldPlacement[] = [];
  const rooms: RoomDescriptor[] = [];
  const walls: WallSegment3D[] = [];
  const signs: SignLabel3D[] = [];

  const otdPhotos = getOnThisDayPhotos(photos);

  // Town Square "On This Day" Obelisk at (0, 0, 14)
  rooms.push({
    id: 'town-square-otd',
    title: 'Town Square · On This Day',
    subtitle: `${otdPhotos.length} Memories From Today`,
    bounds: { minX: -10, maxX: 10, minZ: 6, maxZ: 22, centerY: 0 },
    spawnPoint: [0, 1.7, 18],
    accentHex: '#e2a952',
    photoCount: otdPhotos.length,
  });

  signs.push({
    id: 'town-welcome-sign',
    text: 'TIMELINE TOWN · HOUSES BY YEAR',
    subtext: 'ENTER ANY YEAR PAVILION TO BROWSE MONTH ROOMS CHRONOLOGICALLY',
    position: [0, 3.8, 10],
    rotationY: 0,
    scale: 1.05,
    accentHex: '#e2a952',
  });

  // Outdoor "On This Day" Billboards around the Town Square Obelisk
  otdPhotos.slice(0, 6).forEach((p, idx) => {
    const angle = (idx / 6) * Math.PI * 2;
    const bx = Math.cos(angle) * 6.2;
    const bz = 14 + Math.sin(angle) * 4.5;
    placements.push({
      photoId: p.id,
      position: [bx, 2.1, bz],
      rotation: [0, 0, 0],
      scale: getPhotoScale(p, 1.65),
      isBillboard: resolveBillboardFlag(true, billboardMode),
      roomLabel: 'Town Square · On This Day',
      accentColor: '#e2a952',
    });
  });

  // Group photos by Year (plus 'undated' for the Shed)
  const yearGroups = new Map<number | 'undated', PhotoItem[]>();
  for (const p of photos) {
    const key = p.year !== null ? p.year : 'undated';
    const arr = yearGroups.get(key) || [];
    arr.push(p);
    yearGroups.set(key, arr);
  }

  const sortedYears = Array.from(yearGroups.keys()).sort((a, b) => {
    if (a === 'undated') return 1;
    if (b === 'undated') return -1;
    return b - a; // Newest years closest to town entrance
  });

  const houseZStep = 34;

  sortedYears.forEach((yearKey, houseIdx) => {
    const yearPhotos = yearGroups.get(yearKey) || [];
    const accent = computeAverageColor(yearPhotos);
    const isLeftHouse = houseIdx % 2 === 0;
    const pairRow = Math.floor(houseIdx / 2);
    const houseCenterZ = -10 - pairRow * houseZStep;

    const houseTitle =
      yearKey === 'undated' ? 'The Undated Studio (Shed)' : `${yearKey} Residence`;

    // Outdoor Billboard Previews in front garden of each Year House (always facing you outdoors!)
    const gardenHighlights = yearPhotos.slice(0, 3);
    gardenHighlights.forEach((hp, hIdx) => {
      const gx = isLeftHouse ? -7.5 : 7.5;
      const gz = houseCenterZ + (hIdx - 1) * 3.8;
      placements.push({
        photoId: hp.id,
        position: [gx, 2.15, gz],
        rotation: [0, 0, 0],
        scale: getPhotoScale(hp, 1.6),
        isBillboard: resolveBillboardFlag(true, billboardMode),
        roomLabel: `${houseTitle} · Front Garden`,
        yearHouse: yearKey,
        accentColor: accent,
      });
    });

    // Group this year's photos by Month (1..12)
    const monthGroups = new Map<number, PhotoItem[]>();
    if (yearKey === 'undated') {
      monthGroups.set(1, yearPhotos);
    } else {
      for (const p of yearPhotos) {
        const m = p.month || 1;
        const list = monthGroups.get(m) || [];
        list.push(p);
        monthGroups.set(m, list);
      }
    }

    const activeMonths = Array.from(monthGroups.keys()).sort((a, b) => a - b);
    const numMonthPairs = Math.max(1, Math.ceil(activeMonths.length / 2));
    const hallSegmentWidth = 8.5;
    const totalHouseWidth = numMonthPairs * hallSegmentWidth + 6;

    const houseMinX = isLeftHouse ? -12 - totalHouseWidth : 12;
    const houseMaxX = isLeftHouse ? -12 : 12 + totalHouseWidth;
    const houseMinZ = houseCenterZ - 12.5;
    const houseMaxZ = houseCenterZ + 12.5;

    // Register the Year House overview room
    rooms.push({
      id: `year-house-${yearKey}`,
      title: houseTitle,
      subtitle:
        yearKey === 'undated'
          ? `${yearPhotos.length} Archival Unindexed Works`
          : `${yearPhotos.length} Photos across ${activeMonths.length} Month Rooms`,
      bounds: {
        minX: houseMinX,
        maxX: houseMaxX,
        minZ: houseMinZ,
        maxZ: houseMaxZ,
        centerY: 0,
      },
      spawnPoint: [isLeftHouse ? -14.5 : 14.5, 1.7, houseCenterZ],
      accentHex: accent,
      photoCount: yearPhotos.length,
      year: yearKey,
    });

    // House Exterior Façade Sign facing the Central Town Path
    signs.push({
      id: `sign-house-${yearKey}`,
      text: yearKey === 'undated' ? 'UNDATED SHED' : `YEAR ${yearKey}`,
      subtext:
        yearKey === 'undated'
          ? `${yearPhotos.length} ARCHIVAL PHOTOS`
          : `${activeMonths.length} MONTH ROOMS · ${yearPhotos.length} PHOTOS`,
      position: [isLeftHouse ? -11.7 : 11.7, 4.1, houseCenterZ],
      rotationY: isLeftHouse ? Math.PI / 2 : -Math.PI / 2,
      scale: 1.25,
      accentHex: accent,
    });

    // House exterior perimeter walls (with front doorway opening at houseCenterZ +/- 2.2)
    const frontX = isLeftHouse ? -12 : 12;
    const backX = isLeftHouse ? houseMinX : houseMaxX;

    walls.push(
      // Front façade left & right of doorway
      {
        id: `house-${yearKey}-front-n`,
        start: [frontX, houseMinZ],
        end: [frontX, houseCenterZ - 2.2],
        height: 4.5,
        thickness: 0.35,
        colorHex: '#1b1f2a',
        accentHex: accent,
        isExterior: true,
      },
      {
        id: `house-${yearKey}-front-s`,
        start: [frontX, houseCenterZ + 2.2],
        end: [frontX, houseMaxZ],
        height: 4.5,
        thickness: 0.35,
        colorHex: '#1b1f2a',
        accentHex: accent,
        isExterior: true,
      },
      // Back wall of house
      {
        id: `house-${yearKey}-back`,
        start: [backX, houseMinZ],
        end: [backX, houseMaxZ],
        height: 4.5,
        thickness: 0.35,
        colorHex: '#1b1f2a',
        accentHex: accent,
        isExterior: true,
      },
      // North & South outer walls of house
      {
        id: `house-${yearKey}-north`,
        start: [houseMinX, houseMinZ],
        end: [houseMaxX, houseMinZ],
        height: 4.5,
        thickness: 0.35,
        colorHex: '#1b1f2a',
        accentHex: accent,
        isExterior: true,
      },
      {
        id: `house-${yearKey}-south`,
        start: [houseMinX, houseMaxZ],
        end: [houseMaxX, houseMaxZ],
        height: 4.5,
        thickness: 0.35,
        colorHex: '#1b1f2a',
        accentHex: accent,
        isExterior: true,
      }
    );

    // Build individual Month Rooms inside this Year House!
    activeMonths.forEach((monthNum, mIdx) => {
      const mPhotos = [...(monthGroups.get(monthNum) || [])].sort((a, b) =>
        (a.dateTaken || '').localeCompare(b.dateTaken || '')
      );
      const isNorthRoom = mIdx % 2 === 0;
      const colIdx = Math.floor(mIdx / 2);

      // Room X span along the house's central hall
      const rStartOffset = 2 + colIdx * hallSegmentWidth;
      const rEndOffset = rStartOffset + hallSegmentWidth;

      const rMinX = isLeftHouse ? -12 - rEndOffset : 12 + rStartOffset;
      const rMaxX = isLeftHouse ? -12 - rStartOffset : 12 + rEndOffset;
      const rCenterX = (rMinX + rMaxX) * 0.5;

      // Central hallway inside house is [houseCenterZ - 2.2, houseCenterZ + 2.2]
      const rMinZ = isNorthRoom ? houseMinZ : houseCenterZ + 2.2;
      const rMaxZ = isNorthRoom ? houseCenterZ - 2.2 : houseMaxZ;
      const doorwayZ = isNorthRoom ? houseCenterZ - 2.2 : houseCenterZ + 2.2;

      const monthLabel =
        yearKey === 'undated'
          ? 'Undated Collection'
          : `${MONTH_NAMES[(monthNum - 1) % 12]} ${yearKey}`;
      const roomAccent = computeAverageColor(mPhotos);

      // Interior dividing walls for this Month Room
      walls.push(
        // Divider wall separating month rooms along X
        {
          id: `house-${yearKey}-m-${monthNum}-div`,
          start: [isLeftHouse ? rMinX : rMaxX, rMinZ],
          end: [isLeftHouse ? rMinX : rMaxX, rMaxZ],
          height: 4.2,
          thickness: 0.22,
          colorHex: '#161922',
          accentHex: roomAccent,
        },
        // Hallway partition wall with open doorway in center
        {
          id: `house-${yearKey}-m-${monthNum}-doorL`,
          start: [rMinX, doorwayZ],
          end: [rCenterX - 1.3, doorwayZ],
          height: 4.2,
          thickness: 0.22,
          colorHex: '#161922',
          accentHex: roomAccent,
        },
        {
          id: `house-${yearKey}-m-${monthNum}-doorR`,
          start: [rCenterX + 1.3, doorwayZ],
          end: [rMaxX, doorwayZ],
          height: 4.2,
          thickness: 0.22,
          colorHex: '#161922',
          accentHex: roomAccent,
        }
      );

      // Month Plaque above room doorway
      signs.push({
        id: `sign-${yearKey}-m-${monthNum}`,
        text:
          yearKey === 'undated'
            ? 'UNDATED ARCHIVE'
            : MONTH_NAMES[(monthNum - 1) % 12].toUpperCase(),
        subtext: `${mPhotos.length} PHOTOS · ORDERED BY DATE`,
        position: [rCenterX, 3.25, doorwayZ],
        rotationY: isNorthRoom ? 0 : Math.PI,
        scale: 0.68,
        accentHex: roomAccent,
      });

      // Place photos chronologically around the 3 interior walls of the Month Room (Left wall, Far wall, Right wall, plus central alcove if > 9 photos)
      mPhotos.forEach((photo, pIdx) => {
        const wallCycle = pIdx % 3;
        const tier = Math.floor(pIdx / 3);
        const zDepth = isNorthRoom
          ? doorwayZ - 2.0 - (tier % 3) * 2.6
          : doorwayZ + 2.0 + (tier % 3) * 2.6;

        let px = rCenterX;
        let pz = zDepth;
        let rotY = 0;

        if (wallCycle === 0) {
          // Left wall of month room
          px = rMinX + 0.25;
          pz = zDepth;
          rotY = Math.PI / 2;
        } else if (wallCycle === 1) {
          // Far back wall of month room
          const backSlots = [-2.4, 0, 2.4];
          px = rCenterX + backSlots[tier % 3];
          pz = isNorthRoom ? rMinZ + 0.28 : rMaxZ - 0.28;
          rotY = isNorthRoom ? 0 : Math.PI;
        } else {
          // Right wall of month room
          px = rMaxX - 0.25;
          pz = zDepth;
          rotY = -Math.PI / 2;
        }

        placements.push({
          photoId: photo.id,
          position: [px, 2.0, pz],
          rotation: [0, rotY, 0],
          scale: getPhotoScale(photo, 1.48),
          isBillboard: resolveBillboardFlag(false, billboardMode),
          roomLabel: monthLabel,
          yearHouse: yearKey,
          monthRoom: monthNum,
          accentColor: roomAccent,
        });
      });
    });
  });

  return {
    worldId: 'timeline',
    spawnPosition: [0, 1.7, 20],
    spawnLookAt: [0, 1.8, -10],
    placements,
    rooms,
    walls,
    signs,
    onThisDayPortal: {
      position: [0, 0, 14],
      title: 'Town Square · On This Day Obelisk',
      subtitle: `${otdPhotos.length} memories from today across the years`,
      photoIds: otdPhotos.map((p) => p.id),
    },
  };
}

/**
 * WORLD 4: THE LABYRINTH & ENDLESS HALLWAY
 * Supports both a deterministic Grid Maze (with floor breadcrumb trail) and an Endless Chronological Corridor.
 */
export function buildMazeWorld(
  photos: PhotoItem[],
  subMode: MazeSubMode,
  billboardMode: BillboardMode
): BuiltWorldLayout {
  const placements: WorldPlacement[] = [];
  const rooms: RoomDescriptor[] = [];
  const walls: WallSegment3D[] = [];
  const signs: SignLabel3D[] = [];
  const otdPhotos = getOnThisDayPhotos(photos);

  const sorted = [...photos].sort((a, b) =>
    (a.dateTaken || '9999').localeCompare(b.dateTaken || '9999')
  );

  if (subMode === 'hallway') {
    // Endless Chronological Hallway along -Z axis
    const corridorHalfWidth = 4.2;
    const spacingZ = 3.2;
    const totalLength = Math.max(30, Math.ceil(sorted.length / 2) * spacingZ + 16);

    walls.push(
      {
        id: 'hall-left',
        start: [-corridorHalfWidth, 8],
        end: [-corridorHalfWidth, -totalLength],
        height: 4.5,
        thickness: 0.35,
        colorHex: '#151822',
        accentHex: '#d4a359',
      },
      {
        id: 'hall-right',
        start: [corridorHalfWidth, 8],
        end: [corridorHalfWidth, -totalLength],
        height: 4.5,
        thickness: 0.35,
        colorHex: '#151822',
        accentHex: '#d4a359',
      },
      {
        id: 'hall-south-cap',
        start: [-corridorHalfWidth, 8],
        end: [corridorHalfWidth, 8],
        height: 4.5,
        thickness: 0.35,
        colorHex: '#151822',
        accentHex: '#d4a359',
      },
      {
        id: 'hall-north-cap',
        start: [-corridorHalfWidth, -totalLength],
        end: [corridorHalfWidth, -totalLength],
        height: 4.5,
        thickness: 0.35,
        colorHex: '#151822',
        accentHex: '#d4a359',
      }
    );

    let lastYear: number | null | undefined = undefined;

    sorted.forEach((photo, idx) => {
      const isLeft = idx % 2 === 0;
      const slot = Math.floor(idx / 2);
      const zPos = -2 - slot * spacingZ;
      const xPos = isLeft ? -corridorHalfWidth + 0.25 : corridorHalfWidth - 0.25;
      const rotY = isLeft ? Math.PI / 2 : -Math.PI / 2;

      if (photo.year !== lastYear) {
        lastYear = photo.year;
        const yrText = photo.year ? `YEAR ${photo.year}` : 'ARCHIVAL · UNDATED';
        signs.push({
          id: `hall-year-marker-${idx}`,
          text: yrText,
          subtext: photo.dateTaken ? photo.dateTaken.slice(0, 10) : 'CHRONOLOGICAL CORRIDOR',
          position: [0, 3.65, zPos + 1.2],
          rotationY: 0,
          scale: 0.95,
          accentHex: photo.dominantHex,
        });
        rooms.push({
          id: `hall-era-${photo.year ?? 'undated'}-${idx}`,
          title: yrText,
          subtitle: 'Chronological Corridor Marker',
          bounds: { minX: -4.2, maxX: 4.2, minZ: zPos - 12, maxZ: zPos + 2, centerY: 0 },
          spawnPoint: [0, 1.7, zPos + 3],
          accentHex: photo.dominantHex,
          photoCount: 1,
          year: photo.year ?? 'undated',
        });
      }

      placements.push({
        photoId: photo.id,
        position: [xPos, 2.05, zPos],
        rotation: [0, rotY, 0],
        scale: getPhotoScale(photo, 1.7),
        isBillboard: resolveBillboardFlag(false, billboardMode),
        roomLabel: photo.year ? `Hallway · ${photo.year}` : 'Hallway · Undated',
        accentColor: photo.dominantHex,
      });
    });

    return {
      worldId: 'maze',
      spawnPosition: [0, 1.7, 5],
      spawnLookAt: [0, 1.8, -20],
      placements,
      rooms,
      walls,
      signs,
      onThisDayPortal: {
        position: [0, 0, 2.5],
        title: 'Corridor Threshold · On This Day',
        subtitle: `${otdPhotos.length} memories from this date`,
        photoIds: otdPhotos.map((p) => p.id),
      },
    };
  }

  // Sub-Mode A: Deterministic Memory Labyrinth (Serpentine interconnected gallery maze with cross-passages & breadcrumbs)
  const cellSize = 7.2;
  const cols = 5;
  const rows = Math.max(4, Math.ceil(sorted.length / (cols * 3)));
  const mazeWidth = cols * cellSize;
  const mazeDepth = rows * cellSize;
  const startX = -mazeWidth / 2;

  // Outer perimeter of the Labyrinth
  walls.push(
    {
      id: 'maze-outer-w',
      start: [startX, 6],
      end: [startX, 6 - mazeDepth],
      height: 4.3,
      thickness: 0.35,
      colorHex: '#141720',
      accentHex: '#63a4ff',
    },
    {
      id: 'maze-outer-e',
      start: [startX + mazeWidth, 6],
      end: [startX + mazeWidth, 6 - mazeDepth],
      height: 4.3,
      thickness: 0.35,
      colorHex: '#141720',
      accentHex: '#63a4ff',
    },
    {
      id: 'maze-outer-s',
      start: [startX, 6],
      end: [startX + mazeWidth, 6],
      height: 4.3,
      thickness: 0.35,
      colorHex: '#141720',
      accentHex: '#63a4ff',
    },
    {
      id: 'maze-outer-n',
      start: [startX, 6 - mazeDepth],
      end: [startX + mazeWidth, 6 - mazeDepth],
      height: 4.3,
      thickness: 0.35,
      colorHex: '#141720',
      accentHex: '#63a4ff',
    }
  );

  signs.push({
    id: 'maze-entry-sign',
    text: 'THE MEMORY LABYRINTH',
    subtext: 'GLOWING FLOOR BREADCRUMBS TRACK YOUR PATH · PRESS M FOR MINIMAP',
    position: [0, 3.6, 1.5],
    rotationY: 0,
    scale: 1.0,
    accentHex: '#63a4ff',
  });

  let photoCursor = 0;

  for (let r = 0; r < rows; r++) {
    const rowZ = 6 - (r + 1) * cellSize;
    const gapCol = r % 2 === 0 ? cols - 1 : 0;
    const midGapCol = (r + 2) % cols;

    for (let c = 0; c < cols; c++) {
      const cellMinX = startX + c * cellSize;
      const cellMaxX = cellMinX + cellSize;
      const cellCenterX = (cellMinX + cellMaxX) * 0.5;
      const cellCenterZ = rowZ + cellSize * 0.5;

      if (r < rows - 1 && c !== gapCol && c !== midGapCol) {
        // Horizontal maze baffle wall
        walls.push({
          id: `maze-h-${r}-${c}`,
          start: [cellMinX + 0.5, rowZ],
          end: [cellMaxX - 0.5, rowZ],
          height: 4.3,
          thickness: 0.28,
          colorHex: '#181c28',
          accentHex: '#d4a359',
        });

        // Hang photos on both sides of this baffle wall
        for (const side of [1, -1]) {
          if (photoCursor < sorted.length) {
            const p = sorted[photoCursor++];
            placements.push({
              photoId: p.id,
              position: [cellCenterX, 2.0, rowZ + side * 0.25],
              rotation: [0, side === 1 ? 0 : Math.PI, 0],
              scale: getPhotoScale(p, 1.6),
              isBillboard: resolveBillboardFlag(false, billboardMode),
              roomLabel: `Labyrinth Sector ${r + 1}-${c + 1}`,
              accentColor: p.dominantHex,
            });
          }
        }
      }

      // Vertical maze baffle on alternating cells
      if (c < cols - 1 && (r + c) % 2 === 1) {
        walls.push({
          id: `maze-v-${r}-${c}`,
          start: [cellMaxX, rowZ + 1.1],
          end: [cellMaxX, rowZ + cellSize - 1.1],
          height: 4.3,
          thickness: 0.28,
          colorHex: '#181c28',
          accentHex: '#63a4ff',
        });

        for (const side of [-1, 1]) {
          if (photoCursor < sorted.length) {
            const p = sorted[photoCursor++];
            placements.push({
              photoId: p.id,
              position: [cellMaxX + side * 0.25, 2.0, cellCenterZ],
              rotation: [0, side === 1 ? Math.PI / 2 : -Math.PI / 2, 0],
              scale: getPhotoScale(p, 1.6),
              isBillboard: resolveBillboardFlag(false, billboardMode),
              roomLabel: `Labyrinth Sector ${r + 1}-${c + 1}`,
              accentColor: p.dominantHex,
            });
          }
        }
      }
    }
  }

  // Hang any remaining photos along the outer West and East labyrinth walls
  let outerSlot = 0;
  while (photoCursor < sorted.length) {
    const p = sorted[photoCursor++];
    const onWest = outerSlot % 2 === 0;
    const zPos = 2 - Math.floor(outerSlot / 2) * 3.4;
    const xPos = onWest ? startX + 0.3 : startX + mazeWidth - 0.3;
    placements.push({
      photoId: p.id,
      position: [xPos, 2.0, zPos],
      rotation: [0, onWest ? Math.PI / 2 : -Math.PI / 2, 0],
      scale: getPhotoScale(p, 1.6),
      isBillboard: resolveBillboardFlag(false, billboardMode),
      roomLabel: 'Labyrinth Perimeter',
      accentColor: p.dominantHex,
    });
    outerSlot++;
  }

  rooms.push({
    id: 'labyrinth-main',
    title: 'The Memory Labyrinth',
    subtitle: `${sorted.length} Chronological Works`,
    bounds: {
      minX: startX,
      maxX: startX + mazeWidth,
      minZ: 6 - mazeDepth,
      maxZ: 6,
      centerY: 0,
    },
    spawnPoint: [0, 1.7, 3.2],
    accentHex: '#63a4ff',
    photoCount: sorted.length,
  });

  return {
    worldId: 'maze',
    spawnPosition: [0, 1.7, 3.5],
    spawnLookAt: [0, 1.8, -8],
    placements,
    rooms,
    walls,
    signs,
    onThisDayPortal: {
      position: [0, 0, 1.5],
      title: 'Labyrinth Nexus · On This Day',
      subtitle: `${otdPhotos.length} memories from this date`,
      photoIds: otdPhotos.map((p) => p.id),
    },
  };
}

/**
 * WORLD 5: DOORWAY HALLS (Folders & Subfolders as Walk-Through Portals)
 * Renders one folder hall at a time:
 *  - Side walls carry the photos directly inside this folder.
 *  - Child folders (or auto-split Year/Month halls) appear as glowing arched doorways
 *    with a live preview of their cover photo; walk through or click a doorway to step inside.
 *  - Entry wall behind you holds a return doorway back to the parent folder.
 */
export function buildDoorwayWorld(
  photos: PhotoItem[],
  tree: FolderTree,
  activeNodeId: string,
  arrivalFromChildId: string | null,
  billboardMode: BillboardMode
): BuiltWorldLayout {
  const node = tree.nodes.get(activeNodeId) || tree.nodes.get(tree.rootId)!;
  const photoById = new Map(photos.map((p) => [p.id, p]));
  const directPhotos = node.photoIds
    .map((id) => photoById.get(id))
    .filter((p): p is PhotoItem => Boolean(p));
  const children = node.childIds
    .map((id) => tree.nodes.get(id))
    .filter((n): n is NonNullable<typeof n> => Boolean(n));

  const placements: WorldPlacement[] = [];
  const walls: WallSegment3D[] = [];
  const signs: SignLabel3D[] = [];
  const doorways: DoorwayDescriptor[] = [];

  const farDoorChildren = children.slice(0, 8);
  const sideDoorChildren = children.slice(8);

  const farDoorSpacing = 4.2;
  const hallWidth = Math.max(14, Math.min(36, farDoorChildren.length * farDoorSpacing + 6));
  const halfW = hallWidth / 2;

  const photoPairs = Math.ceil(directPhotos.length / 2);
  const photoZoneEndZ = photoPairs > 0 ? -(photoPairs * 3.4 + 2) : -4;
  const sideDoorPairs = Math.ceil(sideDoorChildren.length / 2);
  const farZ = Math.min(-14, photoZoneEndZ - sideDoorPairs * 4.6 - 6);
  const entryZ = 4;
  const wallHeight = 4.6;

  // Side walls (West & East)
  walls.push(
    {
      id: 'door-hall-west',
      start: [-halfW, entryZ],
      end: [-halfW, farZ],
      height: wallHeight,
      thickness: 0.35,
      colorHex: '#181c26',
      accentHex: node.accentHex,
    },
    {
      id: 'door-hall-east',
      start: [halfW, entryZ],
      end: [halfW, farZ],
      height: wallHeight,
      thickness: 0.35,
      colorHex: '#181c26',
      accentHex: node.accentHex,
    },
    {
      id: 'door-hall-far',
      start: [-halfW, farZ],
      end: [halfW, farZ],
      height: wallHeight,
      thickness: 0.35,
      colorHex: '#151923',
      accentHex: node.accentHex,
    },
    {
      id: 'door-hall-entry',
      start: [-halfW, entryZ],
      end: [halfW, entryZ],
      height: wallHeight,
      thickness: 0.35,
      colorHex: '#151923',
      accentHex: node.accentHex,
    }
  );

  // Entry sign above hall
  signs.push({
    id: `door-hall-title-${node.id}`,
    text: node.name.toUpperCase(),
    subtext: `${directPhotos.length} works here · ${children.length} doorway${children.length === 1 ? '' : 's'} · ${node.totalCount} total`,
    position: [0, 3.85, farZ + 0.35],
    rotationY: 0,
    scale: 1.05,
    accentHex: node.accentHex,
  });

  // Back doorway on the entry wall (z = entryZ, facing -Z into the hall)
  if (node.parentId) {
    const parent = tree.nodes.get(node.parentId);
    if (parent) {
      doorways.push({
        id: `door-back-${parent.id}`,
        targetNodeId: parent.id,
        label: `← ${parent.name}`,
        sublabel: 'Return to parent hall',
        position: [0, 0, entryZ - 0.22],
        rotationY: Math.PI,
        width: 2.3,
        height: 3.3,
        previewPhotoIds: parent.coverPhotoIds,
        accentHex: '#d8b278',
        isBack: true,
      });
    }
  }

  // Hang direct photos along West & East walls
  for (let i = 0; i < directPhotos.length; i++) {
    const p = directPhotos[i];
    const onWest = i % 2 === 0;
    const slot = Math.floor(i / 2);
    const z = -1.8 - slot * 3.4;
    const x = onWest ? -halfW + 0.28 : halfW - 0.28;
    placements.push({
      photoId: p.id,
      position: [x, 2.0, z],
      rotation: [0, onWest ? Math.PI / 2 : -Math.PI / 2, 0],
      scale: getPhotoScale(p, 1.65),
      isBillboard: resolveBillboardFlag(false, billboardMode),
      roomLabel: node.name,
      accentColor: p.dominantHex,
    });
  }

  // Far-wall child doorways (up to 8 side-by-side)
  const farCount = farDoorChildren.length;
  for (let i = 0; i < farCount; i++) {
    const child = farDoorChildren[i];
    const x = (i - (farCount - 1) / 2) * farDoorSpacing;
    const subParts: string[] = [];
    if (child.photoIds.length > 0) subParts.push(`${child.photoIds.length} items`);
    if (child.childIds.length > 0) subParts.push(`${child.childIds.length} doors`);
    if (subParts.length === 0) subParts.push(`${child.totalCount} total`);
    doorways.push({
      id: `door-${child.id}`,
      targetNodeId: child.id,
      label: child.name,
      sublabel: subParts.join(' · '),
      position: [x, 0, farZ + 0.24],
      rotationY: 0,
      width: 2.4,
      height: 3.4,
      previewPhotoIds: child.coverPhotoIds,
      accentHex: child.accentHex,
      isVirtual: child.virtual,
    });
  }

  // Overflow child doorways along the side walls past the photo zone
  for (let i = 0; i < sideDoorChildren.length; i++) {
    const child = sideDoorChildren[i];
    const onWest = i % 2 === 0;
    const slot = Math.floor(i / 2);
    const z = photoZoneEndZ - 3.2 - slot * 4.6;
    const x = onWest ? -halfW + 0.24 : halfW - 0.24;
    doorways.push({
      id: `door-${child.id}`,
      targetNodeId: child.id,
      label: child.name,
      sublabel: `${child.totalCount} items`,
      position: [x, 0, z],
      rotationY: onWest ? Math.PI / 2 : -Math.PI / 2,
      width: 2.4,
      height: 3.4,
      previewPhotoIds: child.coverPhotoIds,
      accentHex: child.accentHex,
      isVirtual: child.virtual,
    });
  }

  // Spawn: if returning from a child doorway, stand 2.3m in front of that doorway facing into the hall
  let spawnPosition: [number, number, number] = [0, 1.7, 1.6];
  let spawnLookAt: [number, number, number] = [0, 1.75, farZ];
  if (arrivalFromChildId) {
    const fromDoor = doorways.find((d) => d.targetNodeId === arrivalFromChildId);
    if (fromDoor) {
      const nx = Math.sin(fromDoor.rotationY);
      const nz = Math.cos(fromDoor.rotationY);
      spawnPosition = [
        fromDoor.position[0] + nx * 2.4,
        1.7,
        fromDoor.position[2] + nz * 2.4,
      ];
      spawnLookAt = [
        fromDoor.position[0] + nx * 8,
        1.75,
        fromDoor.position[2] + nz * 8,
      ];
    }
  }

  const rooms: RoomDescriptor[] = [
    {
      id: node.id,
      title: node.name,
      subtitle: `${directPhotos.length} works · ${children.length} doorway${children.length === 1 ? '' : 's'}`,
      bounds: {
        minX: -halfW,
        maxX: halfW,
        minZ: farZ,
        maxZ: entryZ,
        centerY: 0,
      },
      spawnPoint: [0, 1.7, 1.6],
      accentHex: node.accentHex,
      photoCount: directPhotos.length,
    },
  ];

  const otdPhotos = getOnThisDayPhotos(directPhotos.length > 0 ? directPhotos : photos);

  return {
    worldId: 'doorways',
    spawnPosition,
    spawnLookAt,
    placements,
    rooms,
    walls,
    signs,
    doorways,
    spawnKey: `${node.id}|from:${arrivalFromChildId || ''}`,
    onThisDayPortal: {
      position: [0, 0, Math.min(-2.5, (farZ + entryZ) * 0.5)],
      title: `${node.name} · Hall Nexus`,
      subtitle: `${node.totalCount} total works in this branch`,
      photoIds: otdPhotos.map((p) => p.id),
    },
  };
}

