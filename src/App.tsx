import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Compass,
  DoorOpen,
  Film,
  FolderPlus,
  Frame,
  GitBranch,
  Heart,
  Landmark,
  Orbit,
  Pause,
  Play,
  RotateCcw,
  Search,
  Sliders,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AppSettings,
  BillboardMode,
  FrameStyle,
  MazeSubMode,
  MediaFilter,
  PhotoItem,
  PhotoMetadataPatch,
  SpaceClusterMode,
  UndoRecord,
  WorldId,
  WorldPlacement,
} from './types/photo';
import { generateStarterLibrary } from './data/demoLibrary';
import {
  buildDoorwayWorld,
  buildGalleryWorld,
  buildMazeWorld,
  buildSpaceWorld,
  buildTimelineTownWorld,
} from './worlds/worldLayouts';
import { buildFolderTree } from './worlds/folderTree';
import { Canvas3DWorld } from './components/Canvas3DWorld';
import { PhotoInspectorModal } from './components/PhotoInspectorModal';
import { MinimapRadar } from './components/MinimapRadar';
import { processBrowserFileList } from './utils/browserFolderLoader';
import { sharedTextureStreamer } from './utils/textureStreamer';
import { getDemoPhotoDataUrl } from './utils/proceduralArtTexture';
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
      ) => Promise<{ updated?: PhotoItem }>;
      undo: () => Promise<{
        restored?: PhotoItem;
        removedPhotoId?: string;
        undoStack: UndoRecord[];
      }>;
      showInExplorer: (filePath: string) => Promise<boolean>;
      openExternalApp: (filePath: string) => Promise<boolean>;
      onScanProgress: (
        cb: (data: { folder: string; scanned: number; total: number }) => void
      ) => () => void;
    };
  }
}

const SETTINGS_STORAGE_KEY = 'ritual_remembrance_settings_v2';

