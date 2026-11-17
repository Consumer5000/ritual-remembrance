import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  ExternalLink,
  FolderOpen,
  Heart,
  Lock,
  Maximize2,
  RotateCcw,
  Save,
  Star,
  Tag,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ColorLabel,
  PhotoItem,
  PhotoMetadataPatch,
} from '../types/photo';
import {
  getDemoPhotoDataUrl,
  renderDemoPhotoCanvas,
} from '../utils/proceduralArtTexture';

interface PhotoInspectorModalProps {
  photo: PhotoItem;
  readOnlyMode: boolean;
  isDesktopApp: boolean;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSavePatch: (photoId: string, patch: PhotoMetadataPatch) => Promise<void>;
  onTeleportToPhoto: (photoId: string) => void;
  onShowInExplorer: (filePath: string) => void;
  onOpenExternalApp: (filePath: string) => void;
}

const COLOR_LABELS: { id: ColorLabel; name: string; hex: string }[] = [
  { id: 'none', name: 'None', hex: '#4a4f5d' },
  { id: 'amber', name: 'Amber', hex: '#e8a84b' },
  { id: 'red', name: 'Crimson', hex: '#e05a47' },
  { id: 'emerald', name: 'Emerald', hex: '#48b885' },
  { id: 'azure', name: 'Azure', hex: '#4ca8e0' },
  { id: 'violet', name: 'Violet', hex: '#9b6be8' },
];

