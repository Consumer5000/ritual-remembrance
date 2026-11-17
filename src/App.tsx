import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Compass,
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
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  AppSettings,
  BillboardMode,
  FrameStyle,
  MazeSubMode,
  PhotoItem,
  PhotoMetadataPatch,
  SpaceClusterMode,
  UndoRecord,
  WorldId,
  WorldPlacement,
} from './types/photo';
import { generateStarterLibrary } from './data/demoLibrary';
import {
  buildGalleryWorld,
  buildMazeWorld,
  buildSpaceWorld,
  buildTimelineTownWorld,
} from './worlds/worldLayouts';
import { Canvas3DWorld } from './components/Canvas3DWorld';
import { PhotoInspectorModal } from './components/PhotoInspectorModal';
import { MinimapRadar } from './components/MinimapRadar';
import { processBrowserFileList } from './utils/browserFolderLoader';
import { sharedTextureStreamer } from './utils/textureStreamer';
import { getDemoPhotoDataUrl } from './utils/proceduralArtTexture';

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

  // Teleport request state
  const [teleportTarget, setTeleportTarget] = useState<{
    position: [number, number, number];
    lookAt: [number, number, number];
    nonce: number;
  } | null>(null);

  // App Settings (including Frame & Matting Customization — Feature #3)
  const [settings, setSettings] = useState<AppSettings>({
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
  });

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
      setScanStatus(`Indexing ${data.scanned} / ${data.total} photos...`);
      if (data.scanned >= data.total) {
        setTimeout(() => setScanStatus(null), 1200);
      }
    });
    return unsub;
  }, []);

  // Keyboard world switchers (1-4) and Auto-Tour toggle (T)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (selectedPhotoId) return;

      if (e.key === '1' && !e.shiftKey) setWorldId('gallery');
      if (e.key === '2' && !e.shiftKey) setWorldId('space');
      if (e.key === '3' && !e.shiftKey) setWorldId('timeline');
      if (e.key === '4' && !e.shiftKey) setWorldId('maze');
      if (e.key === 't' || e.key === 'T') {
        setIsAutoTourActive((prev) => !prev);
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
  }, [photos, searchQuery, filterFavoritesOnly, filterFolder, filterMinRating]);

  const activePhotosForWorld = filteredPhotos.length > 0 ? filteredPhotos : photos;

  // Build active 3D world layout
  const worldLayout = useMemo(() => {
    switch (worldId) {
      case 'gallery':
        return buildGalleryWorld(activePhotosForWorld, settings.billboardMode);
      case 'space':
        return buildSpaceWorld(
          activePhotosForWorld,
          spaceClusterMode,
          settings.billboardMode
        );
      case 'timeline':
        return buildTimelineTownWorld(activePhotosForWorld, settings.billboardMode);
      case 'maze':
        return buildMazeWorld(
          activePhotosForWorld,
          mazeSubMode,
          settings.billboardMode
        );
    }
  }, [
    worldId,
    activePhotosForWorld,
    spaceClusterMode,
    mazeSubMode,
    settings.billboardMode,
  ]);

  const uniqueFolderNames = useMemo(
    () => Array.from(new Set(photos.map((p) => p.folderName))),
    [photos]
  );

  const onThisDayPhotos = useMemo(
    () =>
      photos.filter((p) => p.isOnThisDay).length > 0
        ? photos.filter((p) => p.isOnThisDay)
        : photos.filter((p) => p.favorite).slice(0, 8),
    [photos]
  );

  // Teleport helper to fly directly in front of any photo in the current world
  const handleTeleportToPhoto = useCallback(
    (photoId: string) => {
      const pl = worldLayout.placements.find((x) => x.photoId === photoId);
      if (!pl) return;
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
    },
    [worldLayout]
  );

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

      // Browser / Demo Library fallback with full 50-step Undo support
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
        setScanStatus(`Indexing ${done} / ${total} photos...`);
      }
    );
    setScanStatus(null);
    if (loaded.length > 0) {
      setPhotos(loaded);
      setFolders([folderName]);
    }
  };

  const selectedPhoto = selectedPhotoId ? photosById.get(selectedPhotoId) || null : null;

  const handleInspectorPrevNext = (dir: -1 | 1) => {
    if (!selectedPhotoId) return;
    const list = activePhotosForWorld;
    const idx = list.findIndex((p) => p.id === selectedPhotoId);
    if (idx === -1) return;
    const nextIdx = (idx + dir + list.length) % list.length;
    setSelectedPhotoId(list[nextIdx].id);
  };

  return (
    <div className="ritual-app-shell">
      {/* Hidden directory picker for Browser/Preview mode */}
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
              <span>{activePhotosForWorld.length} Memories</span>
            </div>
          </div>
        </div>

        {/* 4 World Switcher Tabs */}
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
            title="Select Local Photo Folders"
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
            title="Frames, Matting, Lighting & Safety Settings"
          >
            <Sliders size={15} />
            <span>Frames & Style</span>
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
                      Math.ceil(activePhotosForWorld.length / 2) * 3.2;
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
      />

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

      {/* Hover Tooltip HUD when aiming at a photograph in 3D */}
      {!isAutoTourActive && hoveredInfo && settings.showCaptionsIn3D && (
        <div className="hover-photo-card">
          <div
            className="hover-swatch"
            style={{ background: hoveredInfo.photo.dominantHex }}
          />
          <div className="hover-meta">
            <div className="hover-title-row">
              <strong>{hoveredInfo.photo.title}</strong>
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
        <span>
          <strong>Click Photo</strong> Full-Res & XMP Editor
        </span>
        <span>
          <strong>B</strong> Billboard Mode ({settings.billboardMode})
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

      {/* Side Drawers (On This Day Portal, Folder Manager, Search/Filter, Frame & Lighting Customizer) */}
      {activeDrawer !== 'none' && (
        <aside className="side-drawer">
          <div className="drawer-header">
            <h2>
              {activeDrawer === 'onThisDay' && 'On This Day Portal'}
              {activeDrawer === 'folders' && 'Photo Folders & Archive'}
              {activeDrawer === 'search' && 'Search, Filter & Teleport'}
              {activeDrawer === 'settings' && 'Frames, Lighting & Safeguards'}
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
                Photographs captured on this calendar day across previous years
                (or top archival highlights). Click any memory to fly directly to
                its place in the 3D world or inspect at full resolution.
              </p>
              <div className="drawer-photo-list">
                {onThisDayPhotos.map((p) => (
                  <div key={p.id} className="drawer-photo-item">
                    <img
                      src={
                        p.thumb256Url ||
                        (p.isDemo ? getDemoPhotoDataUrl(p, 256) : '')
                      }
                      alt={p.title}
                    />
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
                Load any local folder of JPG, PNG, WebP, or GIF photographs.
                Thumbnails and dominant HSL colors are cached automatically.
              </p>
              <button
                type="button"
                id="add-local-folder-btn"
                className="btn-primary-gold full-width"
                onClick={handleAddFolderClick}
              >
                <FolderPlus size={16} />
                <span>Select Photo Folder from Computer...</span>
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
                      <strong>{count} photos</strong>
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
                  Restore Built-in 216-Photo Curated Demo Archive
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

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={filterFavoritesOnly}
                  onChange={(e) => setFilterFavoritesOnly(e.target.checked)}
                />
                <span>Show ★ Favorites Only</span>
              </label>

              <div className="eyebrow-label">
                MATCHING PHOTOGRAPHS ({filteredPhotos.length})
              </div>

              <div className="drawer-photo-list">
                {filteredPhotos.slice(0, 60).map((p) => (
                  <div key={p.id} className="drawer-photo-item">
                    <img
                      src={
                        p.thumb256Url ||
                        (p.isDemo ? getDemoPhotoDataUrl(p, 256) : '')
                      }
                      alt={p.title}
                    />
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
                  checked={settings.dynamicRoomLighting}
                  onChange={(e) =>
                    setSettings((s) => ({
                      ...s,
                      dynamicRoomLighting: e.target.checked,
                    }))
                  }
                />
                <span>
                  Tint Room Accent Lighting from Dominant Photo Colors
                </span>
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
                <span>Also Write `.xmp` Sidecar File Alongside Image</span>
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
                  Guided Auto-Tour Pause ({settings.autoTourIntervalSec}s per photo)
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

      {/* Full-Resolution Photo Inspector & XMP/Rename Editor Modal */}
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
        />
      )}
    </div>
  );
};
export default App;
