import {
  BillboardMode,
  Block3D,
  GalleryGroupBy,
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
  /** Floating serif header style (Monarch / Drift Hall Fraunces sprite). */
  isFloatingSerif?: boolean;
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
  spawnYaw?: number;
  placements: WorldPlacement[];
  rooms: RoomDescriptor[];
  walls: WallSegment3D[];
  /** Instanced axis-aligned architectural blocks (walls, ceilings, door lintels, floors, runner paths). */
  blocks?: Block3D[];
  signs: SignLabel3D[];
  onThisDayPortal?: PortalDescriptor3D;
  doorways?: DoorwayDescriptor[];
  /** Seamless infinite Z-looping (used by Infinite Vortex Tunnel). */
  loop?: { minZ: number; span: number } | null;
  /** Z-coordinates for glowing torus guide rings in the Vortex Tunnel. */
  tunnelRingsZ?: number[];
  /** Whether to draw the pulsing central spine cylinder in Helix Spiral mode. */
  hasSpiralSpine?: boolean;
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

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashPhotosSeed(photos: PhotoItem[]): number {
  let h = 2166136261;
  const sample = `${photos.length}|${photos[0]?.id ?? ''}|${photos[photos.length - 1]?.id ?? ''}`;
  for (let i = 0; i < sample.length; i++) {
    h = Math.imul(h ^ sample.charCodeAt(i), 16777619);
  }
  return h >>> 0;
}

function computeAverageColor(photos: PhotoItem[]): string {
  if (photos.length === 0) return '#d7b56d';
  let r = 0,
    g = 0,
    b = 0;
  for (const p of photos) {
    const hex = (p.dominantHex || '#d7b56d').replace('#', '');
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
  const aspect = Math.max(0.55, Math.min(2.25, photo.aspectRatio || 1.4));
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

function getOnThisDayPhotos(photos: PhotoItem[]): PhotoItem[] {
  const exact = photos.filter((p) => p.isOnThisDay);
  if (exact.length > 0) return exact.slice(0, 12);
  const favs = photos.filter((p) => p.favorite);
  if (favs.length > 0) return favs.slice(0, 8);
  return photos.slice(0, 8);
}

function dateMs(photo: PhotoItem): number {
  if (!photo.dateTaken) return 0;
  const t = new Date(photo.dateTaken).getTime();
  return Number.isNaN(t) ? 0 : t;
}

function formatRangeLabel(list: PhotoItem[]): string {
  const valid = list.map(dateMs).filter((t) => t > 0);
  if (valid.length === 0) return 'Archival Collection';
  const min = Math.min(...valid);
  const max = Math.max(...valid);
  const fmt = (ms: number) =>
    new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' }).format(ms);
  const left = fmt(min);
  const right = fmt(max);
  return left === right ? left : `${left} – ${right}`;
}

function normalToEulerY(normal: [number, number, number]): [number, number, number] {
  return [0, Math.atan2(normal[0], normal[2]), 0];
}

// ============================================================================
// WORLD 1: ENFILADE MUSEUM ROOMS (Monarch Enclosed Rooms + Door Lintels + Ceilings)
// ============================================================================
const ENFILADE = {
  len: 16,
  halfL: 8,
  halfW: 6,
  height: 4.1,
  thick: 0.32,
  doorW: 2.6,
  doorH: 2.75,
};

function pushEnfiladeDoorWall(
  blocks: Block3D[],
  walls: WallSegment3D[],
  z: number,
  idPrefix: string,
  accentHex: string
): void {
  const sideW = ENFILADE.halfW - ENFILADE.doorW / 2;
  const sideX = ENFILADE.doorW / 2 + sideW / 2;
  blocks.push(
    {
      position: [-sideX, ENFILADE.height / 2, z],
      size: [sideW, ENFILADE.height, ENFILADE.thick],
      solid: true,
      color: 'wall',
      accentHex,
    },
    {
      position: [sideX, ENFILADE.height / 2, z],
      size: [sideW, ENFILADE.height, ENFILADE.thick],
      solid: true,
      color: 'wall',
      accentHex,
    },
    {
      position: [0, ENFILADE.doorH + (ENFILADE.height - ENFILADE.doorH) / 2, z],
      size: [ENFILADE.doorW, ENFILADE.height - ENFILADE.doorH, ENFILADE.thick],
      solid: false,
      color: 'wall',
      accentHex,
    }
  );
  walls.push(
    {
      id: `${idPrefix}-dl`,
      start: [-ENFILADE.halfW, z],
      end: [-ENFILADE.doorW / 2, z],
      height: ENFILADE.height,
      thickness: ENFILADE.thick,
      colorHex: '#25221e',
      accentHex,
    },
    {
      id: `${idPrefix}-dr`,
      start: [ENFILADE.doorW / 2, z],
      end: [ENFILADE.halfW, z],
      height: ENFILADE.height,
      thickness: ENFILADE.thick,
      colorHex: '#25221e',
      accentHex,
    }
  );
}

function addEnfiladeRoomShell(
  blocks: Block3D[],
  walls: WallSegment3D[],
  centerZ: number,
  withSouth: boolean,
  withNorthDoor: boolean,
  roomIdx: number,
  accentHex: string
): void {
  const southZ = centerZ + ENFILADE.halfL;
  const northZ = centerZ - ENFILADE.halfL;

  blocks.push(
    {
      position: [-ENFILADE.halfW, ENFILADE.height / 2, centerZ],
      size: [ENFILADE.thick, ENFILADE.height, ENFILADE.len],
      solid: true,
      color: 'wall',
      accentHex,
    },
    {
      position: [ENFILADE.halfW, ENFILADE.height / 2, centerZ],
      size: [ENFILADE.thick, ENFILADE.height, ENFILADE.len],
      solid: true,
      color: 'wall',
      accentHex,
    },
    {
      position: [0, 0.02, centerZ],
      size: [ENFILADE.halfW * 2, 0.06, ENFILADE.len],
      solid: false,
      color: 'floor',
    },
    {
      position: [0, 0.065, centerZ],
      size: [1.4, 0.02, ENFILADE.len - 0.3],
      solid: false,
      color: 'path',
    },
    {
      position: [0, ENFILADE.height, centerZ],
      size: [ENFILADE.halfW * 2, 0.08, ENFILADE.len],
      solid: false,
      color: 'ceiling',
    }
  );

  walls.push(
    {
      id: `enf-w-${roomIdx}`,
      start: [-ENFILADE.halfW, southZ],
      end: [-ENFILADE.halfW, northZ],
      height: ENFILADE.height,
      thickness: ENFILADE.thick,
      colorHex: '#25221e',
      accentHex,
    },
    {
      id: `enf-e-${roomIdx}`,
      start: [ENFILADE.halfW, southZ],
      end: [ENFILADE.halfW, northZ],
      height: ENFILADE.height,
      thickness: ENFILADE.thick,
      colorHex: '#25221e',
      accentHex,
    }
  );

  if (withNorthDoor) {
    pushEnfiladeDoorWall(blocks, walls, northZ, `enf-n-${roomIdx}`, accentHex);
  } else {
    blocks.push({
      position: [0, ENFILADE.height / 2, northZ],
      size: [ENFILADE.halfW * 2, ENFILADE.height, ENFILADE.thick],
      solid: true,
      color: 'wall',
      accentHex,
    });
    walls.push({
      id: `enf-ncap-${roomIdx}`,
      start: [-ENFILADE.halfW, northZ],
      end: [ENFILADE.halfW, northZ],
      height: ENFILADE.height,
      thickness: ENFILADE.thick,
      colorHex: '#25221e',
      accentHex,
    });
  }

  if (withSouth) {
    pushEnfiladeDoorWall(blocks, walls, southZ, `enf-s-${roomIdx}`, accentHex);
  }
}

function getEnfiladeRoomSlots(
  centerZ: number,
  withSouth: boolean
): { position: [number, number, number]; normal: [number, number, number] }[] {
  const southZ = centerZ + ENFILADE.halfL;
  const northZ = centerZ - ENFILADE.halfL;
  const inset = ENFILADE.thick / 2 + 0.06;
  const margin = 1.75;
  const span = ENFILADE.len - margin * 2;
  const left: { position: [number, number, number]; normal: [number, number, number] }[] = [];
  const right: { position: [number, number, number]; normal: [number, number, number] }[] = [];

  for (let i = 0; i < 4; i++) {
    const z = southZ - margin - (i + 0.5) * (span / 4);
    left.push({ position: [-ENFILADE.halfW + inset, 1.65, z], normal: [1, 0, 0] });
    right.push({ position: [ENFILADE.halfW - inset, 1.65, z], normal: [-1, 0, 0] });
  }
  const north: { position: [number, number, number]; normal: [number, number, number] }[] = [
    { position: [-3.65, 1.65, northZ + inset], normal: [0, 0, 1] },
    { position: [3.65, 1.65, northZ + inset], normal: [0, 0, 1] },
  ];
  const south: { position: [number, number, number]; normal: [number, number, number] }[] = withSouth
    ? [
        { position: [-3.65, 1.65, southZ - inset], normal: [0, 0, -1] },
        { position: [3.65, 1.65, southZ - inset], normal: [0, 0, -1] },
      ]
    : [];
  return [...left, ...right, ...north, ...south];
}

export function buildGalleryWorld(
  photos: PhotoItem[],
  billboardMode: BillboardMode,
  groupBy: GalleryGroupBy = 'date',
  photoScale = 1.7
): BuiltWorldLayout {
  const height = Math.min(Math.max(photoScale, 1.15), 2.15);
  const placements: WorldPlacement[] = [];
  const rooms: RoomDescriptor[] = [];
  const walls: WallSegment3D[] = [];
  const blocks: Block3D[] = [];
  const signs: SignLabel3D[] = [];

  // Group either by Folder or as a continuous Date stream split into enfilade rooms
  const groups: { label: string; list: PhotoItem[] }[] = [];
  if (groupBy === 'folder') {
    const map = new Map<string, PhotoItem[]>();
    for (const p of photos) {
      const k = p.folderName || 'Collection';
      const arr = map.get(k) || [];
      arr.push(p);
      map.set(k, arr);
    }
    for (const [label, list] of map.entries()) {
      groups.push({ label, list });
    }
  } else if (photos.length > 0) {
    groups.push({ label: '', list: photos });
  }

  // First slice into room batches so we know total room count
  const roomBatches: { title: string; slice: PhotoItem[]; withSouth: boolean }[] = [];
  let roomCursor = 0;
  for (const g of groups) {
    let offset = 0;
    let wingPart = 1;
    while (offset < g.list.length) {
      const withSouth = roomCursor === 0;
      const cap = withSouth ? 12 : 10;
      const slice = g.list.slice(offset, offset + cap);
      const baseTitle = g.label || formatRangeLabel(slice);
      const title =
        g.label && g.list.length > cap ? `${baseTitle} · Hall ${wingPart}` : baseTitle;
      roomBatches.push({ title, slice, withSouth });
      offset += slice.length;
      roomCursor++;
      wingPart++;
    }
  }

  if (roomBatches.length === 0) {
    addEnfiladeRoomShell(blocks, walls, 0, true, false, 0, '#d7b56d');
    rooms.push({
      id: 'enfilade-empty',
      title: 'Sanctuary Hall',
      subtitle: 'Empty Room',
      bounds: {
        minX: -ENFILADE.halfW,
        maxX: ENFILADE.halfW,
        minZ: -ENFILADE.halfL,
        maxZ: ENFILADE.halfL,
        centerY: 0,
      },
      spawnPoint: [0, 1.65, 5.5],
      accentHex: '#d7b56d',
      photoCount: 0,
    });
  } else {
    roomBatches.forEach((batch, rIdx) => {
      const centerZ = -rIdx * ENFILADE.len;
      const accent = computeAverageColor(batch.slice);
      addEnfiladeRoomShell(
        blocks,
        walls,
        centerZ,
        batch.withSouth,
        true,
        rIdx,
        accent
      );
      const slots = getEnfiladeRoomSlots(centerZ, batch.withSouth);
      batch.slice.forEach((photo, idx) => {
        const slot = slots[idx];
        if (!slot) return;
        placements.push({
          photoId: photo.id,
          position: slot.position,
          rotation: normalToEulerY(slot.normal),
          normal: slot.normal,
          scale: getPhotoScale(photo, height),
          isBillboard: resolveBillboardFlag(false, billboardMode),
          phase: idx,
          roomLabel: batch.title,
          accentColor: accent,
        });
      });

      signs.push({
        id: `enf-label-${rIdx}`,
        text: batch.title,
        position: [0, 3.25, centerZ],
        rotationY: 0,
        scale: 1,
        accentHex: accent,
        isFloatingSerif: true,
      });

      rooms.push({
        id: `enfilade-room-${rIdx}`,
        title: batch.title,
        subtitle: `${batch.slice.length} works`,
        bounds: {
          minX: -ENFILADE.halfW,
          maxX: ENFILADE.halfW,
          minZ: centerZ - ENFILADE.halfL,
          maxZ: centerZ + ENFILADE.halfL,
          centerY: 0,
        },
        spawnPoint: [0, 1.65, centerZ + 4.5],
        accentHex: accent,
        photoCount: batch.slice.length,
      });
    });
  }

  return {
    worldId: 'gallery',
    spawnPosition: [0, 1.65, 6],
    spawnLookAt: [0, 1.65, -8],
    spawnYaw: 0,
    placements,
    rooms,
    walls,
    blocks,
    signs,
  };
}

// ============================================================================
// WORLD 2: DOORWAY HALLS (Folders & Subfolders as Walk-Through Portals)
// ============================================================================
export function buildDoorwayWorld(
  photos: PhotoItem[],
  tree: FolderTree,
  activeNodeId: string,
  arrivalFromChildId: string | null,
  billboardMode: BillboardMode,
  photoScale = 1.65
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
  const blocks: Block3D[] = [];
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
  const wallHeight = 4.5;
  const hallLen = entryZ - farZ;
  const midZ = (entryZ + farZ) * 0.5;
  const thick = 0.35;

  // Enclosed room shell blocks (West, East, Far, Entry walls + Floor + Center Runner + Ceiling)
  blocks.push(
    {
      position: [-halfW, wallHeight / 2, midZ],
      size: [thick, wallHeight, hallLen],
      solid: true,
      color: 'wall',
      accentHex: node.accentHex,
    },
    {
      position: [halfW, wallHeight / 2, midZ],
      size: [thick, wallHeight, hallLen],
      solid: true,
      color: 'wall',
      accentHex: node.accentHex,
    },
    {
      position: [0, wallHeight / 2, farZ],
      size: [hallWidth, wallHeight, thick],
      solid: true,
      color: 'wall',
      accentHex: node.accentHex,
    },
    {
      position: [0, wallHeight / 2, entryZ],
      size: [hallWidth, wallHeight, thick],
      solid: true,
      color: 'wall',
      accentHex: node.accentHex,
    },
    {
      position: [0, 0.02, midZ],
      size: [hallWidth, 0.06, hallLen],
      solid: false,
      color: 'floor',
    },
    {
      position: [0, 0.065, midZ],
      size: [1.6, 0.02, hallLen - 0.6],
      solid: false,
      color: 'path',
    },
    {
      position: [0, wallHeight, midZ],
      size: [hallWidth, 0.08, hallLen],
      solid: false,
      color: 'ceiling',
    }
  );

  walls.push(
    {
      id: 'door-hall-west',
      start: [-halfW, entryZ],
      end: [-halfW, farZ],
      height: wallHeight,
      thickness: thick,
      colorHex: '#25221e',
      accentHex: node.accentHex,
    },
    {
      id: 'door-hall-east',
      start: [halfW, entryZ],
      end: [halfW, farZ],
      height: wallHeight,
      thickness: thick,
      colorHex: '#25221e',
      accentHex: node.accentHex,
    },
    {
      id: 'door-hall-far',
      start: [-halfW, farZ],
      end: [halfW, farZ],
      height: wallHeight,
      thickness: thick,
      colorHex: '#25221e',
      accentHex: node.accentHex,
    },
    {
      id: 'door-hall-entry',
      start: [-halfW, entryZ],
      end: [halfW, entryZ],
      height: wallHeight,
      thickness: thick,
      colorHex: '#25221e',
      accentHex: node.accentHex,
    }
  );

  // Floating Fraunces serif hall title
  signs.push({
    id: `door-hall-title-${node.id}`,
    text: node.name,
    subtext: `${directPhotos.length} works here · ${children.length} doorway${children.length === 1 ? '' : 's'}`,
    position: [0, 3.35, Math.max(farZ + 3.5, -6)],
    rotationY: 0,
    scale: 1.05,
    accentHex: node.accentHex,
    isFloatingSerif: true,
  });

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
        accentHex: '#d7b56d',
        isBack: true,
      });
    }
  }

  for (let i = 0; i < directPhotos.length; i++) {
    const p = directPhotos[i];
    const onWest = i % 2 === 0;
    const slot = Math.floor(i / 2);
    const z = -1.8 - slot * 3.4;
    const x = onWest ? -halfW + 0.28 : halfW - 0.28;
    const normal: [number, number, number] = onWest ? [1, 0, 0] : [-1, 0, 0];
    placements.push({
      photoId: p.id,
      position: [x, 1.85, z],
      rotation: [0, onWest ? Math.PI / 2 : -Math.PI / 2, 0],
      normal,
      scale: getPhotoScale(p, photoScale),
      isBillboard: resolveBillboardFlag(false, billboardMode),
      phase: i,
      roomLabel: node.name,
      accentColor: p.dominantHex,
    });
  }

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

  let spawnPosition: [number, number, number] = [0, 1.65, 1.6];
  let spawnLookAt: [number, number, number] = [0, 1.65, farZ];
  if (arrivalFromChildId) {
    const fromDoor = doorways.find((d) => d.targetNodeId === arrivalFromChildId);
    if (fromDoor) {
      const nx = Math.sin(fromDoor.rotationY);
      const nz = Math.cos(fromDoor.rotationY);
      spawnPosition = [
        fromDoor.position[0] + nx * 2.4,
        1.65,
        fromDoor.position[2] + nz * 2.4,
      ];
      spawnLookAt = [
        fromDoor.position[0] + nx * 8,
        1.65,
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
      spawnPoint: [0, 1.65, 1.6],
      accentHex: node.accentHex,
      photoCount: directPhotos.length,
    },
  ];

  return {
    worldId: 'doorways',
    spawnPosition,
    spawnLookAt,
    placements,
    rooms,
    walls,
    blocks,
    signs,
    doorways,
    spawnKey: `${node.id}|from:${arrivalFromChildId || ''}`,
  };
}