export const PhotoInspectorModal: React.FC<PhotoInspectorModalProps> = ({
  photo,
  readOnlyMode,
  isDesktopApp,
  onClose,
  onPrev,
  onNext,
  onSavePatch,
  onTeleportToPhoto,
  onShowInExplorer,
  onOpenExternalApp,
}) => {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });

  // Editable form state
  const [fileName, setFileName] = useState(photo.fileName);
  const [title, setTitle] = useState(photo.title);
  const [description, setDescription] = useState(photo.description);
  const [favorite, setFavorite] = useState(photo.favorite);
  const [rating, setRating] = useState(photo.rating);
  const [colorLabel, setColorLabel] = useState<ColorLabel>(photo.colorLabel);
  const [dateTakenInput, setDateTakenInput] = useState(
    photo.dateTaken ? photo.dateTaken.slice(0, 16) : ''
  );
  const [tags, setTags] = useState<string[]>(photo.tags);
  const [newTagInput, setNewTagInput] = useState('');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');

  const animCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setFileName(photo.fileName);
    setTitle(photo.title);
    setDescription(photo.description);
    setFavorite(photo.favorite);
    setRating(photo.rating);
    setColorLabel(photo.colorLabel);
    setDateTakenInput(photo.dateTaken ? photo.dateTaken.slice(0, 16) : '');
    setTags([...photo.tags]);
    setSaveStatus('idle');
    setErrorMsg('');
  }, [photo]);

  // Animated GIF playback in inspector for demo GIF items
  useEffect(() => {
    if (!photo.isDemo || !photo.isAnimatedGif || !animCanvasRef.current) return;
    let frame = 0;
    let raf = 0;
    const renderLoop = () => {
      frame += 0.04;
      const srcCanvas = renderDemoPhotoCanvas(photo, 1024, frame);
      const target = animCanvasRef.current;
      if (target) {
        target.width = srcCanvas.width;
        target.height = srcCanvas.height;
        const ctx = target.getContext('2d');
        ctx?.drawImage(srcCanvas, 0, 0);
      }
      raf = requestAnimationFrame(renderLoop);
    };
    raf = requestAnimationFrame(renderLoop);
    return () => cancelAnimationFrame(raf);
  }, [photo]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') onPrev();
      if (e.key === 'ArrowRight') onNext();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, onPrev, onNext]);

  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (readOnlyMode) {
      setErrorMsg('Read-Only Safety Lock is enabled in Settings.');
      setSaveStatus('error');
      return;
    }
    setSaveStatus('saving');
    setErrorMsg('');
    try {
      const isoDate = dateTakenInput
        ? new Date(dateTakenInput).toISOString()
        : '';
      await onSavePatch(photo.id, {
        newFileName: fileName.trim(),
        title: title.trim(),
        description: description.trim(),
        favorite,
        rating,
        colorLabel,
        tags,
        dateTaken: isoDate,
      });
      setSaveStatus('saved');
      setTimeout(() => setSaveStatus('idle'), 2400);
    } catch (err: any) {
      setErrorMsg(String(err?.message || 'Failed to save metadata'));
      setSaveStatus('error');
    }
  };

  const handleAddTag = () => {
    const clean = newTagInput.trim();
    if (!clean) return;
    if (!tags.includes(clean)) {
      setTags([...tags, clean]);
    }
    setNewTagInput('');
  };

  const imageSrc =
    photo.fullUrl ||
    photo.thumb1024Url ||
    (photo.isDemo ? getDemoPhotoDataUrl(photo, 1024) : '');

  const fileSizeMb = (photo.fileSizeBytes / (1024 * 1024)).toFixed(2);

  return (
    <div className="inspector-backdrop" role="dialog" aria-modal="true">
      <div className="inspector-container">
        {/* Left: High-Resolution Interactive Image Stage */}
        <div
          className="inspector-stage"
          onWheel={(e) => {
            e.preventDefault();
            const delta = e.deltaY < 0 ? 0.25 : -0.25;
            setZoom((z) => Math.max(1, Math.min(5, Number((z + delta).toFixed(2)))));
          }}
          onMouseDown={(e) => {
            if (zoom <= 1) return;
            setIsPanning(true);
            setPanStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
          }}
          onMouseMove={(e) => {
            if (!isPanning) return;
            setPan({ x: e.clientX - panStart.x, y: e.clientY - panStart.y });
          }}
          onMouseUp={() => setIsPanning(false)}
          onMouseLeave={() => setIsPanning(false)}
        >
          <div className="inspector-stage-toolbar">
            <button
              type="button"
              className="stage-pill-btn"
              onClick={() => setZoom((z) => Math.max(1, z - 0.5))}
              title="Zoom Out"
            >
              <ZoomOut size={15} />
            </button>
            <span className="stage-zoom-readout">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              className="stage-pill-btn"
              onClick={() => setZoom((z) => Math.min(5, z + 0.5))}
              title="Zoom In"
            >
              <ZoomIn size={15} />
            </button>
            <button
              type="button"
              className="stage-pill-btn"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              title="Reset View"
            >
              <Maximize2 size={15} />
            </button>
            <button
              type="button"
              className="stage-pill-btn accent"
              onClick={() => {
                onTeleportToPhoto(photo.id);
                onClose();
              }}
            >
              <Compass size={15} />
              <span>Fly Here in 3D</span>
            </button>
          </div>

          <button
            type="button"
            className="stage-nav-arrow left"
            onClick={onPrev}
            title="Previous Photograph (Left Arrow)"
          >
            <ChevronLeft size={24} />
          </button>

          <div
            className="inspector-artwork-wrapper"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              cursor: zoom > 1 ? (isPanning ? 'grabbing' : 'grab') : 'default',
            }}
          >
            {photo.isDemo && photo.isAnimatedGif ? (
              <canvas ref={animCanvasRef} className="inspector-artwork-img" />
            ) : (
              <img
                src={imageSrc}
                alt={photo.title}
                className="inspector-artwork-img"
                draggable={false}
              />
            )}
          </div>

          <button
            type="button"
            className="stage-nav-arrow right"
            onClick={onNext}
            title="Next Photograph (Right Arrow)"
          >
            <ChevronRight size={24} />
          </button>

          <div className="inspector-stage-footer">
            <span className="ext-badge">{photo.extension.toUpperCase()}</span>
            {photo.isAnimatedGif && <span className="ext-badge gif">ANIMATED GIF</span>}
            <span>
              {photo.width} × {photo.height} px ({fileSizeMb} MB)
            </span>
            <span>·</span>
            <span>{photo.folderName}</span>
          </div>
        </div>

        {/* Right: Metadata Details, Disk File Rename & XMP Writer Panel */}
        <aside className="inspector-sidebar">
          <div className="inspector-sidebar-header">
            <div>
              <span className="eyebrow-label">ARCHIVE INSPECTOR & XMP WRITER</span>
              <h2 className="inspector-title">{photo.title}</h2>
            </div>
            <button
              type="button"
              id="close-inspector-btn"
              className="icon-close-btn"
              onClick={onClose}
              title="Close Inspector (Esc)"
            >
              <X size={18} />
            </button>
          </div>

          <form className="inspector-form" onSubmit={handleSave}>
            {/* Quick Favorite & 1-5 Star Rating Row */}
            <div className="inspector-rating-bar">
              <button
                type="button"
                className={`fav-toggle-btn ${favorite ? 'active' : ''}`}
                onClick={() => setFavorite((f) => !f)}
              >
                <Heart size={16} fill={favorite ? 'currentColor' : 'none'} />
                <span>{favorite ? 'Favorited' : 'Favorite'}</span>
              </button>

              <div className="star-rating-group" title="XMP Star Rating (1-5)">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    className={`star-btn ${rating >= star ? 'filled' : ''}`}
                    onClick={() => setRating(rating === star ? 0 : star)}
                  >
                    <Star size={16} fill={rating >= star ? 'currentColor' : 'none'} />
                  </button>
                ))}
              </div>
            </div>

            {/* File Rename on Disk */}
            <div className="form-group">
              <label htmlFor="photo-filename-input">
                File Name on Disk {isDesktopApp ? '(Renames file)' : '(Rename)'}
              </label>
              <input
                id="photo-filename-input"
                type="text"
                value={fileName}
                onChange={(e) => setFileName(e.target.value)}
                disabled={readOnlyMode}
              />
            </div>

            {/* Artwork Title & Description (XMP dc:title / dc:description) */}
            <div className="form-group">
              <label htmlFor="photo-title-input">Title (XMP dc:title)</label>
              <input
                id="photo-title-input"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                disabled={readOnlyMode}
              />
            </div>

            <div className="form-group">
              <label htmlFor="photo-desc-input">Description / Notes (XMP dc:description)</label>
              <textarea
                id="photo-desc-input"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={readOnlyMode}
              />
            </div>

            {/* Date Taken (moves photo across Year Houses / Month Rooms in Timeline Town) */}
            <div className="form-group">
              <label htmlFor="photo-date-input">
                Date Taken (Organizes Timeline Town Year & Month Room)
              </label>
              <div className="date-input-row">
                <input
                  id="photo-date-input"
                  type="datetime-local"
                  value={dateTakenInput}
                  onChange={(e) => setDateTakenInput(e.target.value)}
                  disabled={readOnlyMode}
                />
                {dateTakenInput && (
                  <button
                    type="button"
                    className="btn-subtle-small"
                    onClick={() => setDateTakenInput('')}
                    title="Clear date (moves photo to Undated Shed)"
                  >
                    Undated
                  </button>
                )}
              </div>
            </div>

            {/* Color Label */}
            <div className="form-group">
              <label>XMP Color Label</label>
              <div className="color-label-dots">
                {COLOR_LABELS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`color-dot-btn ${colorLabel === c.id ? 'selected' : ''}`}
                    style={{ '--dot-color': c.hex } as React.CSSProperties}
                    onClick={() => setColorLabel(c.id)}
                    title={c.name}
                  >
                    <span className="dot-core" />
                    <span className="dot-name">{c.name}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* XMP Subject Tags */}
            <div className="form-group">
              <label>Tags (XMP dc:subject)</label>
              <div className="tags-chip-list">
                {tags.map((t) => (
                  <span key={t} className="tag-chip">
                    <Tag size={11} />
                    {t}
                    {!readOnlyMode && (
                      <button
                        type="button"
                        onClick={() => setTags(tags.filter((x) => x !== t))}
                        aria-label={`Remove ${t}`}
                      >
                        ×
                      </button>
                    )}
                  </span>
                ))}
              </div>
              {!readOnlyMode && (
                <div className="tag-add-row">
                  <input
                    type="text"
                    placeholder="Add tag (e.g. Kyoto, Film, Portrait)..."
                    value={newTagInput}
                    onChange={(e) => setNewTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddTag();
                      }
                    }}
                  />
                  <button type="button" className="btn-subtle-small" onClick={handleAddTag}>
                    Add
                  </button>
                </div>
              )}
            </div>

            {/* Save to File / XMP CTA */}
            <div className="inspector-save-row">
              <button
                type="submit"
                id="save-photo-metadata-btn"
                className="btn-primary-gold full-width"
                disabled={readOnlyMode || saveStatus === 'saving'}
              >
                {readOnlyMode ? (
                  <>
                    <Lock size={15} />
                    <span>Read-Only Mode Enabled</span>
                  </>
                ) : saveStatus === 'saved' ? (
                  <>
                    <Check size={15} />
                    <span>Saved to File & XMP Index</span>
                  </>
                ) : (
                  <>
                    <Save size={15} />
                    <span>Apply Rename & Write XMP Metadata</span>
                  </>
                )}
              </button>
              {errorMsg && <p className="save-error-text">{errorMsg}</p>}
            </div>
          </form>

          {/* Technical EXIF & Color Telemetry Readout */}
          <div className="exif-telemetry-box">
            <div className="exif-box-title">
              <Camera size={14} />
              <span>EXIF & CHROMATIC TELEMETRY</span>
            </div>
            <div className="exif-grid">
              <div>
                <span>Camera</span>
                <strong>{photo.exif.cameraModel || 'Archival Scan'}</strong>
              </div>
              <div>
                <span>Lens</span>
                <strong>{photo.exif.lensModel || 'Prime Optics'}</strong>
              </div>
              <div>
                <span>Exposure</span>
                <strong>
                  {[photo.exif.aperture, photo.exif.shutterSpeed, photo.exif.iso ? `ISO ${photo.exif.iso}` : '']
                    .filter(Boolean)
                    .join(' · ') || 'Natural Light'}
                </strong>
              </div>
              <div>
                <span>Focal / Ratio</span>
                <strong>
                  {photo.exif.focalLength || '35mm'} · {photo.aspectRatio}:1
                </strong>
              </div>
              <div>
                <span>Dominant HSL</span>
                <strong className="swatch-inline">
                  <i style={{ background: photo.dominantHex }} />
                  {photo.dominantHex.toUpperCase()} ({photo.dominantHsl.h}°, {photo.dominantHsl.s}%,{' '}
                  {photo.dominantHsl.l}%)
                </strong>
              </div>
              <div>
                <span>Location</span>
                <strong>
                  {photo.exif.locationName ||
                    (photo.exif.gpsLat
                      ? `${photo.exif.gpsLat}, ${photo.exif.gpsLng}`
                      : 'Unrecorded')}
                </strong>
              </div>
            </div>

            {isDesktopApp && !photo.isDemo && (
              <div className="explorer-actions-row">
                <button
                  type="button"
                  className="btn-subtle-small"
                  onClick={() => onShowInExplorer(photo.filePath)}
                >
                  <FolderOpen size={13} />
                  <span>Show in Explorer</span>
                </button>
                <button
                  type="button"
                  className="btn-subtle-small"
                  onClick={() => onOpenExternalApp(photo.filePath)}
                >
                  <ExternalLink size={13} />
                  <span>Open in Default App</span>
                </button>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
