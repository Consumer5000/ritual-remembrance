import React, { useEffect, useRef } from 'react';
import { BuiltWorldLayout } from '../worlds/worldLayouts';
import { PhotoItem } from '../types/photo';

interface MinimapRadarProps {
  layout: BuiltWorldLayout;
  photosById: Map<string, PhotoItem>;
  playerPosition: [number, number, number];
  playerYaw: number;
  onTeleportToXZ: (x: number, z: number) => void;
}

export const MinimapRadar: React.FC<MinimapRadarProps> = ({
  layout,
  photosById,
  playerPosition,
  playerYaw,
  onTeleportToXZ,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const scaleMetersPerPixel = 0.55; // ~99m span across 180px radar

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;

    ctx.clearRect(0, 0, w, h);

    // Subtle radar rings
    ctx.strokeStyle = 'rgba(212, 163, 89, 0.14)';
    ctx.lineWidth = 1;
    for (const r of [28, 56, 82]) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    const [px, , pz] = playerPosition;
    const toScreen = (wx: number, wz: number): [number, number] => [
      cx + (wx - px) / scaleMetersPerPixel,
      cy + (wz - pz) / scaleMetersPerPixel,
    ];

    // Draw architectural walls
    ctx.strokeStyle = 'rgba(235, 232, 224, 0.48)';
    ctx.lineWidth = 1.6;
    for (const wall of layout.walls) {
      const [sx, sy] = toScreen(wall.start[0], wall.start[1]);
      const [ex, ey] = toScreen(wall.end[0], wall.end[1]);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, ey);
      ctx.stroke();
    }

    // Draw On This Day Portal ring if present
    if (layout.onThisDayPortal) {
      const [ox, oy] = toScreen(
        layout.onThisDayPortal.position[0],
        layout.onThisDayPortal.position[2]
      );
      ctx.strokeStyle = '#d7b56d';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ox, oy, 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Draw photo dots colored by their dominant hex
    for (const pl of layout.placements) {
      const [mx, my] = toScreen(pl.position[0], pl.position[2]);
      if (mx < 4 || mx > w - 4 || my < 4 || my > h - 4) continue;
      const p = photosById.get(pl.photoId);
      ctx.fillStyle = p?.dominantHex || pl.accentColor || '#d4a359';
      ctx.beginPath();
      ctx.arc(mx, my, p?.favorite ? 2.8 : 2.0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Draw player viewing cone at center
    const lookAngle = -playerYaw - Math.PI / 2;
    ctx.fillStyle = 'rgba(243, 190, 104, 0.22)';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, 24, lookAngle - 0.45, lookAngle + 0.45);
    ctx.closePath();
    ctx.fill();

    // Player center marker
    ctx.fillStyle = '#f5f2eb';
    ctx.beginPath();
    ctx.arc(cx, cy, 3.6, 0, Math.PI * 2);
    ctx.fill();
  }, [layout, photosById, playerPosition, playerYaw]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;
    const dx = (clickX - canvas.width / 2) * scaleMetersPerPixel;
    const dz = (clickY - canvas.height / 2) * scaleMetersPerPixel;
    onTeleportToXZ(playerPosition[0] + dx, playerPosition[2] + dz);
  };

  return (
    <div className="minimap-card" title="Click anywhere on radar to teleport">
      <div className="minimap-header">
        <span>SPATIAL RADAR</span>
        <span className="coords-text">
          {Math.round(playerPosition[0])}m, {Math.round(playerPosition[2])}m
        </span>
      </div>
      <canvas
        ref={canvasRef}
        id="ritual-minimap-canvas"
        width={184}
        height={184}
        onClick={handleClick}
      />
      <div className="minimap-footer">Click radar to teleport</div>
    </div>
  );
};