// ============================================================================
// WORLD 3: INFINITE VORTEX TUNNEL (Monarch 360° Spiraling Ring Tunnel + Seamless Loop)
// ============================================================================
export function buildTunnelWorld(
  photos: PhotoItem[],
  billboardMode: BillboardMode,
  photoScale = 1.7
): BuiltWorldLayout {
  const radius = 6.2;
  const per = 8;
  const spacing = 2.8;
  const rings = Math.max(1, Math.ceil(Math.max(photos.length, 1) / per));
  const ringZSet = new Set<number>();

  const placements: WorldPlacement[] = photos.map((photo, i) => {
    const ring = Math.floor(i / per);
    const slot = i % per;
    const ang = (slot / per) * Math.PI * 2 + ring * 0.18;
    const x = Math.cos(ang) * radius;
    const y = Math.sin(ang) * radius;
    const z = -ring * spacing;
    ringZSet.add(Math.round(z * 10) / 10);
    const len = Math.hypot(-x, -y, 2.2) || 1;
    const normal: [number, number, number] = [-x / len, -y / len, 2.2 / len];
    return {
      photoId: photo.id,
      position: [x, y, z],
      rotation: normalToEulerY(normal),
      normal,
      scale: getPhotoScale(photo, photoScale),
      isBillboard: resolveBillboardFlag(false, billboardMode),
      phase: ang,
      roomLabel: photo.year ? `Tunnel · ${photo.year}` : photo.folderName,
      accentColor: photo.dominantHex,
    };
  });

  const span = rings * spacing;
  const rooms: RoomDescriptor[] = [
    {
      id: 'vortex-tunnel',
      title: 'Infinite Vortex Tunnel',
      subtitle: `${photos.length} Works in 360° Cylinder`,
      bounds: {
        minX: -radius - 2,
        maxX: radius + 2,
        minZ: -span,
        maxZ: 4,
        centerY: 0,
      },
      spawnPoint: [0, 0, 3.2],
      accentHex: '#d7b56d',
      photoCount: photos.length,
    },
  ];

  return {
    worldId: 'tunnel',
    spawnPosition: [0, 0, 3.2],
    spawnLookAt: [0, 0, -12],
    spawnYaw: 0,
    placements,
    rooms,
    walls: [],
    blocks: [],
    signs: [],
    loop: { minZ: 3.2 - span, span },
    tunnelRingsZ: Array.from(ringZSet),
  };
}

