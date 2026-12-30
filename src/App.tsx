import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Building2,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Compass,
  Disc,
  DoorOpen,
  Eye,
  EyeOff,
  Film,
  FolderOpen,
  FolderPlus,
  Frame,
  GitBranch,
  Grid,
  Heart,
  Landmark,
  Orbit,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AppSettings,
  BillboardMode,
  FrameStyle,
  GalleryGroupBy,
  LookMode,
  MazeSubMode,
  MediaFilter,
  PhotoItem,
  PhotoMetadataPatch,
  PhotoUserMark,
  SortKey,
  SpaceClusterMode,
  SurfaceMode,
  UndoRecord,
  WorldId,
  WorldPlacement,
} from './types/photo';
import {
  buildDoorwayWorld,
  buildGalleryWorld,
  buildMazeWorld,
  buildRunwayWorld,
  buildSpaceWorld,
  buildTimelineTownWorld,
  buildTunnelWorld,
} from './worlds/worldLayouts';
import { buildFolderTree } from './worlds/folderTree';
import { Canvas3DWorld } from './components/Canvas3DWorld';
import { PhotoInspectorModal } from './components/PhotoInspectorModal';
import { MinimapRadar } from './components/MinimapRadar';
import { UpdateModal, RitualUpdateStatus } from './components/UpdateModal';
import {
  extractFilesFromDataTransfer,
  processBrowserFileList,
} from './utils/browserFolderLoader';
import { sharedTextureStreamer } from './utils/textureStreamer';
import {
  captureVideoFrame,
  createTaskQueue,
  generateThumbForMedia,
  toPayload,
} from './utils/mediaThumbnailer';

declare global {
  interface Window {
    ritualAPI?: {
      isDesktopApp: boolean;
      getPathForFile?: (file: File) => string;
      getInitialState: () => Promise<{
        folders: string[];
        photos: PhotoItem[];
        undoStack: UndoRecord[];
      }>;
      selectFolder: () => Promise<{
        folders: string[];
        photos: PhotoItem[];
        undoStack: UndoRecord[];
      } | null>;
      addFolderPaths: (folderPaths: string[]) => Promise<{
        folders: string[];
        photos: PhotoItem[];
        undoStack: UndoRecord[];
      } | null>;
      removeFolder: (folderPath: string) => Promise<{
        folders: string[];
        photos: PhotoItem[];
        undoStack: UndoRecord[];
      } | null>;
      updatePhoto: (
        photoId: string,
        patch: PhotoMetadataPatch,
        options: { keepOriginalBackup?: boolean; writeXmpSidecar?: boolean }
      ) => Promise<{ updated: PhotoItem; undoStack: UndoRecord[] }>;
      saveGeneratedThumb: (
        photoId: string,
        payload: {
          thumb256Base64: string;
          thumb1024Base64: string;
          dominantHex: string;
          secondaryHex?: string;
          dominantHsl: { h: number; s: number; l: number };
          width?: number;
          height?: number;
          durationSec?: number;
          unplayable?: boolean;
        }
      ) => Promise<{ updated?: PhotoItem } | PhotoItem>;
      undo: () => Promise<{
        restored?: PhotoItem;
        removedPhotoId?: string;
        undoStack: UndoRecord[];
      }>;
      showInExplorer: (filePath: string) => Promise<boolean>;
      openExternalApp: (filePath: string) => Promise<boolean>;
      checkUpdates: () => Promise<RitualUpdateStatus>;
      applyUpdate: () => Promise<{ ok: boolean; updatedToSha: string; message: string; needsRestart: boolean }>;
      installDesktopShortcut: () => Promise<{ ok: boolean; message: string }>;
      onUpdateProgress: (cb: (data: { message: string }) => void) => () => void;
      onScanProgress: (
        cb: (data: { folder: string; scanned: number; total: number }) => void
      ) => () => void;
    };
  }
}

const SETTINGS_STORAGE_KEY = 'ritual_remembrance_settings_v3';
const MARKS_STORAGE_KEY = 'ritual_remembrance_user_marks_v1';

const DEFAULT_SETTINGS: AppSettings = {
  frameStyle: 'classic-mat',
  lookMode: 'natural',
  dynamicRoomLighting: true,
  billboardMode: 'recommended',
  readOnlyMode: false,
  keepOriginalBackups: true,
  writeXmpSidecar: false,
  moveSpeed: 7.5,
  mouseSensitivity: 1.0,
  fov: 68,
  fogDensity: 0.012,
  photoScale: 1.7,
  runwayColumns: 6,
  autoGlide: false,
  showFilmstrip: true,
  showMinimap: true,
  autoTourIntervalSec: 6,
  showCaptionsIn3D: true,
  showVideos: true,
  showGifs: true,
  animateGifs: true,
  autoplayVideos: true,
  spatialAudio: true,
  videoVolume: 0.65,
  maxLiveVideos: 6,
  cinematicBloom: true,
  collideWithWalls: true,
  autoSplitLargeFolders: true,
};

function loadInitialSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

interface StoredMarksState {
  marks: Record<string, PhotoUserMark>;
  albums: string[];
}

function loadInitialMarks(): StoredMarksState {
  try {
    const raw = localStorage.getItem(MARKS_STORAGE_KEY);
    if (!raw) return { marks: {}, albums: [] };
    const parsed = JSON.parse(raw);
    return {
      marks: parsed?.marks || {},
      albums: Array.isArray(parsed?.albums) ? parsed.albums : [],
    };
  } catch {
    return { marks: {}, albums: [] };
  }
}

