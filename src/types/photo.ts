export type SupportedExtension = 'jpg' | 'jpeg' | 'png' | 'webp' | 'gif';

export type ColorLabel = 'none' | 'red' | 'amber' | 'emerald' | 'azure' | 'violet';

export interface ExifDetails {
  cameraMake?: string;
  cameraModel?: string;
  lensModel?: string;
  iso?: number;
  aperture?: string;
  shutterSpeed?: string;
  focalLength?: string;
  gpsLat?: number;
  gpsLng?: number;
  locationName?: string;
}

export interface DominantHSL {
  h: number; // 0..360
  s: number; // 0..100
  l: number; // 0..100
}

export interface PhotoItem {
  id: string;
  fileName: string;
  filePath: string;
  folderName: string;
  folderPath: string;
  extension: SupportedExtension;
  fileSizeBytes: number;
  width: number;
  height: number;
  aspectRatio: number;
  dateTaken: string; // ISO string or '' if undated
  year: number | null;
  month: number | null; // 1..12
  day: number | null; // 1..31
  isOnThisDay: boolean;
  title: string;
  description: string;
  favorite: boolean;
  rating: number; // 0..5
  colorLabel: ColorLabel;
  tags: string[];
  dominantHex: string;
  dominantHsl: DominantHSL;
  secondaryHex?: string;
  exif: ExifDetails;
  thumb256Url?: string;
  thumb1024Url?: string;
  fullUrl?: string;
  isAnimatedGif?: boolean;
  isDemo?: boolean;
  hasOriginalBackup?: boolean;
}

export type WorldId = 'gallery' | 'space' | 'timeline' | 'maze';

export type SpaceClusterMode =
  | 'color-vibe'
  | 'folder-galaxies'
  | 'chrono-spiral'
  | 'deep-scatter';

export type MazeSubMode = 'labyrinth' | 'hallway';

export type FrameStyle = 'classic-mat' | 'frameless' | 'obsidian' | 'halo';

export type BillboardMode = 'recommended' | 'always-billboard' | 'always-flat';

export interface PhotoMetadataPatch {
  newFileName?: string;
  title?: string;
  description?: string;
  favorite?: boolean;
  rating?: number;
  colorLabel?: ColorLabel;
  tags?: string[];
  dateTaken?: string;
}

export interface UndoRecord {
  id: string;
  timestamp: string;
  photoId: string;
  summary: string;
  previousFilePath: string;
  currentFilePath: string;
  previousState: Partial<PhotoItem>;
  backupFilePath?: string;
}

export interface AppSettings {
  frameStyle: FrameStyle;
  dynamicRoomLighting: boolean;
  billboardMode: BillboardMode;
  readOnlyMode: boolean;
  keepOriginalBackups: boolean;
  writeXmpSidecar: boolean;
  moveSpeed: number;
  mouseSensitivity: number;
  fov: number;
  autoTourIntervalSec: number;
  showCaptionsIn3D: boolean;
}

export interface WorldPlacement {
  photoId: string;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: [number, number];
  isBillboard: boolean;
  roomLabel?: string;
  yearHouse?: number | 'undated';
  monthRoom?: number;
  accentColor?: string;
}

export interface RoomDescriptor {
  id: string;
  title: string;
  subtitle?: string;
  bounds: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    centerY: number;
  };
  spawnPoint: [number, number, number];
  accentHex: string;
  photoCount: number;
  year?: number | 'undated';
  month?: number;
}