// ============================================================================
// WORLD 4: AETHER EXPANSE (Free Float, 3D Color/Vibe, Helix Ribbon Spiral, Folder Galaxies)
// ============================================================================
export function buildSpaceWorld(
  photos: PhotoItem[],
  clusterMode: SpaceClusterMode,
  billboardMode: BillboardMode,
  photoScale = 1.75
): BuiltWorldLayout {
  const placements: WorldPlacement[] = [];
  const rooms: RoomDescriptor[] = [];
  const signs: SignLabel3D[] = [];
  const blocks: Block3D[] = [];

  if (clusterMode === 'float') {
    // Monarch's Poisson-spaced 3D Floating Cloud with gentle vertical drift phase
    const rng = mulberry32(hashPhotosSeed(photos) ^ 0x51ed);
    const span = Math.max(10, Math.sqrt(Math.max(photos.length, 1)) * 5.2);
    const minDist = photoScale * 1.25;
    const placed: [number, number, number][] = [];

    for (const photo of photos) {
      let pos: [number, number, number] = [0, 1.8, -4];
      for (let attempt = 0; attempt < 28; attempt++) {
        const x = (rng() - 0.5) * span;
        const y = 0.6 + rng() * Math.max(4.5, span * 0.38);
        const z = -0.8 - rng() * span;
        const ok = placed.every((p) => {
          const dx = p[0] - x;
          const dy = p[1] - y;
          const dz = p[2] - z;
          return dx * dx + dy * dy + dz * dz >= minDist * minDist;
        });
        pos = [x, y, z];
        if (ok) break;
      }
      placed.push(pos);
      const h = photoScale * (0.85 + rng() * 0.34);
      placements.push({
        photoId: photo.id,
        position: pos,
        rotation: [0, 0, 0],
        normal: [0, 0, 1],
        scale: getPhotoScale(photo, h),
        isBillboard: resolveBillboardFlag(true, billboardMode),
        phase: rng() * Math.PI * 2,
        roomLabel: photo.folderName,
        accentColor: photo.dominantHex,
      });
    }

    rooms.push({
      id: 'space-float',
      title: 'Aether Drift Cloud',
      subtitle: `${photos.length} Floating Memories`,
      bounds: { minX: -span / 2, maxX: span / 2, minZ: -span, maxZ: 6, centerY: 2.5 },
      spawnPoint: [0, 2, 6],
      accentHex: '#d7b56d',
      photoCount: photos.length,
    });

    return {
      worldId: 'space',
      spawnPosition: [0, 2, 6],
      spawnLookAt: [0, 2, -10],
      spawnYaw: 0,
      placements,
      rooms,
      walls: [],
      blocks: [],
      signs,
    };
  }

  if (clusterMode === 'spiral') {
    // Monarch's sweeping Helix Ribbon Spiral with pulsing central spine
    photos.forEach((photo, i) => {
      const ang = i * 0.62;
      const x = Math.sin(ang) * 4.2;
      const z = -i * 1.25;
      const len = Math.hypot(-x, 2) || 1;
      const normal: [number, number, number] = [-x / len, 0, 2 / len];
      placements.push({
        photoId: photo.id,
        position: [x, 1.65, z],
        rotation: normalToEulerY(normal),
        normal,
        scale: getPhotoScale(photo, photoScale),
        isBillboard: resolveBillboardFlag(false, billboardMode),
        phase: ang,
        roomLabel: photo.year ? `Spiral · ${photo.year}` : photo.folderName,
        accentColor: photo.dominantHex,
      });
    });

    const endZ = photos.length ? -(photos.length - 1) * 1.25 : 0;
    blocks.push({
      position: [0, -0.02, endZ / 2],
      size: [14, 0.05, Math.abs(endZ) + 14],
      solid: false,
      color: 'floor',
    });

    rooms.push({
      id: 'space-spiral',
      title: 'Helix Ribbon Spiral',
      subtitle: `${photos.length} Chronological Works`,
      bounds: { minX: -7, maxX: 7, minZ: endZ - 4, maxZ: 6, centerY: 1.65 },
      spawnPoint: [0, 1.65, 3.5],
      accentHex: '#d7b56d',
      photoCount: photos.length,
    });

    return {
      worldId: 'space',
      spawnPosition: [0, 1.65, 3.5],
      spawnLookAt: [0, 1.65, -10],
      spawnYaw: 0,
      placements,
      rooms,
      walls: [],
      blocks,
      signs,
      hasSpiralSpine: true,
    };
  }

  if (clusterMode === 'color-vibe') {
    // 3D Color / Vibe Spectrum: Angle = Hue, Radius = Saturation, Y = Luminance
    const colorRegions = [
      { name: 'Crimson & Ember', deg: 15, hex: '#e05a47' },
      { name: 'Solar Amber & Ochre', deg: 45, hex: '#e8a84b' },
      { name: 'Verdant Emerald', deg: 135, hex: '#48b885' },
      { name: 'Glacial Cyan & Fjord', deg: 195, hex: '#4ca8e0' },
      { name: 'Twilight Indigo', deg: 265, hex: '#8b7be8' },
    ];

    for (const reg of colorRegions) {
      const rad = (reg.deg * Math.PI) / 180;
      const rx = Math.cos(rad) * 32;
      const rz = Math.sin(rad) * 32;
      rooms.push({
        id: `space-color-${reg.deg}`,
        title: reg.name,
        subtitle: `Hue ~${reg.deg}°`,
        bounds: { minX: rx - 10, maxX: rx + 10, minZ: rz - 10, maxZ: rz + 10, centerY: 4 },
        spawnPoint: [rx * 0.72, 4, rz * 0.72],
        accentHex: reg.hex,
        photoCount: Math.round(photos.length / 5),
      });
      signs.push({
        id: `sign-color-${reg.deg}`,
        text: reg.name,
        position: [rx, 9.5, rz],
        rotationY: -rad + Math.PI / 2,
        scale: 1.1,
        accentHex: reg.hex,
        isFloatingSerif: true,
      });
    }

    photos.forEach((photo, idx) => {
      const { h, s, l } = photo.dominantHsl;
      const angle = (h * Math.PI) / 180 + (idx % 7) * 0.035;
      const radius = 14 + (s / 100) * 34 + (idx % 5) * 1.3;
      const y = ((l - 50) / 50) * 16 + 3 + Math.sin(idx * 1.7) * 1.4;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;

      placements.push({
        photoId: photo.id,
        position: [x, y, z],
        rotation: [0, 0, 0],
        normal: [0, 0, 1],
        scale: getPhotoScale(photo, photoScale * 1.15),
        isBillboard: resolveBillboardFlag(true, billboardMode),
        phase: idx * 0.4,
        roomLabel: `Hue ${h}° · Light ${l}%`,
        accentColor: photo.dominantHex,
      });
    });

    return {
      worldId: 'space',
      spawnPosition: [0, 4, 16],
      spawnLookAt: [0, 4, -10],
      spawnYaw: 0,
      placements,
      rooms,
      walls: [],
      blocks: [],
      signs,
    };
  }

  // Folder Galaxies
  const folderMap = new Map<string, PhotoItem[]>();
  for (const p of photos) {
    const arr = folderMap.get(p.folderName) || [];
    arr.push(p);
    folderMap.set(p.folderName, arr);
  }
  const entries = Array.from(folderMap.entries());
  entries.forEach(([folderName, list], gIdx) => {
    const galaxyAngle = (gIdx / Math.max(1, entries.length)) * Math.PI * 2;
    const galaxyDist = entries.length === 1 ? 0 : 34;
    const gx = Math.cos(galaxyAngle) * galaxyDist;
    const gz = Math.sin(galaxyAngle) * galaxyDist - 12;
    const gy = ((gIdx % 3) - 1) * 7 + 4;
    const accent = computeAverageColor(list);

    rooms.push({
      id: `galaxy-${gIdx}`,
      title: folderName,
      subtitle: `${list.length} Stars`,
      bounds: { minX: gx - 16, maxX: gx + 16, minZ: gz - 16, maxZ: gz + 16, centerY: gy },
      spawnPoint: [gx, gy + 2, gz + 15],
      accentHex: accent,
      photoCount: list.length,
    });

    signs.push({
      id: `sign-galaxy-${gIdx}`,
      text: folderName,
      position: [gx, gy + 7.5, gz],
      rotationY: 0,
      scale: 1.15,
      accentHex: accent,
      isFloatingSerif: true,
    });

    list.forEach((p, idx) => {
      const armAngle = idx * 0.65;
      const armRadius = 3.8 + Math.sqrt(idx) * 2.6;
      const px = gx + Math.cos(armAngle) * armRadius;
      const pz = gz + Math.sin(armAngle) * armRadius;
      const py = gy + Math.sin(idx * 0.9) * 3.0;

      placements.push({
        photoId: p.id,
        position: [px, py, pz],
        rotation: [0, 0, 0],
        normal: [0, 0, 1],
        scale: getPhotoScale(p, photoScale * 1.15),
        isBillboard: resolveBillboardFlag(true, billboardMode),
        phase: idx * 0.35,
        roomLabel: folderName,
        accentColor: p.dominantHex,
      });
    });
  });

  return {
    worldId: 'space',
    spawnPosition: [0, 4, 16],
    spawnLookAt: [0, 4, -12],
    spawnYaw: 0,
    placements,
    rooms,
    walls: [],
    blocks: [],
    signs,
  };
}