function formatDurationShort(sec?: number): string {
  if (!sec || !Number.isFinite(sec)) return '';
  const total = Math.round(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const App: React.FC = () => {
  const isDesktopApp = Boolean(window.ritualAPI?.isDesktopApp);

  // Clean folder-first state — no fake demo photos on launch
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [folders, setFolders] = useState<string[]>([]);
  const [undoStack, setUndoStack] = useState<UndoRecord[]>([]);
  const [scanStatus, setScanStatus] = useState<string | null>(null);
  const [isInitialLoading, setIsInitialLoading] = useState<boolean>(isDesktopApp);
  const [isDragOver, setIsDragOver] = useState(false);
  const dragDepthRef = useRef(0);
  const [pastedPathDraft, setPastedPathDraft] = useState('');
  const [folderFeedback, setFolderFeedback] = useState<string | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const showFolderFeedback = useCallback((msg: string) => {
    setFolderFeedback(msg);
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setFolderFeedback(null);
      feedbackTimerRef.current = null;
    }, 5000);
  }, []);
  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  // Custom Albums & Hidden marks persisted locally (Monarch Plaza feature)
  const [userMarksState, setUserMarksState] = useState<StoredMarksState>(loadInitialMarks);
  useEffect(() => {
    try {
      localStorage.setItem(MARKS_STORAGE_KEY, JSON.stringify(userMarksState));
    } catch {
      // ignore
    }
  }, [userMarksState]);

  // Active 3D World, Surface Mode (3D vs 2D Contact Sheet), & Sub-Modes
  const [worldId, setWorldId] = useState<WorldId>('gallery');
  const [surfaceMode, setSurfaceMode] = useState<SurfaceMode>('3d');
  const [galleryGroupBy, setGalleryGroupBy] = useState<GalleryGroupBy>('date');
  const [spaceClusterMode, setSpaceClusterMode] = useState<SpaceClusterMode>('float');
  const [mazeSubMode, setMazeSubMode] = useState<MazeSubMode>('labyrinth');
  const [zenHudHidden, setZenHudHidden] = useState(false);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<RitualUpdateStatus | null>(null);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [applyingUpdate, setApplyingUpdate] = useState(false);
  const [updateProgressMsg, setUpdateProgressMsg] = useState<string | null>(null);
  const [updateErrorMsg, setUpdateErrorMsg] = useState<string | null>(null);

  // World 2: Doorway Halls state
  const [doorwayNodeId, setDoorwayNodeId] = useState<string>('folder:root');
  const [arrivalFromChildId, setArrivalFromChildId] = useState<string | null>(null);
  const [isDoorwayFading, setIsDoorwayFading] = useState(false);
  const pendingPhotoTeleportRef = useRef<string | null>(null);

  // Guided Auto-Tour ("Screensaver Mode")
  const [isAutoTourActive, setIsAutoTourActive] = useState(false);
  const [autoTourPhoto, setAutoTourPhoto] = useState<PhotoItem | null>(null);

  // Player live telemetry for Minimap, Compass & Header
  const [playerPosition, setPlayerPosition] = useState<[number, number, number]>([
    0, 1.65, 6,
  ]);
  const [playerYaw, setPlayerYaw] = useState(0);
  const [compassHeading, setCompassHeading] = useState('N');
  const [currentRoomTitle, setCurrentRoomTitle] = useState('Enfilade Sanctuary');

  // Hovered, Focused (Filmstrip scrubber), & Selected (Modal Inspector) Photo
  const [hoveredInfo, setHoveredInfo] = useState<{
    photo: PhotoItem;
    placement: WorldPlacement;
  } | null>(null);
  const [focusedPhotoId, setFocusedPhotoId] = useState<string | null>(null);
  const [selectedPhotoId, setSelectedPhotoId] = useState<string | null>(null);

  // Side Drawers
  const [activeDrawer, setActiveDrawer] = useState<
    'none' | 'library' | 'folders' | 'onThisDay' | 'settings'
  >('none');

  // Search, Sort & Filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('oldest');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [filterFavoritesOnly, setFilterFavoritesOnly] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [filterFolder, setFilterFolder] = useState<string>('all');
  const [filterTag, setFilterTag] = useState<string | null>(null);
  const [filterAlbum, setFilterAlbum] = useState<string | null>(null);
  const [filterMinRating, setFilterMinRating] = useState<number>(0);
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>('all');

  // Teleport request state
  const [teleportTarget, setTeleportTarget] = useState<{
    position: [number, number, number];
    lookAt: [number, number, number];
    nonce: number;
  } | null>(null);

  // App Settings persisted in localStorage
  const [settings, setSettings] = useState<AppSettings>(loadInitialSettings);
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore
    }
  }, [settings]);

  const browserDirInputRef = useRef<HTMLInputElement | null>(null);

  // Load saved folders/photos if running in Electron Desktop mode
  useEffect(() => {
    if (!window.ritualAPI) {
      setIsInitialLoading(false);
      return;
    }
    window.ritualAPI
      .getInitialState()
      .then((state) => {
        setFolders(state.folders || []);
        setUndoStack(state.undoStack || []);
        if (state.photos && state.photos.length > 0) {
          setPhotos(state.photos);
        }
      })
      .catch((err: any) => {
        showFolderFeedback(`Failed to load saved library: ${String(err?.message || err)}`);
      })
      .finally(() => setIsInitialLoading(false));

    const unsub = window.ritualAPI.onScanProgress((data) => {
      setScanStatus(`Indexing ${data.scanned} / ${data.total} items...`);
      if (data.scanned >= data.total) {
        setTimeout(() => setScanStatus(null), 1200);
      }
    });
    return unsub;
  }, [showFolderFeedback]);

  // Global Drag-and-Drop Folder ingestion (works on Welcome Stage and inside 3D worlds)
  useEffect(() => {
    const hasFiles = (e: DragEvent) =>
      Array.from(e.dataTransfer?.types || []).includes('Files');

    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setIsDragOver(true);
    };
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
    };
    const onDragLeave = () => {
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setIsDragOver(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsDragOver(false);
      if (!e.dataTransfer) return;

      void (async () => {
        try {
          setScanStatus('Reading dropped folder...');
          const { files, nativeFolderPaths } = await extractFilesFromDataTransfer(
            e.dataTransfer!
          );
          if (window.ritualAPI?.addFolderPaths && nativeFolderPaths.length > 0) {
            const res = await window.ritualAPI.addFolderPaths(nativeFolderPaths);
            setScanStatus(null);
            if (res && res.photos.length > 0) {
              queuedThumbIdsRef.current.clear();
              setPhotos(res.photos);
              setFolders(res.folders);
              setUndoStack(res.undoStack || []);
            } else {
              showFolderFeedback('No supported photos or videos were found in the dropped folder.');
            }
            return;
          }
          if (files.length > 0) {
            const { folderName, photos: loaded } = await processBrowserFileList(
              files,
              (done, total) => {
                setScanStatus(`Indexing ${done} / ${total} items...`);
              }
            );
            setScanStatus(null);
            if (loaded.length > 0) {
              queuedThumbIdsRef.current.clear();
              setPhotos(loaded);
              setFolders([folderName]);
            } else {
              showFolderFeedback('No supported photos or videos were found in the dropped files.');
            }
          } else {
            setScanStatus(null);
            showFolderFeedback('No readable folder or media files were found in that drop.');
          }
        } catch (err: any) {
          setScanStatus(null);
          showFolderFeedback(`Could not open dropped folder: ${String(err?.message || err)}`);
        }
      })();
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [showFolderFeedback]);

  // Background thumbnail/poster generator for videos, GIFs, and WebP
  const thumbQueueRef = useRef(createTaskQueue(2));
  const queuedThumbIdsRef = useRef(new Set<string>());
  const pendingThumbPatchesRef = useRef(new Map<string, Partial<PhotoItem>>());

  useEffect(() => {
    const flushTimer = window.setInterval(() => {
      if (pendingThumbPatchesRef.current.size === 0) return;
      const batch = new Map(pendingThumbPatchesRef.current);
      pendingThumbPatchesRef.current.clear();
      setPhotos((prev) =>
        prev.map((p) => {
          const patch = batch.get(p.id);
          return patch ? { ...p, ...patch } : p;
        })
      );
      for (const id of batch.keys()) {
        sharedTextureStreamer.invalidatePhoto(id);
      }
    }, 1000);
    return () => clearInterval(flushTimer);
  }, []);

  useEffect(() => {
    for (const p of photos) {
      if (!p.needsThumb || !p.fullUrl) continue;
      if (queuedThumbIdsRef.current.has(p.id)) continue;
      queuedThumbIdsRef.current.add(p.id);
      thumbQueueRef.current.push(async () => {
        const gen = await generateThumbForMedia(p.fullUrl!, p.mediaType, p.fileName);
        if (window.ritualAPI) {
          try {
            const payload = {
              ...toPayload(gen),
              dominantHex: gen.dominantHex,
              secondaryHex: gen.secondaryHex,
              dominantHsl: gen.dominantHsl,
              width: gen.width,
              height: gen.height,
              durationSec: gen.durationSec,
              unplayable: gen.unplayable,
            };
            const res = await window.ritualAPI.saveGeneratedThumb(p.id, payload);
            const updated = (res as any)?.updated ?? ((res as any)?.id ? (res as any) : null);
            if (updated) {
              pendingThumbPatchesRef.current.set(p.id, updated);
              return;
            }
          } catch {
            // Fall through to in-memory dataURL patch
          }
        }
        pendingThumbPatchesRef.current.set(p.id, {
          thumb256Url: gen.thumb256,
          thumb1024Url: gen.thumb1024,
          dominantHex: gen.dominantHex,
          secondaryHex: gen.secondaryHex,
          dominantHsl: gen.dominantHsl,
          width: gen.width || p.width,
          height: gen.height || p.height,
          aspectRatio: Number(
            ((gen.width || p.width) / Math.max(1, gen.height || p.height)).toFixed(4)
          ),
          durationSec: gen.durationSec ?? p.durationSec,
          unplayable: gen.unplayable,
          needsThumb: false,
        });
      });
    }
  }, [photos]);

  const handleCaptureVideoPoster = useCallback(
    async (photoId: string, videoEl: HTMLVideoElement) => {
      const gen = captureVideoFrame(videoEl);
      if (!gen) return;
      if (window.ritualAPI) {
        try {
          const res = await window.ritualAPI.saveGeneratedThumb(photoId, {
            ...toPayload(gen),
            dominantHex: gen.dominantHex,
            secondaryHex: gen.secondaryHex,
            dominantHsl: gen.dominantHsl,
            width: gen.width,
            height: gen.height,
            durationSec: gen.durationSec,
          });
          const updated = (res as any)?.updated ?? ((res as any)?.id ? (res as any) : null);
          if (updated) {
            sharedTextureStreamer.invalidatePhoto(photoId);
            setPhotos((prev) => prev.map((p) => (p.id === photoId ? updated : p)));
            return;
          }
        } catch {
          // fall through
        }
      }
      sharedTextureStreamer.invalidatePhoto(photoId);
      setPhotos((prev) =>
        prev.map((p) =>
          p.id === photoId
            ? {
                ...p,
                thumb256Url: gen.thumb256,
                thumb1024Url: gen.thumb1024,
                dominantHex: gen.dominantHex,
                secondaryHex: gen.secondaryHex,
                dominantHsl: gen.dominantHsl,
              }
            : p
        )
      );
    },
    []
  );

  const photosById = useMemo(() => {
    const map = new Map<string, PhotoItem>();
    for (const p of photos) {
      map.set(p.id, p);
    }
    return map;
  }, [photos]);

  // Filter & Sort pipeline (combining Ritual + Monarch filters)
  const filteredPhotos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const fromMs = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : 0;
    const toMs = dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : 0;

    const list = photos.filter((p) => {
      const mark = userMarksState.marks[p.id];
      if (!showHidden && mark?.hidden) return false;
      if (!settings.showVideos && p.mediaType === 'video') return false;
      if (!settings.showGifs && p.extension === 'gif') return false;
      if (mediaFilter === 'photos' && (p.mediaType === 'video' || p.extension === 'gif')) {
        return false;
      }
      if (mediaFilter === 'videos' && p.mediaType !== 'video') return false;
      if (mediaFilter === 'gifs' && p.extension !== 'gif' && !p.isAnimatedGif) return false;
      if (filterFavoritesOnly && !p.favorite) return false;
      if (filterFolder !== 'all' && p.folderName !== filterFolder) return false;
      if (filterTag && !p.tags.includes(filterTag)) return false;
      if (filterAlbum && !mark?.albums?.includes(filterAlbum)) return false;
      if (filterMinRating > 0 && p.rating < filterMinRating) return false;

      if (fromMs > 0 || toMs > 0) {
        const t = p.dateTaken ? new Date(p.dateTaken).getTime() : 0;
        if (!t || Number.isNaN(t)) return false;
        if (fromMs > 0 && t < fromMs) return false;
        if (toMs > 0 && t > toMs) return false;
      }

      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.fileName.toLowerCase().includes(q) ||
        p.folderName.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q)) ||
        (p.year && String(p.year).includes(q))
      );
    });

    list.sort((a, b) => {
      if (sortKey === 'name') return a.fileName.localeCompare(b.fileName);
      if (sortKey === 'folder') {
        const cmp = a.folderName.localeCompare(b.folderName);
        return cmp !== 0 ? cmp : (a.dateTaken || '').localeCompare(b.dateTaken || '');
      }
      const da = a.dateTaken || '';
      const db = b.dateTaken || '';
      if (!da && !db) return a.fileName.localeCompare(b.fileName);
      if (!da) return 1;
      if (!db) return -1;
      return sortKey === 'newest' ? db.localeCompare(da) : da.localeCompare(db);
    });

    return list;
  }, [
    photos,
    userMarksState.marks,
    showHidden,
    settings.showVideos,
    settings.showGifs,
    mediaFilter,
    searchQuery,
    sortKey,
    dateFrom,
    dateTo,
    filterFavoritesOnly,
    filterFolder,
    filterTag,
    filterAlbum,
    filterMinRating,
  ]);

  // Layout signature so favoriting/rating/thumbnail updates don't rebuild the 3D world
  const layoutSignature = useMemo(() => {
    const includeHue = worldId === 'space' && spaceClusterMode === 'color-vibe';
    return [
      sortKey,
      galleryGroupBy,
      settings.photoScale.toFixed(2),
      settings.runwayColumns,
      filteredPhotos
        .map(
          (p) =>
            `${p.id}:${p.dateTaken}:${p.folderPath}:${p.aspectRatio}${
              includeHue ? `:${p.dominantHex}` : ''
            }`
        )
        .join('|'),
    ].join('::');
  }, [
    filteredPhotos,
    worldId,
    spaceClusterMode,
    sortKey,
    galleryGroupBy,
    settings.photoScale,
    settings.runwayColumns,
  ]);

  const stablePhotosForLayoutRef = useRef<PhotoItem[]>(filteredPhotos);
  const lastLayoutSigRef = useRef<string>('');
  if (lastLayoutSigRef.current !== layoutSignature) {
    lastLayoutSigRef.current = layoutSignature;
    stablePhotosForLayoutRef.current = filteredPhotos;
  }
  const layoutPhotos = stablePhotosForLayoutRef.current;

  // Folder Tree for World 2 (Doorway Halls)
  const folderTree = useMemo(
    () =>
      buildFolderTree(layoutPhotos, {
        autoSplit: settings.autoSplitLargeFolders,
        threshold: 60,
      }),
    [layoutSignature, settings.autoSplitLargeFolders]
  );

  useEffect(() => {
    if (!folderTree.nodes.has(doorwayNodeId)) {
      setDoorwayNodeId(folderTree.rootId);
      setArrivalFromChildId(null);
    }
  }, [folderTree, doorwayNodeId]);

  const handleEnterDoorway = useCallback(
    (targetNodeId: string, isBack?: boolean) => {
      if (!folderTree.nodes.has(targetNodeId)) return;
      setIsAutoTourActive(false);
      setIsDoorwayFading(true);
      const prevNodeId = doorwayNodeId;
      window.setTimeout(() => {
        setArrivalFromChildId(isBack ? prevNodeId : null);
        setDoorwayNodeId(targetNodeId);
        window.setTimeout(() => setIsDoorwayFading(false), 180);
      }, 140);
    },
    [folderTree, doorwayNodeId]
  );

  // Build active 3D world layout across all 7 worlds
  const worldLayout = useMemo(() => {
    switch (worldId) {
      case 'gallery':
        return buildGalleryWorld(
          layoutPhotos,
          settings.billboardMode,
          galleryGroupBy,
          settings.photoScale
        );
      case 'doorways':
        return buildDoorwayWorld(
          layoutPhotos,
          folderTree,
          doorwayNodeId,
          arrivalFromChildId,
          settings.billboardMode,
          settings.photoScale
        );
      case 'tunnel':
        return buildTunnelWorld(
          layoutPhotos,
          settings.billboardMode,
          settings.photoScale
        );
      case 'space':
        return buildSpaceWorld(
          layoutPhotos,
          spaceClusterMode,
          settings.billboardMode,
          settings.photoScale
        );
      case 'timeline':
        return buildTimelineTownWorld(
          layoutPhotos,
          settings.billboardMode,
          settings.photoScale
        );
      case 'maze':
        return buildMazeWorld(
          layoutPhotos,
          mazeSubMode,
          settings.billboardMode,
          settings.photoScale
        );
      case 'runway':
        return buildRunwayWorld(
          layoutPhotos,
          settings.billboardMode,
          settings.runwayColumns,
          settings.photoScale
        );
    }
  }, [
    worldId,
    layoutSignature,
    galleryGroupBy,
    spaceClusterMode,
    mazeSubMode,
    settings.billboardMode,
    settings.photoScale,
    settings.runwayColumns,
    folderTree,
    doorwayNodeId,
    arrivalFromChildId,
  ]);

  const flyToPlacement = useCallback((pl: WorldPlacement) => {
    setIsAutoTourActive(false);
    setSurfaceMode('3d');
    const [px, py, pz] = pl.position;
    const dist = Math.max(2.2, pl.scale[1] * 1.45);
    if (pl.isBillboard) {
      setTeleportTarget({
        position: [px, py, pz + dist],
        lookAt: [px, py, pz],
        nonce: Date.now(),
      });
    } else if (pl.normal) {
      const [nx, ny, nz] = pl.normal;
      setTeleportTarget({
        position: [px + nx * dist, py + ny * dist, pz + nz * dist],
        lookAt: [px, py, pz],
        nonce: Date.now(),
      });
    } else {
      const rotY = pl.rotation[1];
      const nx = Math.sin(rotY);
      const nz = Math.cos(rotY);
      setTeleportTarget({
        position: [px + nx * dist, 1.65, pz + nz * dist],
        lookAt: [px, py, pz],
        nonce: Date.now(),
      });
    }
  }, []);

  const handleTeleportToPhoto = useCallback(
    (photoId: string) => {
      setFocusedPhotoId(photoId);
      setSurfaceMode('3d');
      if (worldId === 'doorways') {
        const targetNode = folderTree.photoToNodeId.get(photoId);
        if (targetNode && targetNode !== doorwayNodeId) {
          pendingPhotoTeleportRef.current = photoId;
          setArrivalFromChildId(null);
          setDoorwayNodeId(targetNode);
          return;
        }
      }
      const pl = worldLayout.placements.find((x) => x.photoId === photoId);
      if (pl) flyToPlacement(pl);
    },
    [worldId, folderTree, doorwayNodeId, worldLayout, flyToPlacement]
  );

  useEffect(() => {
    const pendingId = pendingPhotoTeleportRef.current;
    if (!pendingId) return;
    const pl = worldLayout.placements.find((x) => x.photoId === pendingId);
    if (pl) {
      pendingPhotoTeleportRef.current = null;
      flyToPlacement(pl);
    }
  }, [worldLayout, flyToPlacement]);

  const handleStepFocus = useCallback(
    (delta: number) => {
      if (filteredPhotos.length === 0) return;
      const curId = focusedPhotoId || hoveredInfo?.photo.id || filteredPhotos[0].id;
      let idx = filteredPhotos.findIndex((p) => p.id === curId);
      if (idx < 0) idx = 0;
      else idx = (idx + delta + filteredPhotos.length) % filteredPhotos.length;
      handleTeleportToPhoto(filteredPhotos[idx].id);
    },
    [filteredPhotos, focusedPhotoId, hoveredInfo, handleTeleportToPhoto]
  );

  // Global Hotkeys: 1-7 Worlds, I (2D Contact Sheet), H (Zen HUD), E (Focus/Inspect), [ / ] (Step), T (Tour), B (Billboard), M (3D Audio)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'VIDEO') return;
      if (selectedPhotoId) return;

      if (e.key === '1' && !e.shiftKey) {
        setSurfaceMode('3d');
        setWorldId('gallery');
      } else if (e.key === '2' && !e.shiftKey) {
        setSurfaceMode('3d');
        setWorldId('doorways');
      } else if (e.key === '3' && !e.shiftKey) {
        setSurfaceMode('3d');
        setWorldId('tunnel');
      } else if (e.key === '4' && !e.shiftKey) {
        setSurfaceMode('3d');
        setWorldId('space');
      } else if (e.key === '5' && !e.shiftKey) {
        setSurfaceMode('3d');
        setWorldId('timeline');
      } else if (e.key === '6' && !e.shiftKey) {
        setSurfaceMode('3d');
        setWorldId('maze');
      } else if (e.key === '7' && !e.shiftKey) {
        setSurfaceMode('3d');
        setWorldId('runway');
      } else if (e.key === 'i' || e.key === 'I') {
        setSurfaceMode((s) => (s === 'index' ? '3d' : 'index'));
      } else if (e.key === 'h' || e.key === 'H') {
        setZenHudHidden((v) => !v);
      } else if (e.key === 'e' || e.key === 'E') {
        const targetId = hoveredInfo?.photo.id || focusedPhotoId;
        if (targetId) {
          if (hoveredInfo?.photo.id) setSelectedPhotoId(targetId);
          else handleTeleportToPhoto(targetId);
        }
      } else if (e.key === '[') {
        e.preventDefault();
        handleStepFocus(-1);
      } else if (e.key === ']') {
        e.preventDefault();
        handleStepFocus(1);
      } else if (e.key === 't' || e.key === 'T') {
        setIsAutoTourActive((prev) => !prev);
      } else if (e.key === 'm' || e.key === 'M') {
        setSettings((s) => ({ ...s, spatialAudio: !s.spatialAudio }));
      } else if (e.key === 'b' || e.key === 'B') {
        setSettings((s) => ({
          ...s,
          billboardMode:
            s.billboardMode === 'recommended'
              ? 'always-billboard'
              : s.billboardMode === 'always-billboard'
              ? 'always-flat'
              : 'recommended',
        }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedPhotoId, hoveredInfo, focusedPhotoId, handleTeleportToPhoto, handleStepFocus]);

  const uniqueFolderNames = useMemo(
    () => Array.from(new Set(photos.map((p) => p.folderName))),
    [photos]
  );

  const allTagsList = useMemo(() => {
    const s = new Set<string>();
    for (const p of photos) {
      for (const t of p.tags) if (t) s.add(t);
    }
    return Array.from(s).slice(0, 28);
  }, [photos]);

  const onThisDayPhotos = useMemo(
    () =>
      filteredPhotos.filter((p) => p.isOnThisDay).length > 0
        ? filteredPhotos.filter((p) => p.isOnThisDay)
        : filteredPhotos.filter((p) => p.favorite).slice(0, 8),
    [filteredPhotos]
  );

  const handleTeleportToXZ = useCallback(
    (x: number, z: number) => {
      setIsAutoTourActive(false);
      setTeleportTarget({
        position: [x, worldId === 'space' ? playerPosition[1] : 1.65, z],
        lookAt: [x, worldId === 'space' ? playerPosition[1] : 1.65, z - 6],
        nonce: Date.now(),
      });
    },
    [worldId, playerPosition]
  );

  // Custom Albums & Hidden handlers
  const handleToggleHidden = useCallback((photoId: string) => {
    setUserMarksState((prev) => {
      const cur = prev.marks[photoId] || {};
      return {
        ...prev,
        marks: {
          ...prev.marks,
          [photoId]: { ...cur, hidden: !cur.hidden },
        },
      };
    });
  }, []);

  const handleToggleAlbum = useCallback((photoId: string, albumName: string) => {
    setUserMarksState((prev) => {
      const cur = prev.marks[photoId] || {};
      const list = cur.albums || [];
      const nextAlbums = list.includes(albumName)
        ? list.filter((a) => a !== albumName)
        : [...list, albumName];
      return {
        ...prev,
        marks: {
          ...prev.marks,
          [photoId]: { ...cur, albums: nextAlbums },
        },
      };
    });
  }, []);

  const handleCreateAlbum = useCallback((photoId: string, rawName: string) => {
    const clean = rawName.trim().slice(0, 40);
    if (!clean) return;
    setUserMarksState((prev) => {
      const albums = prev.albums.includes(clean) ? prev.albums : [...prev.albums, clean];
      const cur = prev.marks[photoId] || {};
      const list = cur.albums || [];
      const nextPhotoAlbums = list.includes(clean) ? list : [...list, clean];
      return {
        albums,
        marks: {
          ...prev.marks,
          [photoId]: { ...cur, albums: nextPhotoAlbums },
        },
      };
    });
  }, []);

  // Save metadata / rename on disk
  const handleSavePhotoPatch = useCallback(
    async (photoId: string, patch: PhotoMetadataPatch) => {
      const target = photosById.get(photoId);
      if (!target) return;

      if (window.ritualAPI) {
        const res = await window.ritualAPI.updatePhoto(photoId, patch, {
          keepOriginalBackup: settings.keepOriginalBackups,
          writeXmpSidecar: settings.writeXmpSidecar,
        });
        sharedTextureStreamer.invalidatePhoto(photoId);
        setPhotos((prev) =>
          prev.map((p) => (p.id === photoId ? res.updated : p))
        );
        setUndoStack(res.undoStack);
        setSelectedPhotoId(res.updated.id);
        return;
      }

      const prevRecord: UndoRecord = {
        id: `undo-${Date.now()}`,
        timestamp: new Date().toISOString(),
        photoId: target.id,
        summary:
          patch.newFileName && patch.newFileName !== target.fileName
            ? `Renamed "${target.fileName}" → "${patch.newFileName}"`
            : `Updated XMP properties on "${target.fileName}"`,
        previousFilePath: target.filePath,
        currentFilePath: target.filePath,
        previousState: {
          fileName: target.fileName,
          title: target.title,
          description: target.description,
          favorite: target.favorite,
          rating: target.rating,
          colorLabel: target.colorLabel,
          tags: [...target.tags],
          dateTaken: target.dateTaken,
          year: target.year,
          month: target.month,
          day: target.day,
        },
      };

      setUndoStack((prev) => [prevRecord, ...prev].slice(0, 50));

      setPhotos((prev) =>
        prev.map((p) => {
          if (p.id !== photoId) return p;
          const nextDate =
            patch.dateTaken !== undefined ? patch.dateTaken : p.dateTaken;
          const dObj = nextDate ? new Date(nextDate) : null;
          const validDate = dObj && !isNaN(dObj.getTime()) ? dObj : null;

          return {
            ...p,
            fileName: patch.newFileName || p.fileName,
            title: patch.title !== undefined ? patch.title : p.title,
            description:
              patch.description !== undefined ? patch.description : p.description,
            favorite: patch.favorite !== undefined ? patch.favorite : p.favorite,
            rating: patch.rating !== undefined ? patch.rating : p.rating,
            colorLabel:
              patch.colorLabel !== undefined ? patch.colorLabel : p.colorLabel,
            tags: patch.tags !== undefined ? patch.tags : p.tags,
            dateTaken: nextDate,
            year: validDate ? validDate.getFullYear() : null,
            month: validDate ? validDate.getMonth() + 1 : null,
            day: validDate ? validDate.getDate() : null,
          };
        })
      );
      sharedTextureStreamer.invalidatePhoto(photoId);
    },
    [photosById, settings.keepOriginalBackups, settings.writeXmpSidecar]
  );

  const handleQuickActionPhoto = useCallback(
    (
      photo: PhotoItem,
      action: { type: 'favorite' } | { type: 'rating'; rating: number }
    ) => {
      if (settings.readOnlyMode) return;
      if (action.type === 'favorite') {
        handleSavePhotoPatch(photo.id, { favorite: !photo.favorite });
      } else {
        handleSavePhotoPatch(photo.id, { rating: action.rating });
      }
    },
    [handleSavePhotoPatch, settings.readOnlyMode]
  );

  const handleUndo = useCallback(async () => {
    if (undoStack.length === 0) return;
    if (window.ritualAPI) {
      const res = await window.ritualAPI.undo();
      if (res.restored) {
        setPhotos((prev) =>
          prev.map((p) =>
            p.id === res.removedPhotoId || p.id === res.restored!.id
              ? res.restored!
              : p
          )
        );
      }
      setUndoStack(res.undoStack);
      return;
    }

    const [top, ...rest] = undoStack;
    setUndoStack(rest);
    setPhotos((prev) =>
      prev.map((p) =>
        p.id === top.photoId ? ({ ...p, ...top.previousState } as PhotoItem) : p
      )
    );
  }, [undoStack]);

  const handleAddFolderClick = async () => {
    if (window.ritualAPI) {
      try {
        const res = await window.ritualAPI.selectFolder();
        if (!res) return;
        if (res.photos.length > 0) {
          queuedThumbIdsRef.current.clear();
          setPhotos(res.photos);
          setFolders(res.folders);
          setUndoStack(res.undoStack || []);
        } else {
          showFolderFeedback('No supported photos or videos were found in the selected folder.');
        }
      } catch (err: any) {
        setScanStatus(null);
        showFolderFeedback(`Could not open folder: ${String(err?.message || err)}`);
      }
    } else {
      browserDirInputRef.current?.click();
    }
  };

  const handleUsePastedFolderPath = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = pastedPathDraft.trim().replace(/^["']+|["']+$/g, '');
    if (!clean || !window.ritualAPI?.addFolderPaths) return;
    try {
      setScanStatus(`Opening ${clean}...`);
      const res = await window.ritualAPI.addFolderPaths([clean]);
      setScanStatus(null);
      if (res && res.photos.length > 0) {
        queuedThumbIdsRef.current.clear();
        setPhotos(res.photos);
        setFolders(res.folders);
        setUndoStack(res.undoStack || []);
        setPastedPathDraft('');
      } else {
        showFolderFeedback('No supported photos or videos were found at that path.');
      }
    } catch (err: any) {
      setScanStatus(null);
      showFolderFeedback(`Could not open path: ${String(err?.message || err)}`);
    }
  };

  const handleBrowserFolderChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    try {
      setScanStatus(`Scanning ${fileList.length} files...`);
      const { folderName, photos: loaded } = await processBrowserFileList(
        fileList,
        (done, total) => {
          setScanStatus(`Indexing ${done} / ${total} items...`);
        }
      );
      setScanStatus(null);
      if (loaded.length > 0) {
        queuedThumbIdsRef.current.clear();
        setPhotos(loaded);
        setFolders([folderName]);
      } else {
        showFolderFeedback('No supported photos or videos were found in the selected folder.');
      }
    } catch (err: any) {
      setScanStatus(null);
      showFolderFeedback(`Could not scan folder: ${String(err?.message || err)}`);
    } finally {
      e.target.value = '';
    }
  };

  const selectedPhoto = selectedPhotoId ? photosById.get(selectedPhotoId) || null : null;

  const handleInspectorPrevNext = (dir: -1 | 1) => {
    if (!selectedPhotoId || filteredPhotos.length === 0) return;
    const idx = filteredPhotos.findIndex((p) => p.id === selectedPhotoId);
    if (idx === -1) return;
    const nextIdx = (idx + dir + filteredPhotos.length) % filteredPhotos.length;
    setSelectedPhotoId(filteredPhotos[nextIdx].id);
  };

  // Breadcrumb trail for Doorway Halls
  const doorwayBreadcrumbs = useMemo(() => {
    const trail: { id: string; name: string }[] = [];
    let cur = folderTree.nodes.get(doorwayNodeId);
    while (cur) {
      trail.unshift({ id: cur.id, name: cur.name });
      cur = cur.parentId ? folderTree.nodes.get(cur.parentId) : undefined;
    }
    return trail;
  }, [folderTree, doorwayNodeId]);

  const activeDoorwayNode =
    folderTree.nodes.get(doorwayNodeId) || folderTree.nodes.get(folderTree.rootId);

  const videoCount = useMemo(
    () => filteredPhotos.filter((p) => p.mediaType === 'video').length,
    [filteredPhotos]
  );
  const photoCount = filteredPhotos.length - videoCount;

  // Bottom Filmstrip Scrubber window (Monarch Plaza style)
  const activeScrubberIndex = useMemo(() => {
    if (filteredPhotos.length === 0) return 0;
    const targetId = hoveredInfo?.photo.id || focusedPhotoId;
    if (!targetId) return 0;
    const idx = filteredPhotos.findIndex((p) => p.id === targetId);
    return idx >= 0 ? idx : 0;
  }, [filteredPhotos, hoveredInfo, focusedPhotoId]);

  const filmstripThumbs = useMemo(() => {
    if (filteredPhotos.length === 0) return [];
    const maxThumbs = 16;
    if (filteredPhotos.length <= maxThumbs) return filteredPhotos;
    const half = Math.floor(maxThumbs / 2);
    const start = Math.max(
      0,
      Math.min(filteredPhotos.length - maxThumbs, activeScrubberIndex - half)
    );
    return filteredPhotos.slice(start, start + maxThumbs);
  }, [filteredPhotos, activeScrubberIndex]);

  const activeScrubberPhoto = filteredPhotos[activeScrubberIndex] || null;
  const hasLibrary = photos.length > 0;

  const handleCheckUpdates = useCallback(async (silent = false) => {
    if (!window.ritualAPI?.checkUpdates) return;
    if (!silent) {
      setCheckingUpdates(true);
      setUpdateErrorMsg(null);
      setUpdateProgressMsg(null);
    }
    try {
      const res = await window.ritualAPI.checkUpdates();
      setUpdateStatus(res);
    } catch (err: any) {
      if (!silent) setUpdateErrorMsg(String(err?.message || err));
    } finally {
      if (!silent) setCheckingUpdates(false);
    }
  }, []);

  const handleApplyUpdate = useCallback(async () => {
    if (!window.ritualAPI?.applyUpdate) return;
    setApplyingUpdate(true);
    setUpdateErrorMsg(null);
    setUpdateProgressMsg('Starting update from GitHub…');
    try {
      const res = await window.ritualAPI.applyUpdate();
      if (!res.ok) {
        setUpdateErrorMsg(res.message);
        setUpdateProgressMsg(null);
        setApplyingUpdate(false);
      } else {
        setUpdateProgressMsg(res.message);
      }
    } catch (err: any) {
      setUpdateErrorMsg(String(err?.message || err));
      setUpdateProgressMsg(null);
      setApplyingUpdate(false);
    }
  }, []);

  const handleInstallShortcut = useCallback(async () => {
    if (!window.ritualAPI?.installDesktopShortcut) return;
    setUpdateErrorMsg(null);
    try {
      const res = await window.ritualAPI.installDesktopShortcut();
      setUpdateProgressMsg(res.message || 'Desktop shortcut created!');
    } catch (err: any) {
      setUpdateErrorMsg(`Shortcut error: ${String(err?.message || err)}`);
    }
  }, []);

  useEffect(() => {
    if (!isDesktopApp) return;
    const unsub = window.ritualAPI?.onUpdateProgress?.((data) => {
      if (data?.message) setUpdateProgressMsg(data.message);
    });
    const timer = window.setTimeout(() => {
      void handleCheckUpdates(true);
    }, 3000);
    return () => {
      window.clearTimeout(timer);
      unsub?.();
    };
  }, [isDesktopApp, handleCheckUpdates]);

  return (
    <div className="ritual-app-shell">
      <input
        ref={browserDirInputRef}
        type="file"
        multiple
        // @ts-expect-error webkitdirectory is standard in Chromium/Desktop browsers
        webkitdirectory="true"
        style={{ display: 'none' }}
        onChange={handleBrowserFolderChange}
      />

      {/* Top Indeterminate / Determinate Load Meter Bar */}
      {scanStatus && (
        <div className="top-load-meter" role="progressbar" aria-label={scanStatus}>
          <div className="top-load-meter-fill" />
        </div>
      )}

      {folderFeedback && (
        <div className="folder-feedback-toast" role="status" aria-live="polite">
          <span>{folderFeedback}</span>
          <button
            type="button"
            onClick={() => setFolderFeedback(null)}
            aria-label="Dismiss message"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Main 3D WebGL2 Canvas */}
      <Canvas3DWorld
        layout={worldLayout}
        photosById={photosById}
        worldId={worldId}
        spaceClusterMode={spaceClusterMode}
        mazeSubMode={mazeSubMode}
        settings={settings}
        isAutoTourActive={isAutoTourActive}
        isUiBlocked={Boolean(
          selectedPhoto || updateModalOpen || surfaceMode === 'index' || !hasLibrary
        )}
        teleportTarget={teleportTarget}
        onSelectPhoto={(p) => setSelectedPhotoId(p.id)}
        onHoverPhoto={(p, pl) =>
          setHoveredInfo(p && pl ? { photo: p, placement: pl } : null)
        }
        onQuickActionPhoto={handleQuickActionPhoto}
        onOpenOnThisDayModal={() => setActiveDrawer('onThisDay')}
        onPlayerTransformChange={(pos, yaw, roomTitle, heading) => {
          setPlayerPosition(pos);
          setPlayerYaw(yaw);
          setCurrentRoomTitle(roomTitle);
          setCompassHeading(heading);
        }}
        onAutoTourPhotoChange={setAutoTourPhoto}
        onEnterDoorway={handleEnterDoorway}
      />

      {/* Subtle Center Aiming Dot (Monarch Plaza style) */}
      {hasLibrary && surfaceMode === '3d' && !selectedPhoto && (
        <div className="center-aim-dot" />
      )}

      {/* Doorway portal transition veil */}
      <div className={`doorway-fade-veil ${isDoorwayFading ? 'visible' : ''}`} />

      {/* Top Architectural Navigation HUD (Hidden in Zen Mode H) */}
      {!zenHudHidden && (
        <header className="ritual-topbar">
          <div className="brand-cluster">
            <div className="brand-emblem">
              <Sparkles size={15} />
            </div>
            <div>
              <h1 className="brand-name">RITUAL REMEMBRANCE</h1>
              <div className="brand-sub">
                <span>{hasLibrary ? currentRoomTitle : 'Awaiting Folder'}</span>
                {hasLibrary && (
                  <>
                    <span>·</span>
                    <span>
                      {photoCount} Photos{videoCount > 0 ? ` · ${videoCount} Videos` : ''}
                    </span>
                    <span>·</span>
                    <span className="compass-pill">{compassHeading}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* 7 Worlds + 2D Index Switcher Pills */}
          <nav className="world-tabs" aria-label="3D Worlds">
            {(
              [
                { id: 'gallery', num: '1', label: 'Rooms', icon: Landmark },
                { id: 'doorways', num: '2', label: 'Doorways', icon: DoorOpen },
                { id: 'tunnel', num: '3', label: 'Tunnel', icon: Disc },
                { id: 'space', num: '4', label: 'Space', icon: Orbit },
                { id: 'timeline', num: '5', label: 'Timeline', icon: Building2 },
                { id: 'maze', num: '6', label: 'Labyrinth', icon: GitBranch },
                { id: 'runway', num: '7', label: 'Date Grid', icon: CalendarRange },
              ] as { id: WorldId; num: string; label: string; icon: any }[]
            ).map((w) => {
              const Icon = w.icon;
              const active = surfaceMode === '3d' && worldId === w.id;
              return (
                <button
                  key={w.id}
                  type="button"
                  id={`world-tab-${w.id}`}
                  className={`world-tab-btn ${active ? 'active' : ''}`}
                  onClick={() => {
                    setIsAutoTourActive(false);
                    setSurfaceMode('3d');
                    setWorldId(w.id);
                  }}
                  title={`${w.num} · ${w.label}`}
                >
                  <Icon size={14} />
                  <span>{w.label}</span>
                </button>
              );
            })}

            <button
              type="button"
              id="world-tab-index"
              className={`world-tab-btn ${surfaceMode === 'index' ? 'active' : ''}`}
              onClick={() =>
                setSurfaceMode((s) => (s === 'index' ? '3d' : 'index'))
              }
              title="2D Contact Sheet Grid (Hotkey: I)"
            >
              <Grid size={14} />
              <span>Index</span>
            </button>
          </nav>

          {/* Right Action Controls */}
          <div className="topbar-actions">
            <button
              type="button"
              id="open-folder-quick-btn"
              className="hud-action-btn"
              onClick={handleAddFolderClick}
              title="Open Local Photo & Video Folder"
            >
              <FolderOpen size={14} />
              <span>Open Folder</span>
            </button>

            {hasLibrary && (
              <button
                type="button"
                id="toggle-autotour-btn"
                className={`hud-action-btn ${isAutoTourActive ? 'active-gold' : ''}`}
                onClick={() => setIsAutoTourActive((v) => !v)}
                title="Guided Auto-Tour / Screensaver Mode (Hotkey: T)"
              >
                {isAutoTourActive ? <Pause size={14} /> : <Play size={14} />}
                <span>{isAutoTourActive ? 'Pause' : 'Tour'}</span>
              </button>
            )}

            <button
              type="button"
              id="open-search-btn"
              className={`hud-action-btn ${activeDrawer === 'library' ? 'active' : ''}`}
              onClick={() =>
                setActiveDrawer((d) => (d === 'library' ? 'none' : 'library'))
              }
              title="Library Search, Sort, Dates, Albums & Filters"
            >
              <Search size={14} />
              <span>Library</span>
            </button>

            <button
              type="button"
              id="open-settings-btn"
              className={`hud-action-btn ${activeDrawer === 'settings' ? 'active' : ''}`}
              onClick={() =>
                setActiveDrawer((d) => (d === 'settings' ? 'none' : 'settings'))
              }
              title="Look Mode, Videos, GIFs, Frames, Fog & Safeguards"
            >
              <Sliders size={14} />
              <span>Style</span>
            </button>

            {undoStack.length > 0 && (
              <button
                type="button"
                id="undo-last-btn"
                className="hud-action-btn"
                onClick={handleUndo}
                title={`Undo: ${undoStack[0].summary}`}
              >
                <RotateCcw size={14} />
                <span>Undo ({undoStack.length})</span>
              </button>
            )}

            {isDesktopApp && (
              <button
                type="button"
                id="check-updates-btn"
                className={`hud-action-btn ${updateStatus?.updateAvailable ? 'active-gold' : ''}`}
                onClick={() => {
                  setUpdateModalOpen(true);
                  void handleCheckUpdates(false);
                }}
                title="Check GitHub for updates or pin Desktop shortcut"
              >
                <RefreshCw size={14} />
                <span>
                  {updateStatus?.updateAvailable
                    ? `Update (${updateStatus.behindCount})`
                    : updateStatus?.currentSha || 'Updates'}
                </span>
              </button>
            )}
          </div>
        </header>
      )}

      {/* Secondary Contextual World Sub-Bar (only shown when a library is loaded & not in Zen mode) */}
      {hasLibrary && !zenHudHidden && surfaceMode === '3d' && (
        <div className="world-subbar">
          {worldId === 'gallery' && (
            <div className="subbar-pills">
              <span className="subbar-label">GROUP ROOMS BY:</span>
              <button
                type="button"
                className={`subbar-pill ${galleryGroupBy === 'date' ? 'selected' : ''}`}
                onClick={() => setGalleryGroupBy('date')}
              >
                <span>Date Range</span>
              </button>
              <button
                type="button"
                className={`subbar-pill ${galleryGroupBy === 'folder' ? 'selected' : ''}`}
                onClick={() => setGalleryGroupBy('folder')}
              >
                <span>Folder</span>
              </button>
              <span className="subbar-label" style={{ marginLeft: 8 }}>
                JUMP TO ROOM:
              </span>
              {worldLayout.rooms.slice(0, 14).map((rm) => (
                <button
                  key={rm.id}
                  type="button"
                  className="subbar-pill"
                  onClick={() =>
                    setTeleportTarget({
                      position: rm.spawnPoint,
                      lookAt: [
                        (rm.bounds.minX + rm.bounds.maxX) * 0.5,
                        1.65,
                        (rm.bounds.minZ + rm.bounds.maxZ) * 0.5,
                      ],
                      nonce: Date.now(),
                    })
                  }
                >
                  <i
                    className="pill-color-dot"
                    style={{ background: rm.accentHex }}
                  />
                  <span>{rm.title}</span>
                </button>
              ))}
            </div>
          )}

          {worldId === 'doorways' && (
            <div className="subbar-pills">
              <span className="subbar-label">FOLDER PATH:</span>
              {doorwayBreadcrumbs.map((crumb, idx) => (
                <React.Fragment key={crumb.id}>
                  {idx > 0 && <span className="breadcrumb-sep">/</span>}
                  <button
                    type="button"
                    className={`subbar-pill ${
                      crumb.id === doorwayNodeId ? 'selected' : ''
                    }`}
                    onClick={() => handleEnterDoorway(crumb.id, true)}
                  >
                    <span>{crumb.name}</span>
                  </button>
                </React.Fragment>
              ))}
              {activeDoorwayNode && activeDoorwayNode.childIds.length > 0 && (
                <>
                  <span className="subbar-label" style={{ marginLeft: 10 }}>
                    DOORWAYS HERE:
                  </span>
                  {activeDoorwayNode.childIds.map((cid) => {
                    const child = folderTree.nodes.get(cid);
                    if (!child) return null;
                    return (
                      <button
                        key={cid}
                        type="button"
                        className="subbar-pill"
                        onClick={() => handleEnterDoorway(cid, false)}
                      >
                        <i
                          className="pill-color-dot"
                          style={{ background: child.accentHex }}
                        />
                        <span>
                          {child.name} ({child.totalCount})
                        </span>
                      </button>
                    );
                  })}
                </>
              )}
            </div>
          )}

          {worldId === 'tunnel' && (
            <div className="subbar-pills">
              <span className="subbar-label">INFINITE VORTEX TUNNEL:</span>
              <button
                type="button"
                className={`subbar-pill ${settings.autoGlide ? 'selected' : ''}`}
                onClick={() =>
                  setSettings((s) => ({ ...s, autoGlide: !s.autoGlide }))
                }
              >
                <span>{settings.autoGlide ? '⏸ Auto-Glide On' : '▶ Auto-Glide Forward'}</span>
              </button>
              <button
                type="button"
                className={`subbar-pill ${settings.lookMode === 'dream' ? 'selected' : ''}`}
                onClick={() =>
                  setSettings((s) => ({
                    ...s,
                    lookMode: s.lookMode === 'dream' ? 'natural' : 'dream',
                  }))
                }
              >
                <span>
                  Look: {settings.lookMode === 'dream' ? 'Dreamy Stylized' : 'Gallery Natural'}
                </span>
              </button>
            </div>
          )}

          {worldId === 'space' && (
            <div className="subbar-pills">
              <span className="subbar-label">AETHER FORMATION:</span>
              {(
                [
                  { id: 'float', label: 'Floating Drift Cloud' },
                  { id: 'spiral', label: 'Helix Ribbon Spiral' },
                  { id: 'color-vibe', label: '3D Color / Vibe Spectrum' },
                  { id: 'folder-galaxies', label: 'Folder Galaxies' },
                ] as { id: SpaceClusterMode; label: string }[]
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  className={`subbar-pill ${
                    spaceClusterMode === mode.id ? 'selected' : ''
                  }`}
                  onClick={() => setSpaceClusterMode(mode.id)}
                >
                  <span>{mode.label}</span>
                </button>
              ))}
              <button
                type="button"
                className={`subbar-pill ${settings.autoGlide ? 'selected' : ''}`}
                onClick={() =>
                  setSettings((s) => ({ ...s, autoGlide: !s.autoGlide }))
                }
              >
                <span>{settings.autoGlide ? '⏸ Auto-Glide' : '▶ Auto-Glide'}</span>
              </button>
            </div>
          )}

          {worldId === 'timeline' && (
            <div className="subbar-pills">
              <span className="subbar-label">YEAR HOUSES (ROOMS BY MONTH):</span>
              {worldLayout.rooms.map((rm) => (
                <button
                  key={rm.id}
                  type="button"
                  className="subbar-pill"
                  onClick={() =>
                    setTeleportTarget({
                      position: rm.spawnPoint,
                      lookAt: [
                        (rm.bounds.minX + rm.bounds.maxX) * 0.5,
                        1.65,
                        (rm.bounds.minZ + rm.bounds.maxZ) * 0.5,
                      ],
                      nonce: Date.now(),
                    })
                  }
                >
                  <i
                    className="pill-color-dot"
                    style={{ background: rm.accentHex }}
                  />
                  <span>{rm.title}</span>
                </button>
              ))}
            </div>
          )}

          {worldId === 'maze' && (
            <div className="subbar-pills">
              <span className="subbar-label">LABYRINTH MODE:</span>
              <button
                type="button"
                className={`subbar-pill ${mazeSubMode === 'labyrinth' ? 'selected' : ''}`}
                onClick={() => setMazeSubMode('labyrinth')}
              >
                <span>Carved DFS Labyrinth (Flashlight & Breadcrumbs)</span>
              </button>
              <button
                type="button"
                className={`subbar-pill ${mazeSubMode === 'hallway' ? 'selected' : ''}`}
                onClick={() => setMazeSubMode('hallway')}
              >
                <span>Endless Chronological Hallway</span>
              </button>
            </div>
          )}

          {worldId === 'runway' && (
            <div className="subbar-pills">
              <span className="subbar-label">CHRONOLOGICAL DATE GRID:</span>
              <div className="hallway-scrubber">
                <span>Columns ({settings.runwayColumns}):</span>
                <input
                  type="range"
                  min={2}
                  max={10}
                  step={1}
                  value={settings.runwayColumns}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      runwayColumns: Number(e.target.value),
                    }))
                  }
                />
              </div>
              {worldLayout.rooms.slice(0, 10).map((rm) => (
                <button
                  key={rm.id}
                  type="button"
                  className="subbar-pill"
                  onClick={() =>
                    setTeleportTarget({
                      position: rm.spawnPoint,
                      lookAt: [0, 1.65, rm.spawnPoint[2] - 8],
                      nonce: Date.now(),
                    })
                  }
                >
                  <span>{rm.title}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 2D Contact Sheet Index Surface (Monarch Plaza's 'All photos' view — Hotkey: I) */}
      {hasLibrary && surfaceMode === 'index' && (
        <section className="contact-sheet-overlay" aria-label="2D Contact Sheet">
          <div className="contact-sheet-header">
            <div>
              <h2>All Media Index ({filteredPhotos.length})</h2>
              <p>Click any photograph or video to fly directly to it in 3D, or double-click to open the Inspector.</p>
            </div>
            <button
              type="button"
              className="btn-primary-gold"
              onClick={() => setSurfaceMode('3d')}
            >
              Return to 3D World (I)
            </button>
          </div>
          <div className="contact-sheet-grid">
            {filteredPhotos.map((p) => (
              <button
                key={p.id}
                type="button"
                className="contact-sheet-card"
                onClick={() => handleTeleportToPhoto(p.id)}
                onDoubleClick={() => setSelectedPhotoId(p.id)}
              >
                <div className="contact-sheet-thumb">
                  {(p.thumb256Url || p.thumb1024Url || p.fullUrl) && (
                    <img
                      src={p.thumb256Url || p.thumb1024Url || p.fullUrl}
                      alt={p.title}
                      loading="lazy"
                      decoding="async"
                    />
                  )}
                  {p.mediaType === 'video' && (
                    <span className="drawer-video-badge">
                      ▶ {formatDurationShort(p.durationSec) || 'VIDEO'}
                    </span>
                  )}
                  {p.favorite && <span className="contact-fav-star">★</span>}
                </div>
                <div className="contact-sheet-meta">
                  <strong>{p.title}</strong>
                  <span>
                    {p.dateTaken ? p.dateTaken.slice(0, 10) : p.folderName}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Clean Sanctuary Drop Stage when no folder is loaded yet (Zero fake demo photos!) */}
      {!hasLibrary && !isInitialLoading && (
        <div className="sanctuary-welcome-stage">
          <div className="welcome-card">
            <div className="welcome-eyebrow">3D PHOTO & VIDEO SANCTUARY</div>
            <h2 className="welcome-title">Open or Drop a Folder to Enter</h2>
            <p className="welcome-desc">
              Explore your own photographs, animated GIFs, and videos across seven architectural
              and cosmic 3D worlds — Enfilade Rooms, Doorway Halls, Vortex Tunnel, Aether Expanse,
              Timeline Town, Carved Labyrinth, and Date Runway.
            </p>

            <div className="welcome-actions">
              <button
                type="button"
                id="welcome-open-folder-btn"
                className="btn-primary-gold welcome-cta"
                onClick={handleAddFolderClick}
              >
                <FolderPlus size={18} />
                <span>Select Photo / Video Folder...</span>
              </button>
            </div>

            {isDesktopApp && (
              <form className="welcome-path-form" onSubmit={handleUsePastedFolderPath}>
                <input
                  type="text"
                  placeholder="Or paste a folder path (e.g. C:\Users\You\Pictures)..."
                  value={pastedPathDraft}
                  onChange={(e) => setPastedPathDraft(e.target.value)}
                />
                <button type="submit" className="btn-subtle-small">
                  Open Path
                </button>
              </form>
            )}

            <div className="welcome-drop-hint">
              <Upload size={15} />
              <span>
                You can also <strong>drag and drop any folder</strong> from Explorer directly onto
                this window at any time.
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Drag-Over Drop Overlay */}
      {isDragOver && (
        <div className="drag-drop-fullscreen-veil">
          <div className="drag-drop-box">
            <FolderPlus size={36} />
            <h3>Drop Folder of Photos & Videos</h3>
            <p>Subfolders automatically become walk-through portals in Doorway Halls</p>
          </div>
        </div>
      )}

      {/* Empty Filter State Overlay (when a library is loaded but current filter matches 0 items) */}
      {hasLibrary && filteredPhotos.length === 0 && (
        <div className="empty-filter-banner">
          <p>Nothing matches the active search, date range, or media filters.</p>
          <button
            type="button"
            className="btn-primary-gold"
            onClick={() => {
              setSearchQuery('');
              setDateFrom('');
              setDateTo('');
              setFilterFavoritesOnly(false);
              setFilterFolder('all');
              setFilterTag(null);
              setFilterAlbum(null);
              setFilterMinRating(0);
              setMediaFilter('all');
              setSettings((s) => ({ ...s, showVideos: true, showGifs: true }));
            }}
          >
            Reset All Filters
          </button>
        </div>
      )}

      {/* Scan Progress Toast */}
      {scanStatus && <div className="scan-progress-pill">{scanStatus}</div>}

      {/* Guided Auto-Tour Lower-Third Artwork Plaque */}
      {isAutoTourActive && autoTourPhoto && (
        <div className="autotour-plaque">
          <div className="autotour-badge">GUIDED AUTO-TOUR · PRESS T TO EXIT</div>
          <h3>{autoTourPhoto.title}</h3>
          <p>
            {autoTourPhoto.folderName} ·{' '}
            {autoTourPhoto.dateTaken
              ? autoTourPhoto.dateTaken.slice(0, 10)
              : 'Archival Undated'}{' '}
            · {autoTourPhoto.exif.cameraModel || 'Archival Capture'}
          </p>
        </div>
      )}

      {/* Hover Tooltip HUD when aiming at a photograph or video in 3D */}
      {!isAutoTourActive &&
        !zenHudHidden &&
        surfaceMode === '3d' &&
        hoveredInfo &&
        settings.showCaptionsIn3D && (
          <div className="hover-photo-card">
            <div
              className="hover-swatch"
              style={{ background: hoveredInfo.photo.dominantHex }}
            />
            <div className="hover-meta">
              <div className="hover-title-row">
                <strong>{hoveredInfo.photo.title}</strong>
                {hoveredInfo.photo.mediaType === 'video' && (
                  <span className="hover-video-pill">
                    ▶ VIDEO{' '}
                    {hoveredInfo.photo.durationSec
                      ? formatDurationShort(hoveredInfo.photo.durationSec)
                      : ''}
                  </span>
                )}
                {hoveredInfo.photo.isAnimatedGif && (
                  <span className="hover-video-pill">GIF</span>
                )}
                {hoveredInfo.photo.favorite && (
                  <Heart size={13} fill="#d7b56d" color="#d7b56d" />
                )}
              </div>
              <span>
                {hoveredInfo.placement.roomLabel || hoveredInfo.photo.folderName} ·{' '}
                {hoveredInfo.photo.dateTaken
                  ? hoveredInfo.photo.dateTaken.slice(0, 10)
                  : 'Undated'}{' '}
                · Click or [E] to Inspect · [F] Star
              </span>
            </div>
          </div>
        )}

      {/* Monarch Plaza Bottom Filmstrip Scrubber Bar */}
      {hasLibrary &&
        !zenHudHidden &&
        surfaceMode === '3d' &&
        settings.showFilmstrip &&
        filteredPhotos.length > 0 && (
          <div className="filmstrip-dock">
            <div className="filmstrip-top-row">
              <span className="filmstrip-hint">
                WASD move · Drag or Double-Click look · Q/R turn · E inspect · [ / ] step · H Zen HUD
              </span>
              <span className="filmstrip-date-readout">
                {activeScrubberIndex + 1} / {filteredPhotos.length}
                {activeScrubberPhoto?.dateTaken
                  ? ` · ${activeScrubberPhoto.dateTaken.slice(0, 10)}`
                  : ''}
              </span>
            </div>

            <div className="filmstrip-slider-row">
              <button
                type="button"
                className="filmstrip-step-btn"
                onClick={() => handleStepFocus(-1)}
                title="Previous Item ([)"
              >
                <ChevronLeft size={16} />
              </button>
              <input
                type="range"
                className="filmstrip-range"
                min={0}
                max={Math.max(0, filteredPhotos.length - 1)}
                value={activeScrubberIndex}
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  const target = filteredPhotos[idx];
                  if (target) handleTeleportToPhoto(target.id);
                }}
              />
              <button
                type="button"
                className="filmstrip-step-btn"
                onClick={() => handleStepFocus(1)}
                title="Next Item (])"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            <div className="filmstrip-thumbs-row">
              {filmstripThumbs.map((p) => {
                const isSelected = p.id === activeScrubberPhoto?.id;
                const thumbSrc = p.thumb256Url || p.thumb1024Url || (p.mediaType === 'image' ? p.fullUrl : '');
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`filmstrip-thumb-btn ${isSelected ? 'active' : ''}`}
                    onClick={() => handleTeleportToPhoto(p.id)}
                    onDoubleClick={() => setSelectedPhotoId(p.id)}
                    title={`${p.title} (Click to fly here, Double-click to inspect)`}
                  >
                    {thumbSrc ? (
                      <img src={thumbSrc} alt={p.title} loading="lazy" />
                    ) : (
                      <span
                        className="filmstrip-thumb-fallback"
                        style={{ background: p.dominantHex }}
                      />
                    )}
                    {p.mediaType === 'video' && (
                      <span className="filmstrip-video-dot">▶</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

      {/* Bottom-Right Spatial Minimap Radar */}
      {hasLibrary && !zenHudHidden && surfaceMode === '3d' && settings.showMinimap && (
        <MinimapRadar
          layout={worldLayout}
          photosById={photosById}
          playerPosition={playerPosition}
          playerYaw={playerYaw}
          onTeleportToXZ={handleTeleportToXZ}
        />
      )}

      {/* Side Drawers (Library / Folders / On This Day / Style & Settings) */}
      {activeDrawer !== 'none' && (
        <aside className="side-drawer">
          <div className="drawer-header">
            <h2>
              {activeDrawer === 'onThisDay' && 'On This Day Portal'}
              {activeDrawer === 'folders' && 'Folders & Archive'}
              {activeDrawer === 'library' && 'Library, Search & Albums'}
              {activeDrawer === 'settings' && 'Look, Media & Style'}
            </h2>
            <button
              type="button"
              className="icon-close-btn"
              onClick={() => setActiveDrawer('none')}
            >
              <X size={18} />
            </button>
          </div>

          {activeDrawer === 'onThisDay' && (
            <div className="drawer-body">
              <p className="drawer-lead">
                Memories captured on this calendar day across previous years
                (or top favorited works). Click any item to fly directly to it.
              </p>
              <div className="drawer-photo-list">
                {onThisDayPhotos.map((p) => (
                  <div key={p.id} className="drawer-photo-item">
                    <div className="drawer-thumb-wrap">
                      {(p.thumb256Url || p.thumb1024Url || p.fullUrl) && (
                        <img
                          src={p.thumb256Url || p.thumb1024Url || p.fullUrl}
                          alt={p.title}
                        />
                      )}
                      {p.mediaType === 'video' && (
                        <span className="drawer-video-badge">
                          ▶ {formatDurationShort(p.durationSec)}
                        </span>
                      )}
                    </div>
                    <div className="drawer-photo-info">
                      <strong>{p.title}</strong>
                      <span>
                        {p.year || 'Archival'} · {p.folderName}
                      </span>
                      <div className="drawer-photo-btns">
                        <button
                          type="button"
                          onClick={() => {
                            handleTeleportToPhoto(p.id);
                            setActiveDrawer('none');
                          }}
                        >
                          <Compass size={12} /> Fly Here
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedPhotoId(p.id)}
                        >
                          Inspect
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeDrawer === 'library' && (
            <div className="drawer-body">
              <div className="filter-row-split">
                <button
                  type="button"
                  className="btn-primary-gold"
                  onClick={handleAddFolderClick}
                >
                  <FolderPlus size={15} />
                  <span>Open Folder...</span>
                </button>
                <button
                  type="button"
                  className="btn-subtle-small"
                  onClick={() =>
                    setSurfaceMode((s) => (s === 'index' ? '3d' : 'index'))
                  }
                >
                  <Grid size={14} />
                  <span>{surfaceMode === 'index' ? 'Back to 3D' : '2D Contact Sheet'}</span>
                </button>
              </div>

              {isDesktopApp && (
                <form className="tag-add-row" onSubmit={handleUsePastedFolderPath}>
                  <input
                    type="text"
                    placeholder="Paste folder path..."
                    value={pastedPathDraft}
                    onChange={(e) => setPastedPathDraft(e.target.value)}
                  />
                  <button type="submit" className="btn-subtle-small">
                    Use
                  </button>
                </form>
              )}

              {folders.length > 0 && (
                <div className="folder-list-section">
                  <span className="eyebrow-label">ACTIVE FOLDERS ({folders.length})</span>
                  {folders.map((f) => (
                    <div key={f} className="folder-row-card">
                      <span className="folder-path-text">{f}</span>
                      {window.ritualAPI && (
                        <button
                          type="button"
                          className="icon-close-btn"
                          onClick={async () => {
                            const res = await window.ritualAPI?.removeFolder(f);
                            if (res) {
                              setFolders(res.folders);
                              setPhotos(res.photos);
                            }
                          }}
                          title="Remove folder from index"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="form-group">
                <label>Search by Name, Title, Tag, Note, or Year</label>
                <input
                  type="text"
                  placeholder="Search library..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <div className="filter-row-split">
                <div className="form-group">
                  <label>Sort Order</label>
                  <select
                    value={sortKey}
                    onChange={(e) => setSortKey(e.target.value as SortKey)}
                  >
                    <option value="oldest">Oldest First</option>
                    <option value="newest">Newest First</option>
                    <option value="name">File Name</option>
                    <option value="folder">Folder</option>
                  </select>
                </div>

                <div className="form-group">
                  <label>Media Type</label>
                  <select
                    value={mediaFilter}
                    onChange={(e) => setMediaFilter(e.target.value as MediaFilter)}
                  >
                    <option value="all">All Media</option>
                    <option value="photos">Still Photos</option>
                    <option value="videos">Videos Only</option>
                    <option value="gifs">GIFs Only</option>
                  </select>
                </div>
              </div>

              <div className="filter-row-split">
                <div className="form-group">
                  <label>From Date</label>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label>To Date</label>
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => setDateTo(e.target.value)}
                  />
                </div>
              </div>

              <div className="filter-row-split">
                <div className="form-group">
                  <label>Folder</label>
                  <select
                    value={filterFolder}
                    onChange={(e) => setFilterFolder(e.target.value)}
                  >
                    <option value="all">All Folders ({photos.length})</option>
                    {uniqueFolderNames.map((fn) => (
                      <option key={fn} value={fn}>
                        {fn}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label>Minimum Rating</label>
                  <select
                    value={filterMinRating}
                    onChange={(e) => setFilterMinRating(Number(e.target.value))}
                  >
                    <option value={0}>Any Rating</option>
                    <option value={3}>3+ Stars</option>
                    <option value={4}>4+ Stars</option>
                    <option value={5}>5 Stars Only</option>
                  </select>
                </div>
              </div>

              <div className="filter-row-split">
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={filterFavoritesOnly}
                    onChange={(e) => setFilterFavoritesOnly(e.target.checked)}
                  />
                  <span>★ Starred Only</span>
                </label>

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={showHidden}
                    onChange={(e) => setShowHidden(e.target.checked)}
                  />
                  <span>Show Hidden</span>
                </label>
              </div>

              {userMarksState.albums.length > 0 && (
                <div className="form-group">
                  <label>Custom Albums</label>
                  <div className="tags-chip-list">
                    {userMarksState.albums.map((alb) => (
                      <button
                        key={alb}
                        type="button"
                        className={`color-dot-btn ${filterAlbum === alb ? 'selected' : ''}`}
                        onClick={() =>
                          setFilterAlbum((cur) => (cur === alb ? null : alb))
                        }
                      >
                        <Bookmark size={11} />
                        <span>{alb}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {allTagsList.length > 0 && (
                <div className="form-group">
                  <label>Tags</label>
                  <div className="tags-chip-list">
                    {allTagsList.map((t) => (
                      <button
                        key={t}
                        type="button"
                        className={`color-dot-btn ${filterTag === t ? 'selected' : ''}`}
                        onClick={() =>
                          setFilterTag((cur) => (cur === t ? null : t))
                        }
                      >
                        <span>#{t}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="eyebrow-label">
                SHOWING {filteredPhotos.length} OF {photos.length} ITEMS
              </div>

              <div className="drawer-photo-list">
                {filteredPhotos.slice(0, 60).map((p) => (
                  <div key={p.id} className="drawer-photo-item">
                    <div className="drawer-thumb-wrap">
                      {(p.thumb256Url || p.thumb1024Url || p.fullUrl) && (
                        <img
                          src={p.thumb256Url || p.thumb1024Url || p.fullUrl}
                          alt={p.title}
                        />
                      )}
                      {p.mediaType === 'video' && (
                        <span className="drawer-video-badge">
                          ▶ {formatDurationShort(p.durationSec)}
                        </span>
                      )}
                    </div>
                    <div className="drawer-photo-info">
                      <strong>{p.title}</strong>
                      <span>
                        {p.folderName} ·{' '}
                        {p.dateTaken ? p.dateTaken.slice(0, 10) : 'Undated'}
                      </span>
                      <div className="drawer-photo-btns">
                        <button
                          type="button"
                          onClick={() => {
                            handleTeleportToPhoto(p.id);
                            setActiveDrawer('none');
                          }}
                        >
                          <Compass size={12} /> Fly Here
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedPhotoId(p.id)}
                        >
                          Inspect & Edit
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeDrawer === 'settings' && (
            <div className="drawer-body">
              {/* Look & Atmosphere (Monarch Plaza + Ritual combined) */}
              <div className="settings-section-card">
                <div className="eyebrow-label">
                  <Sparkles size={12} /> ATMOSPHERE & LOOK ENGINE
                </div>

                <div className="frame-style-grid">
                  {(
                    [
                      { id: 'natural', name: 'Gallery Natural (Warm Charcoal & Brass)' },
                      { id: 'dream', name: 'Dreamy Stylized (Twilight, Grain & Dust)' },
                    ] as { id: LookMode; name: string }[]
                  ).map((lk) => (
                    <button
                      key={lk.id}
                      type="button"
                      className={`frame-choice-btn ${
                        settings.lookMode === lk.id ? 'selected' : ''
                      }`}
                      onClick={() =>
                        setSettings((s) => ({ ...s, lookMode: lk.id }))
                      }
                    >
                      {lk.name}
                    </button>
                  ))}
                </div>

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={settings.cinematicBloom}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        cinematicBloom: e.target.checked,
                      }))
                    }
                  />
                  <span>Subtle Calibrated Glow (Bloom)</span>
                </label>

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={settings.dynamicRoomLighting}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        dynamicRoomLighting: e.target.checked,
                      }))
                    }
                  />
                  <span>Tint Room Accent Lighting from Photo Colors</span>
                </label>

                <div className="form-group">
                  <label>
                    Atmospheric Fog ({settings.fogDensity.toFixed(3)})
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={0.035}
                    step={0.001}
                    value={settings.fogDensity}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        fogDensity: Number(e.target.value),
                      }))
                    }
                  />
                </div>

                <div className="form-group">
                  <label>
                    Picture Frame Scale ({settings.photoScale.toFixed(2)} m)
                  </label>
                  <input
                    type="range"
                    min={1.0}
                    max={2.6}
                    step={0.05}
                    value={settings.photoScale}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        photoScale: Number(e.target.value),
                      }))
                    }
                  />
                </div>
              </div>

              {/* Videos & Animated GIFs */}
              <div className="settings-section-card">
                <div className="eyebrow-label">
                  <Film size={12} /> VIDEOS & ANIMATED GIFS
                </div>

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={settings.showVideos}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, showVideos: e.target.checked }))
                    }
                  />
                  <span>Show Videos in 3D Worlds (MP4, MOV, WebM, MKV)</span>
                </label>

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={settings.showGifs}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, showGifs: e.target.checked }))
                    }
                  />
                  <span>Show GIF Files in 3D Worlds</span>
                </label>

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={settings.animateGifs}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, animateGifs: e.target.checked }))
                    }
                  />
                  <span>Animate GIFs & WebP on Walls</span>
                </label>

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={settings.autoplayVideos}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        autoplayVideos: e.target.checked,
                      }))
                    }
                  />
                  <span>Autoplay Nearby Videos in 3D</span>
                </label>

                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={settings.spatialAudio}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        spatialAudio: e.target.checked,
                      }))
                    }
                  />
                  <span>
                    {settings.spatialAudio ? <Volume2 size={14} /> : <VolumeX size={14} />}{' '}
                    3D Positional Audio from Video Frames (Hotkey: M)
                  </span>
                </label>

                <div className="form-group">
                  <label>
                    Video Volume ({Math.round(settings.videoVolume * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={settings.videoVolume}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        videoVolume: Number(e.target.value),
                      }))
                    }
                  />
                </div>

                <div className="form-group">
                  <label>
                    Simultaneous Live Videos ({settings.maxLiveVideos} decoders)
                  </label>
                  <input
                    type="range"
                    min={1}
                    max={12}
                    step={1}
                    value={settings.maxLiveVideos}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        maxLiveVideos: Number(e.target.value),
                      }))
                    }
                  />
                </div>
              </div>

              <div className="form-group">
                <label>
                  <Frame size={13} /> Frame & Matting Style
                </label>
                <div className="frame-style-grid">
                  {(
                    [
                      { id: 'classic-mat', name: 'Classic Frame + Archival Mat' },
                      { id: 'frameless', name: 'Frameless Modern Float' },
                      { id: 'obsidian', name: 'Obsidian Architectural' },
                      { id: 'halo', name: 'Luminous Chromatic Halo' },
                    ] as { id: FrameStyle; name: string }[]
                  ).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      className={`frame-choice-btn ${
                        settings.frameStyle === st.id ? 'selected' : ''
                      }`}
                      onClick={() =>
                        setSettings((s) => ({ ...s, frameStyle: st.id }))
                      }
                    >
                      {st.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="form-group">
                <label>Billboard Orientation (Hotkey: B)</label>
                <select
                  value={settings.billboardMode}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      billboardMode: e.target.value as BillboardMode,
                    }))
                  }
                >
                  <option value="recommended">
                    Recommended (Billboards in Space & Outdoors; Flat on Walls)
                  </option>
                  <option value="always-billboard">
                    Always Face Camera (3D Billboards Everywhere)
                  </option>
                  <option value="always-flat">Always Flat Architectural</option>
                </select>
              </div>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={settings.showFilmstrip}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      showFilmstrip: e.target.checked,
                    }))
                  }
                />
                <span>Show Bottom Filmstrip Timeline Scrubber</span>
              </label>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={settings.showMinimap}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      showMinimap: e.target.checked,
                    }))
                  }
                />
                <span>Show Spatial Minimap Radar</span>
              </label>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={settings.autoGlide}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      autoGlide: e.target.checked,
                    }))
                  }
                />
                <span>Drift Forward Automatically in Tunnel & Space</span>
              </label>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={settings.collideWithWalls}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      collideWithWalls: e.target.checked,
                    }))
                  }
                />
                <span>Solid Architectural Walls</span>
              </label>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={settings.autoSplitLargeFolders}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      autoSplitLargeFolders: e.target.checked,
                    }))
                  }
                />
                <span>Doorway Halls: Split Large Folders (60+) into Year / Month Doors</span>
              </label>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={settings.keepOriginalBackups}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      keepOriginalBackups: e.target.checked,
                    }))
                  }
                />
                <span>Keep `_original` Backup Before Writing XMP to Disk</span>
              </label>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={settings.writeXmpSidecar}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      writeXmpSidecar: e.target.checked,
                    }))
                  }
                />
                <span>Also Write `.xmp` Sidecar File Alongside Images</span>
              </label>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={settings.readOnlyMode}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      readOnlyMode: e.target.checked,
                    }))
                  }
                />
                <span>Read-Only Safety Lock (Prevent File/Metadata Writes)</span>
              </label>

              <div className="form-group">
                <label>
                  Movement Speed ({settings.moveSpeed.toFixed(1)})
                </label>
                <input
                  type="range"
                  min={3}
                  max={18}
                  step={0.5}
                  value={settings.moveSpeed}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      moveSpeed: Number(e.target.value),
                    }))
                  }
                />
              </div>

              <div className="form-group">
                <label>
                  Guided Auto-Tour Pause ({settings.autoTourIntervalSec}s per item)
                </label>
                <input
                  type="range"
                  min={3}
                  max={15}
                  step={1}
                  value={settings.autoTourIntervalSec}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      autoTourIntervalSec: Number(e.target.value),
                    }))
                  }
                />
              </div>
            </div>
          )}
        </aside>
      )}

      {/* Full-Resolution Photo / Video Inspector & XMP/Rename Editor Modal */}
      {selectedPhoto && (
        <PhotoInspectorModal
          photo={selectedPhoto}
          readOnlyMode={settings.readOnlyMode}
          isDesktopApp={isDesktopApp}
          isHidden={Boolean(userMarksState.marks[selectedPhoto.id]?.hidden)}
          photoAlbums={userMarksState.marks[selectedPhoto.id]?.albums || []}
          allAlbums={userMarksState.albums}
          onClose={() => setSelectedPhotoId(null)}
          onPrev={() => handleInspectorPrevNext(-1)}
          onNext={() => handleInspectorPrevNext(1)}
          onSavePatch={handleSavePhotoPatch}
          onTeleportToPhoto={handleTeleportToPhoto}
          onShowInExplorer={(fp) => window.ritualAPI?.showInExplorer(fp)}
          onOpenExternalApp={(fp) => window.ritualAPI?.openExternalApp(fp)}
          onCaptureVideoPoster={handleCaptureVideoPoster}
          onToggleHidden={handleToggleHidden}
          onToggleAlbum={handleToggleAlbum}
          onCreateAlbum={handleCreateAlbum}
        />
      )}

      {updateModalOpen && (
        <UpdateModal
          status={updateStatus}
          checking={checkingUpdates}
          updating={applyingUpdate}
          progressMessage={updateProgressMsg}
          errorMessage={updateErrorMsg}
          onClose={() => setUpdateModalOpen(false)}
          onCheck={() => void handleCheckUpdates(false)}
          onApply={() => void handleApplyUpdate()}
          onInstallShortcut={() => void handleInstallShortcut()}
        />
      )}
    </div>
  );
};
export default App;
