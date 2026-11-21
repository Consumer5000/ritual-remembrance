export type SupportedExtension =
  | 'jpg'
  | 'jpeg'
  | 'png'
  | 'webp'
  | 'gif'
  | 'mp4'
  | 'm4v'
  | 'mov'
  | 'webm'
  | 'mkv'
  | 'ogv';

export type MediaType = 'image' | 'video';

export type MediaFilter = 'all' | 'photos' | 'videos' | 'gifs';

export const VIDEO_EXTENSIONS: SupportedExtension[] = ['mp4', 'm4v', 'mov', 'webm', 'mkv', 'ogv'];
export const IMAGE_EXTENSIONS: SupportedExtension[] = ['jpg', 'jpeg', 'png', 'webp', 'gif'];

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
  hasOriginalBackup?: boolean;
  mediaType: MediaType;
  durationSec?: number;
  hasAudio?: boolean;
  /** True while a poster/thumbnail still has to be generated in the renderer (videos, GIF, WebP). */
  needsThumb?: boolean;
  /** True when the video codec can't be decoded by Chromium (e.g. some HEVC/ProRes files). */
  unplayable?: boolean;
}

/**
 * The 7 unified 3D worlds combining Monarch Plaza (Drift Hall) and Ritual Remembrance:
 *  1. gallery  — Enfilade Museum Rooms (with ceilings, cut-out door lintels & runner path)
 *  2. doorways — Doorway Halls (folders & subfolders as physical walk-through portals)
 *  3. tunnel   — Infinite Vortex Tunnel (360° seamless looping ring tunnel)
 *  4. space    — Aether Expanse (6-DOF flight: Free Float, 3D Color/Vibe, Helix Spiral, Folder Galaxies)
 *  5. timeline — Timeline Town (Houses by Year, 12 Month Rooms, Undated Shed)
 *  6. maze     — Carved Labyrinth (Recursive-backtracker DFS maze with Flashlight + Endless Hallway)
 *  7. runway   — Chronological Date Runway (Open grid with floating serif month headers)
 */
export type WorldId =
  | 'gallery'
  | 'doorways'
  | 'tunnel'
  | 'space'
  | 'timeline'
  | 'maze'
  | 'runway';

export type SurfaceMode = '3d' | 'index';

export type SpaceClusterMode =
  | 'float'
  | 'color-vibe'
  | 'spiral'
  | 'folder-galaxies';

export type GalleryGroupBy = 'folder' | 'date';

export type SortKey = 'oldest' | 'newest' | 'name' | 'folder';

export type MazeSubMode = 'labyrinth' | 'hallway';

export type FrameStyle = 'classic-mat' | 'frameless' | 'obsidian' | 'halo';

export type BillboardMode = 'recommended' | 'always-billboard' | 'always-flat';

export type LookMode = 'natural' | 'dream';

export interface PhotoUserMark {
  hidden?: boolean;
  albums?: string[];
}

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
  lookMode: LookMode;
  dynamicRoomLighting: boolean;
  billboardMode: BillboardMode;
  readOnlyMode: boolean;
  keepOriginalBackups: boolean;
  writeXmpSidecar: boolean;
  moveSpeed: number;
  mouseSensitivity: number;
  fov: number;
  fogDensity: number;
  photoScale: number;
  runwayColumns: number;
  autoGlide: boolean;
  showFilmstrip: boolean;
  showMinimap: boolean;
  autoTourIntervalSec: number;
  showCaptionsIn3D: boolean;
  /** Include video files (mp4, mov, webm, mkv...) in the worlds. */
  showVideos: boolean;
  /** Include GIF files in the worlds. */
  showGifs: boolean;
  /** Animate GIFs / animated WebP on the walls (off = still first frame). */
  animateGifs: boolean;
  /** Videos near you play automatically (off = they play only while you aim at them). */
  autoplayVideos: boolean;
  /** Video sound comes from the frame's position in 3D. */
  spatialAudio: boolean;
  videoVolume: number;
  /** How many videos may play at once (GPU decode budget). */
  maxLiveVideos: number;
  cinematicBloom: boolean;
  collideWithWalls: boolean;
  /** Doorway Halls: split folders with lots of files into Year / Month doorways. */
  autoSplitLargeFolders: boolean;
}

export interface WorldPlacement {
  photoId: string;
  position: [number, number, number];
  rotation: [number, number, number];
  /** Optional unit surface normal (used for precise focus fly-to and twin loop clones). */
  normal?: [number, number, number];
  scale: [number, number];
  isBillboard: boolean;
  phase?: number;
  roomLabel?: string;
  yearHouse?: number | 'undated';
  monthRoom?: number;
  accentColor?: string;
}

export type BlockColorKind = 'wall' | 'floor' | 'ceiling' | 'path' | 'trim';

/** Instanced axis-aligned architectural block (Monarch-style fast rooms, ceilings, door lintels, and maze walls). */
export interface Block3D {
  position: [number, number, number];
  size: [number, number, number];
  solid: boolean;
  color: BlockColorKind;
  accentHex?: string;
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