// ============================================================================
// WORLD 5: TIMELINE TOWN (Houses by Year + 12 Month Rooms + Undated Shed)
// ============================================================================
export function buildTimelineTownWorld(
  photos: PhotoItem[],
  billboardMode: BillboardMode,
  photoScale = 1.55
): BuiltWorldLayout {
  const placements: WorldPlacement[] = [];
  const rooms: RoomDescriptor[] = [];
  const walls: WallSegment3D[] = [];
  const blocks: Block3D[] = [];
  const signs: SignLabel3D[] = [];

  const otdPhotos = getOnThisDayPhotos(photos);

  rooms.push({
    id: 'town-square-otd',
    title: 'Town Square · On This Day',
    subtitle: `${otdPhotos.length} Memories From Today`,
    bounds: { minX: -10, maxX: 10, minZ: 6, maxZ: 22, centerY: 0 },
    spawnPoint: [0, 1.65, 18],
    accentHex: '#d7b56d',
    photoCount: otdPhotos.length,
  });

  signs.push({
    id: 'town-welcome-sign',
    text: 'Timeline Town',
    position: [0, 3.6, 8],
    rotationY: 0,
    scale: 1.1,
    accentHex: '#d7b56d',
    isFloatingSerif: true,
  });

  otdPhotos.slice(0, 6).forEach((p, idx) => {
    const angle = (idx / 6) * Math.PI * 2;
    const bx = Math.cos(angle) * 6.2;
    const bz = 14 + Math.sin(angle) * 4.5;
    placements.push({
      photoId: p.id,
      position: [bx, 1.95, bz],
      rotation: [0, 0, 0],
      normal: [0, 0, 1],
      scale: getPhotoScale(p, photoScale),
      isBillboard: resolveBillboardFlag(true, billboardMode),
      phase: idx,
      roomLabel: 'Town Square · On This Day',
      accentColor: '#d7b56d',
    });
  });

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
    return b - a;
  });

  const houseZStep = 34;

  sortedYears.forEach((yearKey, houseIdx) => {
    const yearPhotos = yearGroups.get(yearKey) || [];
    const accent = computeAverageColor(yearPhotos);
    const isLeftHouse = houseIdx % 2 === 0;
    const pairRow = Math.floor(houseIdx / 2);
    const houseCenterZ = -10 - pairRow * houseZStep;

    const houseTitle =
      yearKey === 'undated' ? 'Undated Studio Shed' : `${yearKey} House`;

    const gardenHighlights = yearPhotos.slice(0, 3);
    gardenHighlights.forEach((hp, hIdx) => {
      const gx = isLeftHouse ? -7.5 : 7.5;
      const gz = houseCenterZ + (hIdx - 1) * 3.8;
      placements.push({
        photoId: hp.id,
        position: [gx, 1.95, gz],
        rotation: [0, 0, 0],
        normal: [0, 0, 1],
        scale: getPhotoScale(hp, photoScale),
        isBillboard: resolveBillboardFlag(true, billboardMode),
        phase: hIdx,
        roomLabel: `${houseTitle} · Garden`,
        yearHouse: yearKey,
        accentColor: accent,
      });
    });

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

    rooms.push({
      id: `year-house-${yearKey}`,
      title: houseTitle,
      subtitle:
        yearKey === 'undated'
          ? `${yearPhotos.length} Archival Works`
          : `${yearPhotos.length} Works · ${activeMonths.length} Months`,
      bounds: {
        minX: houseMinX,
        maxX: houseMaxX,
        minZ: houseMinZ,
        maxZ: houseMaxZ,
        centerY: 0,
      },
      spawnPoint: [isLeftHouse ? -14.5 : 14.5, 1.65, houseCenterZ],
      accentHex: accent,
      photoCount: yearPhotos.length,
      year: yearKey,
    });

    // House ceiling / roof & interior floor
    blocks.push(
      {
        position: [(houseMinX + houseMaxX) * 0.5, 0.03, houseCenterZ],
        size: [houseMaxX - houseMinX, 0.06, houseMaxZ - houseMinZ],
        solid: false,
        color: 'floor',
      },
      {
        position: [(houseMinX + houseMaxX) * 0.5, 4.45, houseCenterZ],
        size: [houseMaxX - houseMinX, 0.1, houseMaxZ - houseMinZ],
        solid: false,
        color: 'ceiling',
      }
    );

    signs.push({
      id: `sign-house-${yearKey}`,
      text: yearKey === 'undated' ? 'Undated Shed' : `${yearKey}`,
      subtext: `${activeMonths.length} Month Rooms · ${yearPhotos.length} Items`,
      position: [isLeftHouse ? -11.7 : 11.7, 3.85, houseCenterZ],
      rotationY: isLeftHouse ? Math.PI / 2 : -Math.PI / 2,
      scale: 1.15,
      accentHex: accent,
    });

    const frontX = isLeftHouse ? -12 : 12;
    const backX = isLeftHouse ? houseMinX : houseMaxX;

    walls.push(
      {
        id: `house-${yearKey}-front-n`,
        start: [frontX, houseMinZ],
        end: [frontX, houseCenterZ - 2.2],
        height: 4.4,
        thickness: 0.35,
        colorHex: '#25221e',
        accentHex: accent,
        isExterior: true,
      },
      {
        id: `house-${yearKey}-front-s`,
        start: [frontX, houseCenterZ + 2.2],
        end: [frontX, houseMaxZ],
        height: 4.4,
        thickness: 0.35,
        colorHex: '#25221e',
        accentHex: accent,
        isExterior: true,
      },
      {
        id: `house-${yearKey}-back`,
        start: [backX, houseMinZ],
        end: [backX, houseMaxZ],
        height: 4.4,
        thickness: 0.35,
        colorHex: '#25221e',
        accentHex: accent,
        isExterior: true,
      },
      {
        id: `house-${yearKey}-north`,
        start: [houseMinX, houseMinZ],
        end: [houseMaxX, houseMinZ],
        height: 4.4,
        thickness: 0.35,
        colorHex: '#25221e',
        accentHex: accent,
        isExterior: true,
      },
      {
        id: `house-${yearKey}-south`,
        start: [houseMinX, houseMaxZ],
        end: [houseMaxX, houseMaxZ],
        height: 4.4,
        thickness: 0.35,
        colorHex: '#25221e',
        accentHex: accent,
        isExterior: true,
      }
    );

    activeMonths.forEach((monthNum, mIdx) => {
      const mPhotos = [...(monthGroups.get(monthNum) || [])].sort((a, b) =>
        (a.dateTaken || '').localeCompare(b.dateTaken || '')
      );
      const isNorthRoom = mIdx % 2 === 0;
      const colIdx = Math.floor(mIdx / 2);

      const rStartOffset = 2 + colIdx * hallSegmentWidth;
      const rEndOffset = rStartOffset + hallSegmentWidth;

      const rMinX = isLeftHouse ? -12 - rEndOffset : 12 + rStartOffset;
      const rMaxX = isLeftHouse ? -12 - rStartOffset : 12 + rEndOffset;
      const rCenterX = (rMinX + rMaxX) * 0.5;

      const rMinZ = isNorthRoom ? houseMinZ : houseCenterZ + 2.2;
      const rMaxZ = isNorthRoom ? houseCenterZ - 2.2 : houseMaxZ;
      const doorwayZ = isNorthRoom ? houseCenterZ - 2.2 : houseCenterZ + 2.2;

      const monthLabel =
        yearKey === 'undated'
          ? 'Undated Collection'
          : `${MONTH_NAMES[(monthNum - 1) % 12]} ${yearKey}`;
      const roomAccent = computeAverageColor(mPhotos);

      walls.push(
        {
          id: `house-${yearKey}-m-${monthNum}-div`,
          start: [isLeftHouse ? rMinX : rMaxX, rMinZ],
          end: [isLeftHouse ? rMinX : rMaxX, rMaxZ],
          height: 4.4,
          thickness: 0.24,
          colorHex: '#25221e',
          accentHex: roomAccent,
        },
        {
          id: `house-${yearKey}-m-${monthNum}-doorL`,
          start: [rMinX, doorwayZ],
          end: [rCenterX - 1.3, doorwayZ],
          height: 4.4,
          thickness: 0.24,
          colorHex: '#25221e',
          accentHex: roomAccent,
        },
        {
          id: `house-${yearKey}-m-${monthNum}-doorR`,
          start: [rCenterX + 1.3, doorwayZ],
          end: [rMaxX, doorwayZ],
          height: 4.4,
          thickness: 0.24,
          colorHex: '#25221e',
          accentHex: roomAccent,
        }
      );

      signs.push({
        id: `sign-${yearKey}-m-${monthNum}`,
        text:
          yearKey === 'undated'
            ? 'Undated'
            : MONTH_NAMES[(monthNum - 1) % 12],
        subtext: `${mPhotos.length} items`,
        position: [rCenterX, 3.25, doorwayZ],
        rotationY: isNorthRoom ? 0 : Math.PI,
        scale: 0.68,
        accentHex: roomAccent,
      });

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
          px = rMinX + 0.25;
          pz = zDepth;
          rotY = Math.PI / 2;
        } else if (wallCycle === 1) {
          const backSlots = [-2.4, 0, 2.4];
          px = rCenterX + backSlots[tier % 3];
          pz = isNorthRoom ? rMinZ + 0.28 : rMaxZ - 0.28;
          rotY = isNorthRoom ? 0 : Math.PI;
        } else {
          px = rMaxX - 0.25;
          pz = zDepth;
          rotY = -Math.PI / 2;
        }

        placements.push({
          photoId: photo.id,
          position: [px, 1.85, pz],
          rotation: [0, rotY, 0],
          normal: [Math.sin(rotY), 0, Math.cos(rotY)],
          scale: getPhotoScale(photo, photoScale * 0.94),
          isBillboard: resolveBillboardFlag(false, billboardMode),
          phase: pIdx,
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
    spawnPosition: [0, 1.65, 20],
    spawnLookAt: [0, 1.65, -10],
    spawnYaw: 0,
    placements,
    rooms,
    walls,
    blocks,
    signs,
    onThisDayPortal: {
      position: [0, 0, 14],
      title: 'Town Square · On This Day',
      subtitle: `${otdPhotos.length} memories from today across the years`,
      photoIds: otdPhotos.map((p) => p.id),
    },
  };
}

// ============================================================================
// WORLD 6: CARVED LABYRINTH MAZE (Monarch Recursive-Backtracker DFS Maze + Hallway)
// ============================================================================
interface CarvedGrid {
  cols: number;
  rows: number;
  north: boolean[][];
  east: boolean[][];
}

function mazeFaceCount(cols: number, rows: number): number {
  const interiorSlots = (cols - 1) * rows + cols * (rows - 1);
  const interiorWalls = interiorSlots - (cols * rows - 1);
  return interiorWalls * 2 + 2 * cols + 2 * rows;
}

function carveDfsMaze(cols: number, rows: number, rng: () => number): CarvedGrid {
  const north = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false));
  const east = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false));
  const seen = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false));
  const stack: Array<[number, number]> = [[0, 0]];
  seen[0][0] = true;

  while (stack.length > 0) {
    const [c, r] = stack[stack.length - 1];
    const options: Array<{ c: number; r: number; dir: 'N' | 'E' | 'S' | 'W' }> = [];
    if (r + 1 < rows && !seen[r + 1][c]) options.push({ c, r: r + 1, dir: 'N' });
    if (c + 1 < cols && !seen[r][c + 1]) options.push({ c: c + 1, r, dir: 'E' });
    if (r - 1 >= 0 && !seen[r - 1][c]) options.push({ c, r: r - 1, dir: 'S' });
    if (c - 1 >= 0 && !seen[r][c - 1]) options.push({ c: c - 1, r, dir: 'W' });
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const pick = options[Math.floor(rng() * options.length)];
    if (pick.dir === 'N') north[r][c] = true;
    else if (pick.dir === 'E') east[r][c] = true;
    else if (pick.dir === 'S') north[pick.r][pick.c] = true;
    else east[pick.r][pick.c] = true;
    seen[pick.r][pick.c] = true;
    stack.push([pick.c, pick.r]);
  }
  return { cols, rows, north, east };
}