const DEFAULT_SETTINGS: AppSettings = {
  frameStyle: 'classic-mat',
  dynamicRoomLighting: true,
  billboardMode: 'recommended',
  readOnlyMode: false,
  keepOriginalBackups: true,
  writeXmpSidecar: false,
  moveSpeed: 7.5,
  mouseSensitivity: 1.0,
  fov: 68,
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

function formatDurationShort(sec?: number): string {
  if (!sec || !Number.isFinite(sec)) return '';
  const total = Math.round(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const App: React.FC = () => {
  const isDesktopApp = Boolean(window.ritualAPI?.isDesktopApp);

  const [photos, setPhotos] = useState<PhotoItem[]>(() => generateStarterLibrary());
  const [folders, setFolders] = useState<string[]>([
    'Starter Sanctuary Archive (216 Curated Works)',
  ]);
  const [undoStack, setUndoStack] = useState<UndoRecord[]>([]);
  const [scanStatus, setScanStatus] = useState<string | null>(null);

  // Active 3D World & Sub-Mode State
  const [worldId, setWorldId] = useState<WorldId>('gallery');
  const [spaceClusterMode, setSpaceClusterMode] =
    useState<SpaceClusterMode>('color-vibe');
  const [mazeSubMode, setMazeSubMode] = useState<MazeSubMode>('labyrinth');
  const [hallwayScrubberPct, setHallwayScrubberPct] = useState(0);

  // World 5: Doorway Halls state
  const [doorwayNodeId, setDoorwayNodeId] = useState<string>('folder:root');
  const [arrivalFromChildId, setArrivalFromChildId] = useState<string | null>(null);
  const [isDoorwayFading, setIsDoorwayFading] = useState(false);
  const pendingPhotoTeleportRef = useRef<string | null>(null);

  // Guided Auto-Tour ("Screensaver Mode" — Feature #1)
  const [isAutoTourActive, setIsAutoTourActive] = useState(false);
  const [autoTourPhoto, setAutoTourPhoto] = useState<PhotoItem | null>(null);

  // Player live telemetry for Minimap & Room Header
  const [playerPosition, setPlayerPosition] = useState<[number, number, number]>([
    0, 1.7, 8.5,
  ]);
  const [playerYaw, setPlayerYaw] = useState(0);
  const [currentRoomTitle, setCurrentRoomTitle] = useState('On This Day Rotunda');

  // Hovered & Selected Photo
  const [hoveredInfo, setHoveredInfo] = useState<{
    photo: PhotoItem;
    placement: WorldPlacement;
  } | null>(null);
  const [selectedPhotoId, setSelectedPhotoId] = useState<string | null>(null);

  // Drawers / Overlays
  const [activeDrawer, setActiveDrawer] = useState<
    'none' | 'search' | 'folders' | 'onThisDay' | 'settings'
  >('none');

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [filterFavoritesOnly, setFilterFavoritesOnly] = useState(false);
  const [filterFolder, setFilterFolder] = useState<string>('all');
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
    if (!window.ritualAPI) return;
    window.ritualAPI.getInitialState().then((state) => {
      if (state.photos && state.photos.length > 0) {
        setPhotos(state.photos);
        setFolders(state.folders);
        setUndoStack(state.undoStack || []);
      }
    });
    const unsub = window.ritualAPI.onScanProgress((data) => {
      setScanStatus(`Indexing ${data.scanned} / ${data.total} items...`);
      if (data.scanned >= data.total) {
        setTimeout(() => setScanStatus(null), 1200);
      }
    });
    return unsub;
  }, []);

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
      if (!p.needsThumb || p.isDemo || !p.fullUrl) continue;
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
            if (res?.updated) {
              pendingThumbPatchesRef.current.set(p.id, res.updated);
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
          if (res?.updated) {
            sharedTextureStreamer.invalidatePhoto(photoId);
            setPhotos((prev) => prev.map((p) => (p.id === photoId ? res.updated! : p)));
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

  // Keyboard world switchers (1-5), Auto-Tour (T), Billboard (B), Spatial Audio Mute (M)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'VIDEO') return;
      if (selectedPhotoId) return;

      if (e.key === '1' && !e.shiftKey) setWorldId('gallery');
      if (e.key === '2' && !e.shiftKey) setWorldId('space');
      if (e.key === '3' && !e.shiftKey) setWorldId('timeline');
      if (e.key === '4' && !e.shiftKey) setWorldId('maze');
      if (e.key === '5' && !e.shiftKey) setWorldId('doorways');
      if (e.key === 't' || e.key === 'T') {
        setIsAutoTourActive((prev) => !prev);
      }
      if (e.key === 'm' || e.key === 'M') {
        setSettings((s) => ({ ...s, spatialAudio: !s.spatialAudio }));
      }
      if (e.key === 'b' || e.key === 'B') {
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
  }, [selectedPhotoId]);

  const photosById = useMemo(() => {
    const map = new Map<string, PhotoItem>();
    for (const p of photos) {
      map.set(p.id, p);
    }
    return map;
  }, [photos]);

  const filteredPhotos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return photos.filter((p) => {
      if (!settings.showVideos && p.mediaType === 'video') return false;
      if (!settings.showGifs && p.extension === 'gif') return false;
      if (mediaFilter === 'photos' && (p.mediaType === 'video' || p.extension === 'gif')) {
        return false;
      }
      if (mediaFilter === 'videos' && p.mediaType !== 'video') return false;
      if (mediaFilter === 'gifs' && p.extension !== 'gif' && !p.isAnimatedGif) return false;
      if (filterFavoritesOnly && !p.favorite) return false;
      if (filterFolder !== 'all' && p.folderName !== filterFolder) return false;
      if (filterMinRating > 0 && p.rating < filterMinRating) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.fileName.toLowerCase().includes(q) ||
        p.folderName.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q)) ||
        (p.year && String(p.year).includes(q))
      );
    });
  }, [
    photos,
    settings.showVideos,
    settings.showGifs,
    mediaFilter,
    searchQuery,
    filterFavoritesOnly,
    filterFolder,
    filterMinRating,
  ]);

  // Layout signature so favoriting/rating/thumbnail updates don't rebuild the 3D world
  const layoutSignature = useMemo(() => {
    const includeHue = worldId === 'space' && spaceClusterMode === 'color-vibe';
    return filteredPhotos
      .map(
        (p) =>
          `${p.id}:${p.dateTaken}:${p.folderPath}:${p.aspectRatio}${
            includeHue ? `:${p.dominantHex}` : ''
          }`
      )
      .join('|');
  }, [filteredPhotos, worldId, spaceClusterMode]);

  const stablePhotosForLayoutRef = useRef<PhotoItem[]>(filteredPhotos);
  const lastLayoutSigRef = useRef<string>('');
  if (lastLayoutSigRef.current !== layoutSignature) {
    lastLayoutSigRef.current = layoutSignature;
    stablePhotosForLayoutRef.current = filteredPhotos;
  }
  const layoutPhotos = stablePhotosForLayoutRef.current;

  // Folder Tree for World 5 (Doorway Halls)
  const folderTree = useMemo(
    () =>
      buildFolderTree(layoutPhotos, {
        autoSplit: settings.autoSplitLargeFolders,
        threshold: 60,
      }),
    [layoutSignature, settings.autoSplitLargeFolders]
  );

  // Keep doorwayNodeId valid if folders change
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

  // Build active 3D world layout
  const worldLayout = useMemo(() => {
    switch (worldId) {
      case 'gallery':
        return buildGalleryWorld(layoutPhotos, settings.billboardMode);
      case 'space':
        return buildSpaceWorld(layoutPhotos, spaceClusterMode, settings.billboardMode);
      case 'timeline':
        return buildTimelineTownWorld(layoutPhotos, settings.billboardMode);
      case 'maze':
        return buildMazeWorld(layoutPhotos, mazeSubMode, settings.billboardMode);
      case 'doorways':
        return buildDoorwayWorld(
          layoutPhotos,
          folderTree,
          doorwayNodeId,
          arrivalFromChildId,
          settings.billboardMode
        );
    }
  }, [
    worldId,
    layoutSignature,
    spaceClusterMode,
    mazeSubMode,
    settings.billboardMode,
    folderTree,
    doorwayNodeId,
    arrivalFromChildId,
  ]);

  const uniqueFolderNames = useMemo(
    () => Array.from(new Set(photos.map((p) => p.folderName))),
    [photos]
  );

  const onThisDayPhotos = useMemo(
    () =>
      filteredPhotos.filter((p) => p.isOnThisDay).length > 0
        ? filteredPhotos.filter((p) => p.isOnThisDay)
        : filteredPhotos.filter((p) => p.favorite).slice(0, 8),
    [filteredPhotos]
  );

  const flyToPlacement = useCallback((pl: WorldPlacement) => {
    setIsAutoTourActive(false);
    const [px, py, pz] = pl.position;
    if (pl.isBillboard) {
      const len = Math.sqrt(px * px + pz * pz) || 1;
      const vx = px + (px / len) * 3.2;
      const vz = pz + (pz / len) * 3.2;
      setTeleportTarget({
        position: [vx, py, vz],
        lookAt: [px, py, pz],
        nonce: Date.now(),
      });
    } else {
      const rotY = pl.rotation[1];
      const nx = Math.sin(rotY);
      const nz = Math.cos(rotY);
      setTeleportTarget({
        position: [px + nx * 2.8, 1.7, pz + nz * 2.8],
        lookAt: [px, py, pz],
        nonce: Date.now(),
      });
    }
  }, []);

  // Teleport helper to fly directly in front of any photo in the current world (switches doorway hall first if needed)
  const handleTeleportToPhoto = useCallback(
    (photoId: string) => {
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

  const handleTeleportToXZ = useCallback(
    (x: number, z: number) => {
      setIsAutoTourActive(false);
      setTeleportTarget({
        position: [x, worldId === 'space' ? playerPosition[1] : 1.7, z],
        lookAt: [x, worldId === 'space' ? playerPosition[1] : 1.7, z - 6],
        nonce: Date.now(),
      });
    },
    [worldId, playerPosition]
  );

  // Save metadata / rename on disk (or in-memory with undo stack for starter/browser items)
  const handleSavePhotoPatch = useCallback(
    async (photoId: string, patch: PhotoMetadataPatch) => {
      const target = photosById.get(photoId);
      if (!target) return;

      if (window.ritualAPI && !target.isDemo) {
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
    if (window.ritualAPI && !photos[0]?.isDemo) {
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
  }, [undoStack, photos]);

  const handleAddFolderClick = async () => {
    if (window.ritualAPI) {
      const res = await window.ritualAPI.selectFolder();
      if (res && res.photos.length > 0) {
        queuedThumbIdsRef.current.clear();
        setPhotos(res.photos);
        setFolders(res.folders);
        setUndoStack(res.undoStack || []);
      }
    } else {
      browserDirInputRef.current?.click();
    }
  };

  const handleBrowserFolderChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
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

      {/* Top Architectural Navigation HUD */}
      <header className="ritual-topbar">
        <div className="brand-cluster">
          <div className="brand-emblem">
            <Sparkles size={16} />
          </div>
          <div>
            <h1 className="brand-name">RITUAL REMEMBRANCE</h1>
            <div className="brand-sub">
              <span>{currentRoomTitle}</span>
              <span>·</span>
              <span>
                {photoCount} Photos{videoCount > 0 ? ` · ${videoCount} Videos` : ''}
              </span>
            </div>
          </div>
        </div>

        {/* 5 World Switcher Tabs */}
        <nav className="world-tabs" aria-label="3D Worlds">
          <button
            type="button"
            id="world-tab-gallery"
            className={`world-tab-btn ${worldId === 'gallery' ? 'active' : ''}`}
            onClick={() => {
              setIsAutoTourActive(false);
              setWorldId('gallery');
            }}
          >
            <Landmark size={15} />
            <span>1 · Sanctuary Gallery</span>
          </button>

          <button
            type="button"
            id="world-tab-space"
            className={`world-tab-btn ${worldId === 'space' ? 'active' : ''}`}
            onClick={() => {
              setIsAutoTourActive(false);
              setWorldId('space');
            }}
          >
            <Orbit size={15} />
            <span>2 · Aether Expanse</span>
          </button>

          <button
            type="button"
            id="world-tab-timeline"
            className={`world-tab-btn ${worldId === 'timeline' ? 'active' : ''}`}
            onClick={() => {
              setIsAutoTourActive(false);
              setWorldId('timeline');
            }}
          >
            <Building2 size={15} />
            <span>3 · Timeline Town</span>
          </button>

          <button
            type="button"
            id="world-tab-maze"
            className={`world-tab-btn ${worldId === 'maze' ? 'active' : ''}`}
            onClick={() => {
              setIsAutoTourActive(false);
              setWorldId('maze');
            }}
          >
            <GitBranch size={15} />
            <span>4 · Labyrinth & Hallway</span>
          </button>

          <button
            type="button"
            id="world-tab-doorways"
            className={`world-tab-btn ${worldId === 'doorways' ? 'active' : ''}`}
            onClick={() => {
              setIsAutoTourActive(false);
              setWorldId('doorways');
            }}
          >
            <DoorOpen size={15} />
            <span>5 · Doorway Halls</span>
          </button>
        </nav>

        {/* Right Action Controls */}
        <div className="topbar-actions">
          <button
            type="button"
            id="toggle-autotour-btn"
            className={`hud-action-btn ${isAutoTourActive ? 'active-gold' : ''}`}
            onClick={() => setIsAutoTourActive((v) => !v)}
            title="Guided Auto-Tour / Screensaver Mode (Hotkey: T)"
          >
            {isAutoTourActive ? <Pause size={15} /> : <Play size={15} />}
            <span>{isAutoTourActive ? 'Pause Tour' : 'Guided Tour'}</span>
          </button>

          <button
            type="button"
            id="open-onthisday-btn"
            className={`hud-action-btn ${activeDrawer === 'onThisDay' ? 'active' : ''}`}
            onClick={() =>
              setActiveDrawer((d) => (d === 'onThisDay' ? 'none' : 'onThisDay'))
            }
            title="On This Day Memories Portal"
          >
            <Sparkles size={15} />
            <span>On This Day ({onThisDayPhotos.length})</span>
          </button>

          <button
            type="button"
            id="open-folders-btn"
            className={`hud-action-btn ${activeDrawer === 'folders' ? 'active' : ''}`}
            onClick={() =>
              setActiveDrawer((d) => (d === 'folders' ? 'none' : 'folders'))
            }
            title="Select Local Photo & Video Folders"
          >
            <FolderPlus size={15} />
            <span>Folders</span>
          </button>

          <button
            type="button"
            id="open-search-btn"
            className={`hud-action-btn ${activeDrawer === 'search' ? 'active' : ''}`}
            onClick={() =>
              setActiveDrawer((d) => (d === 'search' ? 'none' : 'search'))
            }
            title="Search, Filter & Teleport"
          >
            <Search size={15} />
            <span>Search</span>
          </button>

          <button
            type="button"
            id="open-settings-btn"
            className={`hud-action-btn ${activeDrawer === 'settings' ? 'active' : ''}`}
            onClick={() =>
              setActiveDrawer((d) => (d === 'settings' ? 'none' : 'settings'))
            }
            title="Videos, GIFs, Frames, Lighting & Safety Settings"
          >
            <Sliders size={15} />
            <span>Style & Media</span>
          </button>

          {undoStack.length > 0 && (
            <button
              type="button"
              id="undo-last-btn"
              className="hud-action-btn"
              onClick={handleUndo}
              title={`Undo: ${undoStack[0].summary}`}
            >
              <RotateCcw size={15} />
              <span>Undo ({undoStack.length})</span>
            </button>
          )}
        </div>
      </header>

      {/* Secondary Contextual World Sub-Bar */}
      <div className="world-subbar">
        {worldId === 'gallery' && (
          <div className="subbar-pills">
            <span className="subbar-label">GALLERY WINGS:</span>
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
                      1.7,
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

        {worldId === 'space' && (
          <div className="subbar-pills">
            <span className="subbar-label">COSMIC CLUSTERING:</span>
            {(
              [
                { id: 'color-vibe', label: '3D Color / Vibe Spectrum' },
                { id: 'folder-galaxies', label: 'Folder Galaxies' },
                { id: 'chrono-spiral', label: 'Chronological Spiral' },
                { id: 'deep-scatter', label: 'Deep Starfield Scatter' },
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
                      1.7,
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
            <span className="subbar-label">ARCHITECTURE MODE:</span>
            <button
              type="button"
              className={`subbar-pill ${mazeSubMode === 'labyrinth' ? 'selected' : ''}`}
              onClick={() => setMazeSubMode('labyrinth')}
            >
              <span>Seeded Memory Labyrinth (Breadcrumbs)</span>
            </button>
            <button
              type="button"
              className={`subbar-pill ${mazeSubMode === 'hallway' ? 'selected' : ''}`}
              onClick={() => setMazeSubMode('hallway')}
            >
              <span>Endless Chronological Hallway</span>
            </button>

            {mazeSubMode === 'hallway' && (
              <div className="hallway-scrubber">
                <span>Time Scrubber:</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={hallwayScrubberPct}
                  onChange={(e) => {
                    const pct = Number(e.target.value);
                    setHallwayScrubberPct(pct);
                    const totalZ =
                      Math.ceil(filteredPhotos.length / 2) * 3.2;
                    const targetZ = 4 - (pct / 100) * totalZ;
                    setTeleportTarget({
                      position: [0, 1.7, targetZ],
                      lookAt: [0, 1.7, targetZ - 14],
                      nonce: Date.now(),
                    });
                  }}
                />
              </div>
            )}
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
      </div>

      {/* Main 3D WebGL2 Canvas */}
      <Canvas3DWorld
        layout={worldLayout}
        photosById={photosById}
        worldId={worldId}
        spaceClusterMode={spaceClusterMode}
        mazeSubMode={mazeSubMode}
        settings={settings}
        isAutoTourActive={isAutoTourActive}
        teleportTarget={teleportTarget}
        onSelectPhoto={(p) => setSelectedPhotoId(p.id)}
        onHoverPhoto={(p, pl) =>
          setHoveredInfo(p && pl ? { photo: p, placement: pl } : null)
        }
        onQuickActionPhoto={handleQuickActionPhoto}
        onOpenOnThisDayModal={() => setActiveDrawer('onThisDay')}
        onPlayerTransformChange={(pos, yaw, roomTitle) => {
          setPlayerPosition(pos);
          setPlayerYaw(yaw);
          setCurrentRoomTitle(roomTitle);
        }}
        onAutoTourPhotoChange={setAutoTourPhoto}
        onEnterDoorway={handleEnterDoorway}
      />

      {/* Doorway portal transition veil */}
      <div className={`doorway-fade-veil ${isDoorwayFading ? 'visible' : ''}`} />

      {/* Empty Filter State Overlay */}
      {filteredPhotos.length === 0 && (
        <div className="empty-filter-banner">
          <p>No items match the current search or media filters.</p>
          <button
            type="button"
            className="btn-primary-gold"
            onClick={() => {
              setSearchQuery('');
              setFilterFavoritesOnly(false);
              setFilterFolder('all');
              setFilterMinRating(0);
              setMediaFilter('all');
              setSettings((s) => ({ ...s, showVideos: true, showGifs: true }));
            }}
          >
            Reset Filters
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
            · {autoTourPhoto.exif.cameraModel || 'Medium Format'}
          </p>
        </div>
      )}

      {/* Hover Tooltip HUD when aiming at a photograph or video in 3D */}
      {!isAutoTourActive && hoveredInfo && settings.showCaptionsIn3D && (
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
                <Heart size={13} fill="#f5b841" color="#f5b841" />
              )}
            </div>
            <span>
              {hoveredInfo.placement.roomLabel || hoveredInfo.photo.folderName} ·{' '}
              {hoveredInfo.photo.dateTaken
                ? hoveredInfo.photo.dateTaken.slice(0, 10)
                : 'Undated'}{' '}
              · Click to Expand & Edit · Press [F] to Favorite
            </span>
          </div>
        </div>
      )}

      {/* Bottom-Left Controls Legend */}
      <div className="controls-legend-bar">
        <span>
          <strong>WASD / Arrows</strong> Walk / Fly
        </span>
        <span>
          <strong>Mouse Drag</strong> Look Around
        </span>
        <span>
          <strong>Shift</strong> Sprint
        </span>
        {worldId === 'space' && (
          <span>
            <strong>Space / C</strong> Ascend / Descend
          </span>
        )}
        {worldId === 'doorways' && (
          <span>
            <strong>Walk Into Arch</strong> Enter Folder Doorway
          </span>
        )}
        <span>
          <strong>Click Frame</strong> Inspect & Edit
        </span>
        <span>
          <strong>B</strong> Billboards ({settings.billboardMode})
        </span>
        <span>
          <strong>M</strong> 3D Audio ({settings.spatialAudio ? 'On' : 'Muted'})
        </span>
      </div>

      {/* Bottom-Right Spatial Minimap Radar */}
      <MinimapRadar
        layout={worldLayout}
        photosById={photosById}
        playerPosition={playerPosition}
        playerYaw={playerYaw}
        onTeleportToXZ={handleTeleportToXZ}
      />

      {/* Side Drawers */}
      {activeDrawer !== 'none' && (
        <aside className="side-drawer">
          <div className="drawer-header">
            <h2>
              {activeDrawer === 'onThisDay' && 'On This Day Portal'}
              {activeDrawer === 'folders' && 'Photo & Video Folders'}
              {activeDrawer === 'search' && 'Search, Filter & Teleport'}
              {activeDrawer === 'settings' && 'Videos, GIFs, Frames & Style'}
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
                (or top archival highlights). Click any item to fly directly to
                its place in the 3D world or inspect at full resolution.
              </p>
              <div className="drawer-photo-list">
                {onThisDayPhotos.map((p) => (
                  <div key={p.id} className="drawer-photo-item">
                    <div className="drawer-thumb-wrap">
                      <img
                        src={
                          p.thumb256Url ||
                          (p.isDemo ? getDemoPhotoDataUrl(p, 256) : '')
                        }
                        alt={p.title}
                      />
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

          {activeDrawer === 'folders' && (
            <div className="drawer-body">
              <p className="drawer-lead">
                Load any local folder of JPG, PNG, WebP, GIF, MP4, MOV, WebM, or MKV media.
                Subfolders automatically become walk-through portals in Doorway Halls (World 5).
              </p>
              <button
                type="button"
                id="add-local-folder-btn"
                className="btn-primary-gold full-width"
                onClick={handleAddFolderClick}
              >
                <FolderPlus size={16} />
                <span>Select Folder from Computer...</span>
              </button>

              <div className="folder-list-section">
                <span className="eyebrow-label">ACTIVE FOLDERS ({folders.length})</span>
                {folders.map((f) => (
                  <div key={f} className="folder-row-card">
                    <span className="folder-path-text">{f}</span>
                    {window.ritualAPI && folders.length > 1 && (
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

              <div className="folder-list-section">
                <span className="eyebrow-label">DETECTED COLLECTIONS</span>
                {uniqueFolderNames.map((name) => {
                  const count = photos.filter((p) => p.folderName === name).length;
                  return (
                    <div key={name} className="collection-stat-row">
                      <span>{name}</span>
                      <strong>{count} items</strong>
                    </div>
                  );
                })}
              </div>

              {!photos[0]?.isDemo && (
                <button
                  type="button"
                  className="btn-subtle-small full-width"
                  onClick={() => {
                    setPhotos(generateStarterLibrary());
                    setFolders(['Starter Sanctuary Archive (216 Curated Works)']);
                  }}
                >
                  Restore Built-in 216-Item Curated Demo Archive
                </button>
              )}
            </div>
          )}

          {activeDrawer === 'search' && (
            <div className="drawer-body">
              <div className="form-group">
                <label>Search by Name, Title, Tag, or Year</label>
                <input
                  type="text"
                  placeholder="e.g. Kyoto, 2024, Nebula, Leica..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <div className="filter-row-split">
                <div className="form-group">
                  <label>Media Type</label>
                  <select
                    value={mediaFilter}
                    onChange={(e) => setMediaFilter(e.target.value as MediaFilter)}
                  >
                    <option value="all">All Media</option>
                    <option value="photos">Still Photos Only</option>
                    <option value="videos">Videos Only</option>
                    <option value="gifs">GIFs Only</option>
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

              <div className="form-group">
                <label>Collection / Folder</label>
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

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={filterFavoritesOnly}
                  onChange={(e) => setFilterFavoritesOnly(e.target.checked)}
                />
                <span>Show ★ Favorites Only</span>
              </label>

              <div className="eyebrow-label">
                MATCHING ITEMS ({filteredPhotos.length})
              </div>

              <div className="drawer-photo-list">
                {filteredPhotos.slice(0, 60).map((p) => (
                  <div key={p.id} className="drawer-photo-item">
                    <div className="drawer-thumb-wrap">
                      <img
                        src={
                          p.thumb256Url ||
                          (p.isDemo ? getDemoPhotoDataUrl(p, 256) : '')
                        }
                        alt={p.title}
                      />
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
                          <Compass size={12} /> Teleport
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedPhotoId(p.id)}
                        >
                          Expand & Edit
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
                  <span>Animate GIFs & WebP on Walls (Off = Static First Frame)</span>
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
                  <span>Autoplay Nearby Videos in 3D (Off = Play Only When Aimed At)</span>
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
                    Simultaneous Live Videos ({settings.maxLiveVideos} active decoders)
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
                  <Frame size={13} /> Photo Frame & Matting Style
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
                <label>Billboard Orientation Behavior (Hotkey: B)</label>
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
                  checked={settings.cinematicBloom}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      cinematicBloom: e.target.checked,
                    }))
                  }
                />
                <span>Cinematic Post-Processing Bloom Glow</span>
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
                <span>Solid Architectural Walls (Prevent Walking Through Walls)</span>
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
                  checked={settings.dynamicRoomLighting}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      dynamicRoomLighting: e.target.checked,
                    }))
                  }
                />
                <span>Tint Room Accent Lighting from Dominant Photo Colors</span>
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
                  Movement Speed ({settings.moveSpeed.toFixed(1)} m/s)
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
          onClose={() => setSelectedPhotoId(null)}
          onPrev={() => handleInspectorPrevNext(-1)}
          onNext={() => handleInspectorPrevNext(1)}
          onSavePatch={handleSavePhotoPatch}
          onTeleportToPhoto={handleTeleportToPhoto}
          onShowInExplorer={(fp) => window.ritualAPI?.showInExplorer(fp)}
          onOpenExternalApp={(fp) => window.ritualAPI?.openExternalApp(fp)}
          onCaptureVideoPoster={handleCaptureVideoPoster}
        />
      )}
    </div>
  );
};
export default App;