export function buildMazeWorld(
  photos: PhotoItem[],
  subMode: MazeSubMode,
  billboardMode: BillboardMode,
  photoScale = 1.6
): BuiltWorldLayout {
  const placements: WorldPlacement[] = [];
  const rooms: RoomDescriptor[] = [];
  const walls: WallSegment3D[] = [];
  const blocks: Block3D[] = [];
  const signs: SignLabel3D[] = [];

  if (subMode === 'hallway') {
    const corridorHalfWidth = 4.2;
    const spacingZ = 3.2;
    const wallH = 4.2;
    const totalLength = Math.max(24, Math.ceil(photos.length / 2) * spacingZ + 12);
    const midZ = (6 - totalLength) * 0.5;
    const len = totalLength + 6;

    blocks.push(
      {
        position: [-corridorHalfWidth, wallH / 2, midZ],
        size: [0.32, wallH, len],
        solid: true,
        color: 'wall',
      },
      {
        position: [corridorHalfWidth, wallH / 2, midZ],
        size: [0.32, wallH, len],
        solid: true,
        color: 'wall',
      },
      {
        position: [0, wallH / 2, 6],
        size: [corridorHalfWidth * 2, wallH, 0.32],
        solid: true,
        color: 'wall',
      },
      {
        position: [0, wallH / 2, -totalLength],
        size: [corridorHalfWidth * 2, wallH, 0.32],
        solid: true,
        color: 'wall',
      },
      {
        position: [0, 0.02, midZ],
        size: [corridorHalfWidth * 2, 0.06, len],
        solid: false,
        color: 'floor',
      },
      {
        position: [0, 0.065, midZ],
        size: [1.35, 0.02, len - 0.6],
        solid: false,
        color: 'path',
      },
      {
        position: [0, wallH, midZ],
        size: [corridorHalfWidth * 2, 0.08, len],
        solid: false,
        color: 'ceiling',
      }
    );

    walls.push(
      {
        id: 'hall-left',
        start: [-corridorHalfWidth, 6],
        end: [-corridorHalfWidth, -totalLength],
        height: wallH,
        thickness: 0.32,
        colorHex: '#25221e',
      },
      {
        id: 'hall-right',
        start: [corridorHalfWidth, 6],
        end: [corridorHalfWidth, -totalLength],
        height: wallH,
        thickness: 0.32,
        colorHex: '#25221e',
      }
    );

    let lastYear: number | null | undefined = undefined;
    photos.forEach((photo, idx) => {
      const isLeft = idx % 2 === 0;
      const slot = Math.floor(idx / 2);
      const zPos = -1 - slot * spacingZ;
      const xPos = isLeft ? -corridorHalfWidth + 0.22 : corridorHalfWidth - 0.22;
      const rotY = isLeft ? Math.PI / 2 : -Math.PI / 2;
      const normal: [number, number, number] = isLeft ? [1, 0, 0] : [-1, 0, 0];

      if (photo.year !== lastYear) {
        lastYear = photo.year;
        const yrText = photo.year ? `${photo.year}` : 'Undated';
        signs.push({
          id: `hall-year-marker-${idx}`,
          text: yrText,
          position: [0, 3.25, zPos + 1.0],
          rotationY: 0,
          scale: 0.95,
          accentHex: photo.dominantHex,
          isFloatingSerif: true,
        });
      }

      placements.push({
        photoId: photo.id,
        position: [xPos, 1.75, zPos],
        rotation: [0, rotY, 0],
        normal,
        scale: getPhotoScale(photo, photoScale),
        isBillboard: resolveBillboardFlag(false, billboardMode),
        phase: idx,
        roomLabel: photo.year ? `Hallway · ${photo.year}` : 'Hallway',
        accentColor: photo.dominantHex,
      });
    });

    rooms.push({
      id: 'chronological-hallway',
      title: 'Chronological Hallway',
      subtitle: `${photos.length} Works`,
      bounds: {
        minX: -corridorHalfWidth,
        maxX: corridorHalfWidth,
        minZ: -totalLength,
        maxZ: 6,
        centerY: 0,
      },
      spawnPoint: [0, 1.65, 4],
      accentHex: '#d7b56d',
      photoCount: photos.length,
    });

    return {
      worldId: 'maze',
      spawnPosition: [0, 1.65, 4],
      spawnLookAt: [0, 1.65, -20],
      spawnYaw: 0,
      placements,
      rooms,
      walls,
      blocks,
      signs,
    };
  }

  // Sub-Mode: Monarch's True Recursive-Backtracker DFS Carved Maze
  const cell = 4.6;
  const wallH = 3.55;
  const thick = 0.3;
  let side = 4;
  while (side < 22 && mazeFaceCount(side, side) * 2 < photos.length) side += 1;
  const carve = carveDfsMaze(side, side, mulberry32(hashPhotosSeed(photos) ^ (side * 997)));
  const cols = side;
  const rows = side;
  const faces: { position: [number, number, number]; normal: [number, number, number] }[] = [];
  const inset = thick / 2 + 0.06;

  for (let r = 0; r < rows; r++) {
    for (let c = -1; c < cols; c++) {
      const open = c > -1 && c < cols - 1 && carve.east[r][c];
      if (open) continue;
      const x = (c + 0.5) * cell;
      const z = -r * cell;
      blocks.push({
        position: [x, wallH / 2, z],
        size: [thick, wallH, cell],
        solid: true,
        color: 'wall',
      });
      walls.push({
        id: `mz-v-${r}-${c}`,
        start: [x, z + cell / 2],
        end: [x, z - cell / 2],
        height: wallH,
        thickness: thick,
        colorHex: '#25221e',
      });
      if (c === -1) faces.push({ position: [x + inset, 0, z], normal: [1, 0, 0] });
      else if (c === cols - 1) faces.push({ position: [x - inset, 0, z], normal: [-1, 0, 0] });
      else {
        faces.push({ position: [x - inset, 0, z], normal: [-1, 0, 0] });
        faces.push({ position: [x + inset, 0, z], normal: [1, 0, 0] });
      }
    }
  }

  for (let r = -1; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const open = r > -1 && r < rows - 1 && carve.north[r][c];
      if (open) continue;
      const x = c * cell;
      const z = -(r + 0.5) * cell;
      blocks.push({
        position: [x, wallH / 2, z],
        size: [cell, wallH, thick],
        solid: true,
        color: 'wall',
      });
      walls.push({
        id: `mz-h-${r}-${c}`,
        start: [x - cell / 2, z],
        end: [x + cell / 2, z],
        height: wallH,
        thickness: thick,
        colorHex: '#25221e',
      });
      if (r === -1) faces.push({ position: [x, 0, z - inset], normal: [0, 0, -1] });
      else if (r === rows - 1) faces.push({ position: [x, 0, z + inset], normal: [0, 0, 1] });
      else {
        faces.push({ position: [x, 0, z + inset], normal: [0, 0, 1] });
        faces.push({ position: [x, 0, z - inset], normal: [0, 0, -1] });
      }
    }
  }

  const cx = ((cols - 1) / 2) * cell;
  const cz = -((rows - 1) / 2) * cell;
  const spanX = cols * cell + cell;
  const spanZ = rows * cell + cell;
  blocks.push(
    { position: [cx, 0, cz], size: [spanX, 0.08, spanZ], solid: false, color: 'floor' },
    { position: [cx, wallH, cz], size: [spanX, 0.08, spanZ], solid: false, color: 'ceiling' }
  );

  const twoRows = photos.length > faces.length;
  const cap = faces.length * (twoRows ? 2 : 1);
  const used = photos.slice(0, cap);
  const lowerH = twoRows ? 1.28 : Math.min(Math.max(photoScale, 1.2), 1.75);

  used.forEach((photo, i) => {
    const upper = twoRows && i >= faces.length;
    const face = faces[upper ? i - faces.length : i];
    if (!face) return;
    const y = twoRows ? (upper ? 2.55 : 1.46) : 1.62;
    const h = upper ? 0.92 : lowerH;
    placements.push({
      photoId: photo.id,
      position: [face.position[0], y, face.position[2]],
      rotation: normalToEulerY(face.normal),
      normal: face.normal,
      scale: getPhotoScale(photo, h),
      isBillboard: resolveBillboardFlag(false, billboardMode),
      phase: i * 0.17,
      roomLabel: 'Carved Labyrinth',
      accentColor: photo.dominantHex,
    });
  });

  let spawnYaw = Math.PI;
  let spawnLookAt: [number, number, number] = [0, 1.62, 4];
  if (carve.north[0]?.[0]) {
    spawnYaw = 0;
    spawnLookAt = [0, 1.62, -4];
  } else if (carve.east[0]?.[0]) {
    spawnYaw = -Math.PI / 2;
    spawnLookAt = [4, 1.62, 0];
  }

  rooms.push({
    id: 'carved-labyrinth',
    title: 'Carved Labyrinth',
    subtitle: `${used.length} Works · Flashlight & Breadcrumbs`,
    bounds: {
      minX: -cell / 2,
      maxX: (cols - 0.5) * cell,
      minZ: -(rows - 0.5) * cell,
      maxZ: cell / 2,
      centerY: 0,
    },
    spawnPoint: [0, 1.62, 0],
    accentHex: '#d7b56d',
    photoCount: used.length,
  });

  return {
    worldId: 'maze',
    spawnPosition: [0, 1.62, 0],
    spawnLookAt,
    spawnYaw,
    placements,
    rooms,
    walls,
    blocks,
    signs,
  };
}

// ============================================================================
// WORLD 7: CHRONOLOGICAL DATE RUNWAY (Monarch Date Grid + Floating Serif Headers)
// ============================================================================
function monthKeyOf(photo: PhotoItem): string {
  if (!photo.year || !photo.month) return 'undated';
  return `${photo.year}-${photo.month}`;
}

function monthLabelOf(photo: PhotoItem): string {
  if (!photo.year || !photo.month) return 'Undated Archive';
  return `${MONTH_NAMES[(photo.month - 1) % 12]} ${photo.year}`;
}

export function buildRunwayWorld(
  photos: PhotoItem[],
  billboardMode: BillboardMode,
  cols = 6,
  photoScale = 1.7
): BuiltWorldLayout {
  const columns = Math.max(2, Math.min(12, Math.round(cols) || 6));
  const size = Math.max(0.9, Math.min(2.8, photoScale || 1.7));
  const pitchX = size * 1.65;
  const pitchZ = size * 1.6;
  const placements: WorldPlacement[] = [];
  const signs: SignLabel3D[] = [];
  const rooms: RoomDescriptor[] = [];

  let col = 0;
  let row = 0;
  let lastKey = '';

  for (let i = 0; i < photos.length; i++) {
    const photo = photos[i];
    const key = monthKeyOf(photo);
    if (key !== lastKey) {
      if (col !== 0) {
        row += 1;
        col = 0;
      }
      if (lastKey) row += 0.55;
      const label = monthLabelOf(photo);
      const headerZ = -row * pitchZ;
      signs.push({
        id: `runway-month-${key}-${i}`,
        text: label,
        position: [0, 2.95, headerZ],
        rotationY: 0,
        scale: 1,
        accentHex: photo.dominantHex,
        isFloatingSerif: true,
      });
      rooms.push({
        id: `runway-sec-${key}-${i}`,
        title: label,
        subtitle: 'Date Runway Section',
        bounds: {
          minX: -columns * pitchX * 0.5,
          maxX: columns * pitchX * 0.5,
          minZ: headerZ - pitchZ * 3,
          maxZ: headerZ + 2,
          centerY: 0,
        },
        spawnPoint: [0, 1.65, headerZ + 4.2],
        accentHex: photo.dominantHex,
        photoCount: 1,
      });
      row += 0.48;
      lastKey = key;
    }
    const x = (col - (columns - 1) / 2) * pitchX;
    const z = -row * pitchZ;
    placements.push({
      photoId: photo.id,
      position: [x, 1.62, z],
      rotation: [0, 0, 0],
      normal: [0, 0, 1],
      scale: getPhotoScale(photo, size),
      isBillboard: resolveBillboardFlag(false, billboardMode),
      phase: col * 0.35 + row * 0.2,
      roomLabel: monthLabelOf(photo),
      accentColor: photo.dominantHex,
    });
    col += 1;
    if (col >= columns) {
      col = 0;
      row += 1;
    }
  }

  const depth = Math.max(row, 1) * pitchZ + 12;
  const width = Math.max(columns * pitchX + 6, 10);
  const midZ = -Math.max(row - 1, 0) * pitchZ * 0.5;
  const blocks: Block3D[] = [
    { position: [0, -0.04, midZ], size: [width, 0.06, depth], solid: false, color: 'floor' },
    { position: [0, 0.015, midZ], size: [1.3, 0.025, depth], solid: false, color: 'path' },
  ];

  return {
    worldId: 'runway',
    spawnPosition: [0, 1.65, 5],
    spawnLookAt: [0, 1.65, -10],
    spawnYaw: 0,
    placements,
    rooms,
    walls: [],
    blocks,
    signs,
  };
}
