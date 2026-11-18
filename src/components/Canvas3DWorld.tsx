import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  AppSettings,
  MazeSubMode,
  PhotoItem,
  SpaceClusterMode,
  WorldId,
  WorldPlacement,
} from '../types/photo';
import {
  BuiltWorldLayout,
  DoorwayDescriptor,
  SignLabel3D,
  WallSegment3D,
} from '../worlds/worldLayouts';
import { sharedTextureStreamer } from '../utils/textureStreamer';
import { LiveMediaManager } from '../utils/liveMediaManager';

interface Canvas3DWorldProps {
  layout: BuiltWorldLayout;
  photosById: Map<string, PhotoItem>;
  worldId: WorldId;
  spaceClusterMode: SpaceClusterMode;
  mazeSubMode: MazeSubMode;
  settings: AppSettings;
  isAutoTourActive: boolean;
  teleportTarget: {
    position: [number, number, number];
    lookAt: [number, number, number];
    nonce: number;
  } | null;
  onSelectPhoto: (photo: PhotoItem) => void;
  onHoverPhoto: (photo: PhotoItem | null, placement: WorldPlacement | null) => void;
  onQuickActionPhoto: (
    photo: PhotoItem,
    action: { type: 'favorite' } | { type: 'rating'; rating: number }
  ) => void;
  onOpenOnThisDayModal: () => void;
  onPlayerTransformChange: (pos: [number, number, number], yaw: number, currentRoomTitle: string) => void;
  onAutoTourPhotoChange: (photo: PhotoItem | null) => void;
  onEnterDoorway?: (targetNodeId: string, isBack?: boolean) => void;
}

interface PhotoMeshRecord {
  photoId: string;
  placement: WorldPlacement;
  group: THREE.Group;
  artMesh: THREE.Mesh;
  artMat: THREE.MeshBasicMaterial;
  frameMesh: THREE.Mesh;
  frameMat: THREE.MeshStandardMaterial;
  matMesh: THREE.Mesh;
  favBadge: THREE.Mesh;
  playBadge?: THREE.Mesh;
  progressFill?: THREE.Mesh;
  progressWidth: number;
  currentLod: 'none' | 'low' | 'high';
  liveActive: boolean;
  lastThumbKey: string;
}

interface DoorwayRecord {
  descriptor: DoorwayDescriptor;
  group: THREE.Group;
  portalMesh: THREE.Mesh;
  swirlMat: THREE.ShaderMaterial;
}

function createSignTexture(sign: SignLabel3D): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(12, 14, 20, 0.88)';
  ctx.beginPath();
  ctx.roundRect(12, 12, 1000, 232, 20);
  ctx.fill();

  ctx.strokeStyle = sign.accentHex || '#d4a359';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = sign.accentHex || '#d4a359';
  ctx.fillRect(42, 48, 8, 160);

  ctx.fillStyle = '#f5f2eb';
  ctx.font = '600 54px "Cormorant Garamond", Georgia, serif';
  ctx.fillText(sign.text.slice(0, 34), 74, 118);

  if (sign.subtext) {
    ctx.fillStyle = 'rgba(220, 216, 208, 0.78)';
    ctx.font = '500 26px "JetBrains Mono", monospace';
    ctx.fillText(sign.subtext.slice(0, 56), 74, 178);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createPlayBadgeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgba(10, 12, 18, 0.78)';
  ctx.beginPath();
  ctx.arc(64, 64, 54, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(245, 198, 118, 0.9)';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = '#f5f2eb';
  ctx.beginPath();
  ctx.moveTo(50, 40);
  ctx.lineTo(50, 88);
  ctx.lineTo(90, 64);
  ctx.closePath();
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSoftGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(255,255,255,0.65)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createArchShapeGeometry(width: number, height: number): THREE.ShapeGeometry {
  const r = width * 0.5;
  const straightH = Math.max(0.4, height - r);
  const shape = new THREE.Shape();
  shape.moveTo(-r, 0);
  shape.lineTo(-r, straightH);
  shape.absarc(0, straightH, r, Math.PI, 0, true);
  shape.lineTo(r, 0);
  shape.closePath();
  const geo = new THREE.ShapeGeometry(shape, 28);
  // Normalize UVs to 0..1 across the arch bounding box so cover photos map cleanly
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    uv.setXY(i, (x + r) / Math.max(0.01, width), y / Math.max(0.01, height));
  }
  uv.needsUpdate = true;
  return geo;
}

function resolveWallCollisions(pos: THREE.Vector3, walls: WallSegment3D[], playerRadius = 0.3): void {
  for (let iter = 0; iter < 3; iter++) {
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i];
      if (w.isRoof || (w.baseY && w.baseY > 1.5)) continue;
      const ax = w.start[0];
      const az = w.start[1];
      const bx = w.end[0];
      const bz = w.end[1];
      const abx = bx - ax;
      const abz = bz - az;
      const abLenSq = abx * abx + abz * abz;
      if (abLenSq < 0.001) continue;
      const t = Math.max(
        0,
        Math.min(1, ((pos.x - ax) * abx + (pos.z - az) * abz) / abLenSq)
      );
      const cx = ax + abx * t;
      const cz = az + abz * t;
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const distSq = dx * dx + dz * dz;
      const minDist = playerRadius + (w.thickness || 0.28) * 0.5;
      if (distSq < minDist * minDist) {
        const dist = Math.sqrt(distSq);
        if (dist > 0.0001) {
          const push = minDist - dist;
          pos.x += (dx / dist) * push;
          pos.z += (dz / dist) * push;
        } else {
          pos.x += minDist;
        }
      }
    }
  }
}

export const Canvas3DWorld: React.FC<Canvas3DWorldProps> = ({
  layout,
  photosById,
  worldId,
  spaceClusterMode,
  mazeSubMode,
  settings,
  isAutoTourActive,
  teleportTarget,
  onSelectPhoto,
  onHoverPhoto,
  onQuickActionPhoto,
  onOpenOnThisDayModal,
  onPlayerTransformChange,
  onAutoTourPhotoChange,
  onEnterDoorway,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const photosByIdRef = useRef(photosById);
  photosByIdRef.current = photosById;
  const autoTourRef = useRef(isAutoTourActive);
  autoTourRef.current = isAutoTourActive;

  const callbacksRef = useRef({
    onSelectPhoto,
    onHoverPhoto,
    onQuickActionPhoto,
    onOpenOnThisDayModal,
    onPlayerTransformChange,
    onAutoTourPhotoChange,
    onEnterDoorway,
  });
  callbacksRef.current = {
    onSelectPhoto,
    onHoverPhoto,
    onQuickActionPhoto,
    onOpenOnThisDayModal,
    onPlayerTransformChange,
    onAutoTourPhotoChange,
    onEnterDoorway,
  };

  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const lastSpawnKeyRef = useRef<string>('');
  const playerStateRef = useRef({
    position: new THREE.Vector3(...layout.spawnPosition),
    yaw: 0,
    pitch: 0,
    flyFlight: null as {
      fromPos: THREE.Vector3;
      toPos: THREE.Vector3;
      fromYaw: number;
      toYaw: number;
      fromPitch: number;
      toPitch: number;
      arcHeight: number;
      elapsed: number;
      duration: number;
    } | null,
  });

  // Smooth fly-to arc when teleporting from Search / Minimap / Room Jumper / Scrubber
  useEffect(() => {
    if (!teleportTarget) return;
    const pState = playerStateRef.current;
    const toPos = new THREE.Vector3(...teleportTarget.position);
    const dx = teleportTarget.lookAt[0] - teleportTarget.position[0];
    const dy = teleportTarget.lookAt[1] - teleportTarget.position[1];
    const dz = teleportTarget.lookAt[2] - teleportTarget.position[2];
    const toYaw = Math.atan2(-dx, -dz);
    const horizDist = Math.sqrt(dx * dx + dz * dz);
    const toPitch = Math.max(-1.2, Math.min(1.2, Math.atan2(dy, Math.max(0.01, horizDist))));
    const dist = pState.position.distanceTo(toPos);

    if (dist < 1.2) {
      pState.position.copy(toPos);
      pState.yaw = toYaw;
      pState.pitch = toPitch;
      pState.flyFlight = null;
      return;
    }

    // Shortest angular delta
    let yawDiff = ((toYaw - pState.yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (yawDiff < -Math.PI) yawDiff += Math.PI * 2;

    pState.flyFlight = {
      fromPos: pState.position.clone(),
      toPos,
      fromYaw: pState.yaw,
      toYaw: pState.yaw + yawDiff,
      fromPitch: pState.pitch,
      toPitch,
      arcHeight: Math.min(14, dist * 0.16),
      elapsed: 0,
      duration: Math.max(0.5, Math.min(1.75, dist / 45)),
    };
  }, [teleportTarget]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    const isSpace = worldId === 'space';
    const isTown = worldId === 'timeline';
    const isMaze = worldId === 'maze';
    const isDoorways = worldId === 'doorways';

    scene.background = new THREE.Color(
      isSpace ? '#04050a' : isTown ? '#0b0f17' : '#090b10'
    );
    scene.fog = new THREE.FogExp2(
      isSpace ? '#04050a' : isTown ? '#0b0f17' : '#090b10',
      isSpace ? 0.0065 : isTown ? 0.011 : isDoorways ? 0.011 : 0.014
    );

    const camera = new THREE.PerspectiveCamera(
      settingsRef.current.fov || 68,
      width / height,
      0.1,
      450
    );
    const audioListener = new THREE.AudioListener();
    camera.add(audioListener);
    cameraRef.current = camera;

    // Only reset player to spawn when switching worlds/modes/doorway halls — never on favorite/frame edits
    const spawnKey = `${worldId}|${mazeSubMode}|${spaceClusterMode}|${layout.spawnKey || ''}`;
    const pState = playerStateRef.current;
    if (lastSpawnKeyRef.current !== spawnKey) {
      lastSpawnKeyRef.current = spawnKey;
      pState.position.set(...layout.spawnPosition);
      const sdx = layout.spawnLookAt[0] - layout.spawnPosition[0];
      const sdz = layout.spawnLookAt[2] - layout.spawnPosition[2];
      pState.yaw = Math.atan2(-sdx, -sdz);
      pState.pitch = 0;
      pState.flyFlight = null;
    }

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Post-processing bloom composer (used when settings.cinematicBloom is on)
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.42,
      0.5,
      0.86
    );
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());

    // Base ambient & hemisphere lighting
    const hemiLight = new THREE.HemisphereLight(
      isSpace ? '#8ab4f8' : isTown ? '#d8e4ff' : '#f5efe6',
      isSpace ? '#090b14' : '#181a22',
      isSpace ? 0.9 : 1.05
    );
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight('#fff6e8', isSpace ? 0.5 : 0.85);
    dirLight.position.set(25, 48, 32);
    scene.add(dirLight);

    const disposableGeometries: THREE.BufferGeometry[] = [];
    const disposableMaterials: THREE.Material[] = [];
    const disposableTextures: THREE.Texture[] = [];

    const playBadgeTex = createPlayBadgeTexture();
    const softGlowTex = createSoftGlowTexture();
    disposableTextures.push(playBadgeTex, softGlowTex);

    // 1. World Environment Geometry (Floor, Paths, Lanterns, Starfield, Nebula Clouds)
    if (!isSpace) {
      const floorGeo = new THREE.PlaneGeometry(420, 420);
      disposableGeometries.push(floorGeo);
      const floorMat = new THREE.MeshStandardMaterial({
        color: isTown ? '#111816' : '#101218',
        roughness: isTown ? 0.82 : 0.32,
        metalness: isTown ? 0.08 : 0.22,
      });
      disposableMaterials.push(floorMat);
      const floorMesh = new THREE.Mesh(floorGeo, floorMat);
      floorMesh.rotation.x = -Math.PI / 2;
      floorMesh.position.y = 0;
      scene.add(floorMesh);

      if (isTown) {
        const pathGeo = new THREE.PlaneGeometry(9.5, 320);
        disposableGeometries.push(pathGeo);
        const pathMat = new THREE.MeshStandardMaterial({
          color: '#1d212b',
          roughness: 0.45,
          metalness: 0.18,
        });
        disposableMaterials.push(pathMat);
        const pathMesh = new THREE.Mesh(pathGeo, pathMat);
        pathMesh.rotation.x = -Math.PI / 2;
        pathMesh.position.set(0, 0.02, -80);
        scene.add(pathMesh);

        // Warm promenade lanterns along the central avenue
        const postGeo = new THREE.CylinderGeometry(0.06, 0.08, 2.7, 10);
        const orbGeo = new THREE.SphereGeometry(0.18, 12, 12);
        const postMat = new THREE.MeshStandardMaterial({ color: '#1b1e26', metalness: 0.6, roughness: 0.4 });
        const orbMat = new THREE.MeshBasicMaterial({ color: '#ffcf86' });
        disposableGeometries.push(postGeo, orbGeo);
        disposableMaterials.push(postMat, orbMat);
        for (let lz = 0; lz >= -150; lz -= 16) {
          for (const lx of [-4.4, 4.4]) {
            const post = new THREE.Mesh(postGeo, postMat);
            post.position.set(lx, 1.35, lz);
            scene.add(post);
            const orb = new THREE.Mesh(orbGeo, orbMat);
            orb.position.set(lx, 2.8, lz);
            scene.add(orb);
          }
        }

        for (const room of layout.rooms) {
          if (room.id.startsWith('year-house-')) {
            const rw = room.bounds.maxX - room.bounds.minX;
            const rz = room.bounds.maxZ - room.bounds.minZ;
            const hFloorGeo = new THREE.PlaneGeometry(rw, rz);
            disposableGeometries.push(hFloorGeo);
            const hFloorMat = new THREE.MeshStandardMaterial({
              color: '#191c24',
              roughness: 0.35,
              metalness: 0.2,
            });
            disposableMaterials.push(hFloorMat);
            const hFloor = new THREE.Mesh(hFloorGeo, hFloorMat);
            hFloor.rotation.x = -Math.PI / 2;
            hFloor.position.set(
              (room.bounds.minX + room.bounds.maxX) * 0.5,
              0.03,
              (room.bounds.minZ + room.bounds.maxZ) * 0.5
            );
            scene.add(hFloor);
          }
        }
      }
    }

    // Starfield + Volumetric Nebula Clouds for Space (and night sky above Timeline Town)
    if (isSpace || isTown) {
      const starCount = isSpace ? 2600 : 1200;
      const starPositions = new Float32Array(starCount * 3);
      const starColors = new Float32Array(starCount * 3);
      const cTmp = new THREE.Color();

      for (let i = 0; i < starCount; i++) {
        const r = 70 + Math.random() * 160;
        const theta = Math.random() * Math.PI * 2;
        const phi = isTown
          ? Math.random() * (Math.PI * 0.46)
          : Math.acos(2 * Math.random() - 1);
        starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        starPositions[i * 3 + 1] = isTown
          ? Math.abs(r * Math.cos(phi)) + 14
          : r * Math.cos(phi);
        starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

        cTmp.setHSL((i * 0.13) % 1, 0.55, 0.78 + Math.random() * 0.22);
        starColors[i * 3] = cTmp.r;
        starColors[i * 3 + 1] = cTmp.g;
        starColors[i * 3 + 2] = cTmp.b;
      }

      const starGeo = new THREE.BufferGeometry();
      starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
      starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
      disposableGeometries.push(starGeo);

      const starMat = new THREE.PointsMaterial({
        size: isSpace ? 0.55 : 0.45,
        vertexColors: true,
        transparent: true,
        opacity: 0.88,
      });
      disposableMaterials.push(starMat);
      scene.add(new THREE.Points(starGeo, starMat));

      if (isSpace) {
        // Soft additive nebula clouds tinted by the library's own colors
        const samplePlacements = layout.placements;
        const nebulaCount = Math.min(18, Math.max(6, samplePlacements.length));
        for (let n = 0; n < nebulaCount; n++) {
          const pl = samplePlacements[(n * 11) % Math.max(1, samplePlacements.length)];
          const hex = pl?.accentColor || '#5e87eb';
          const spMat = new THREE.SpriteMaterial({
            map: softGlowTex,
            color: hex,
            transparent: true,
            opacity: 0.16,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          });
          disposableMaterials.push(spMat);
          const sprite = new THREE.Sprite(spMat);
          if (pl) {
            sprite.position.set(
              pl.position[0] * 1.15,
              pl.position[1] + (n % 2 === 0 ? 4 : -4),
              pl.position[2] * 1.15
            );
          } else {
            sprite.position.set(Math.sin(n) * 35, (n - 8) * 3, Math.cos(n) * 35);
          }
          sprite.scale.setScalar(26 + (n % 5) * 7);
          scene.add(sprite);
        }
      }

      if (isSpace && spaceClusterMode === 'color-vibe') {
        for (const radius of [20, 34, 48]) {
          const ringGeo = new THREE.RingGeometry(radius - 0.08, radius + 0.08, 96);
          disposableGeometries.push(ringGeo);
          const ringMat = new THREE.MeshBasicMaterial({
            color: '#d4a359',
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.16,
          });
          disposableMaterials.push(ringMat);
          const ring = new THREE.Mesh(ringGeo, ringMat);
          ring.rotation.x = -Math.PI / 2;
          ring.position.y = 3;
          scene.add(ring);
        }
      }
    }

    // 2. Build Architectural Walls & Dynamic Cove Accent Strips
    for (const w of layout.walls) {
      const dx = w.end[0] - w.start[0];
      const dz = w.end[1] - w.start[1];
      const length = Math.sqrt(dx * dx + dz * dz);
      if (length < 0.05) continue;

      const cx = (w.start[0] + w.end[0]) * 0.5;
      const cz = (w.start[1] + w.end[1]) * 0.5;
      const angle = Math.atan2(dz, dx);

      const wallGeo = new THREE.BoxGeometry(length, w.height, w.thickness);
      disposableGeometries.push(wallGeo);
      const wallMat = new THREE.MeshStandardMaterial({
        color: w.colorHex,
        roughness: 0.65,
        metalness: 0.12,
      });
      disposableMaterials.push(wallMat);

      const wallMesh = new THREE.Mesh(wallGeo, wallMat);
      wallMesh.position.set(cx, (w.baseY || 0) + w.height * 0.5, cz);
      wallMesh.rotation.y = -angle;
      scene.add(wallMesh);

      if (w.accentHex) {
        const trimGeo = new THREE.BoxGeometry(length, 0.06, w.thickness + 0.04);
        disposableGeometries.push(trimGeo);
        const trimMat = new THREE.MeshBasicMaterial({
          color: settingsRef.current.dynamicRoomLighting ? w.accentHex : '#d4a359',
        });
        disposableMaterials.push(trimMat);
        const topTrim = new THREE.Mesh(trimGeo, trimMat);
        topTrim.position.set(cx, (w.baseY || 0) + w.height - 0.04, cz);
        topTrim.rotation.y = -angle;
        scene.add(topTrim);
      }
    }

    // 3. Dynamic Room Accent Point Lights
    layout.rooms.slice(0, 18).forEach((room) => {
      const rx = (room.bounds.minX + room.bounds.maxX) * 0.5;
      const rz = (room.bounds.minZ + room.bounds.maxZ) * 0.5;
      const ry = (room.bounds.centerY || 0) + 3.8;
      const pLight = new THREE.PointLight(
        settingsRef.current.dynamicRoomLighting ? room.accentHex : '#fff2dc',
        isSpace ? 1.8 : 1.35,
        24,
        1.4
      );
      pLight.position.set(rx, ry, rz);
      scene.add(pLight);
    });

    // 4. 3D Architectural Signs
    const signMeshes: { mesh: THREE.Mesh; isSpaceSign: boolean }[] = [];
    for (const sign of layout.signs) {
      const tex = createSignTexture(sign);
      disposableTextures.push(tex);
      const sGeo = new THREE.PlaneGeometry(4.4 * sign.scale, 1.1 * sign.scale);
      disposableGeometries.push(sGeo);
      const sMat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        side: THREE.DoubleSide,
      });
      disposableMaterials.push(sMat);
      const sMesh = new THREE.Mesh(sGeo, sMat);
      sMesh.position.set(...sign.position);
      sMesh.rotation.y = sign.rotationY;
      scene.add(sMesh);
      signMeshes.push({ mesh: sMesh, isSpaceSign: isSpace });
    }

    // 5. "On This Day" Illuminated Spawn Portal
    const portalGroup = new THREE.Group();
    portalGroup.position.set(...layout.onThisDayPortal.position);
    const torusGeo = new THREE.TorusGeometry(2.1, 0.07, 20, 72);
    disposableGeometries.push(torusGeo);
    const torusMat = new THREE.MeshBasicMaterial({ color: '#f3be68' });
    disposableMaterials.push(torusMat);
    const portalRing = new THREE.Mesh(torusGeo, torusMat);
    portalRing.position.y = 2.2;
    portalGroup.add(portalRing);

    const innerDiscGeo = new THREE.CircleGeometry(2.02, 48);
    disposableGeometries.push(innerDiscGeo);
    const innerDiscMat = new THREE.MeshBasicMaterial({
      color: '#e6a94e',
      transparent: true,
      opacity: 0.13,
      side: THREE.DoubleSide,
    });
    disposableMaterials.push(innerDiscMat);
    const portalDisc = new THREE.Mesh(innerDiscGeo, innerDiscMat);
    portalDisc.position.y = 2.2;
    portalDisc.userData = { isOnThisDayPortal: true };
    portalGroup.add(portalDisc);
    scene.add(portalGroup);

    const interactableMeshes: THREE.Object3D[] = [portalDisc];

    // 5b. Doorway Portals (World 5: Folders as Doorways)
    const doorwayRecords: DoorwayRecord[] = [];
    if (layout.doorways && layout.doorways.length > 0) {
      for (const dw of layout.doorways) {
        const group = new THREE.Group();
        group.position.set(...dw.position);
        group.rotation.y = dw.rotationY;

        const r = dw.width * 0.5;
        const straightH = Math.max(0.4, dw.height - r);
        const pillarGeo = new THREE.BoxGeometry(0.16, straightH, 0.22);
        const archTorusGeo = new THREE.TorusGeometry(r, 0.085, 14, 40, Math.PI);
        const archPortalGeo = createArchShapeGeometry(dw.width, dw.height);
        const thresholdGeo = new THREE.PlaneGeometry(dw.width + 0.5, 1.1);
        disposableGeometries.push(pillarGeo, archTorusGeo, archPortalGeo, thresholdGeo);

        const trimMat = new THREE.MeshStandardMaterial({
          color: '#221f1b',
          roughness: 0.3,
          metalness: 0.5,
          emissive: new THREE.Color(dw.accentHex || '#d8b278'),
          emissiveIntensity: 0.45,
        });
        disposableMaterials.push(trimMat);

        const leftPillar = new THREE.Mesh(pillarGeo, trimMat);
        leftPillar.position.set(-r, straightH * 0.5, 0);
        const rightPillar = new THREE.Mesh(pillarGeo, trimMat);
        rightPillar.position.set(r, straightH * 0.5, 0);
        const archRing = new THREE.Mesh(archTorusGeo, trimMat);
        archRing.position.set(0, straightH, 0);
        group.add(leftPillar, rightPillar, archRing);

        // Cover photo preview inside the portal arch
        const portalMat = new THREE.MeshBasicMaterial({
          color: dw.accentHex || '#3a4258',
          side: THREE.DoubleSide,
        });
        disposableMaterials.push(portalMat);
        const coverId = dw.previewPhotoIds[0];
        if (coverId) {
          const coverPhoto = photosByIdRef.current.get(coverId);
          if (coverPhoto) {
            const tex = sharedTextureStreamer.getOrLoadTexture(coverPhoto, 'low', (loaded) => {
              portalMat.map = loaded;
              portalMat.color.set('#ffffff');
              portalMat.needsUpdate = true;
            });
            if (tex) {
              portalMat.map = tex;
              portalMat.color.set('#ffffff');
            }
          }
        }

        const portalMesh = new THREE.Mesh(archPortalGeo, portalMat);
        portalMesh.position.z = 0.01;
        portalMesh.userData = {
          doorwayTargetId: dw.targetNodeId,
          doorwayIsBack: dw.isBack,
        };
        group.add(portalMesh);
        interactableMeshes.push(portalMesh);

        // Shimmering portal veil shader over the arch
        const swirlMat = new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          uniforms: {
            uTime: { value: 0 },
            uColor: { value: new THREE.Color(dw.accentHex || '#d8b278') },
          },
          vertexShader: `
            varying vec2 vUv;
            void main() {
              vUv = uv;
              gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            }
          `,
          fragmentShader: `
            varying vec2 vUv;
            uniform float uTime;
            uniform vec3 uColor;
            void main() {
              vec2 p = vUv - vec2(0.5, 0.48);
              float d = length(p);
              float ripple = sin(d * 20.0 - uTime * 2.6) * 0.5 + 0.5;
              float rim = smoothstep(0.18, 0.52, d);
              float alpha = (rim * 0.42 + ripple * 0.14);
              gl_FragColor = vec4(uColor, alpha);
            }
          `,
        });
        disposableMaterials.push(swirlMat);
        const swirlMesh = new THREE.Mesh(archPortalGeo, swirlMat);
        swirlMesh.position.z = 0.03;
        group.add(swirlMesh);

        // Threshold floor glow
        const threshMat = new THREE.MeshBasicMaterial({
          color: dw.accentHex || '#d8b278',
          transparent: true,
          opacity: 0.22,
          side: THREE.DoubleSide,
        });
        disposableMaterials.push(threshMat);
        const thresh = new THREE.Mesh(thresholdGeo, threshMat);
        thresh.rotation.x = -Math.PI / 2;
        thresh.position.set(0, 0.025, 0.45);
        group.add(thresh);

        // Sign plaque above the arch
        const signTex = createSignTexture({
          id: dw.id,
          text: dw.label,
          subtext: dw.sublabel,
          position: [0, 0, 0],
          rotationY: 0,
          scale: 0.72,
          accentHex: dw.accentHex,
        });
        disposableTextures.push(signTex);
        const signGeo = new THREE.PlaneGeometry(3.0, 0.75);
        disposableGeometries.push(signGeo);
        const signMat = new THREE.MeshBasicMaterial({
          map: signTex,
          transparent: true,
          side: THREE.DoubleSide,
        });
        disposableMaterials.push(signMat);
        const signMesh = new THREE.Mesh(signGeo, signMat);
        signMesh.position.set(0, dw.height + 0.48, 0.05);
        group.add(signMesh);

        scene.add(group);
        doorwayRecords.push({ descriptor: dw, group, portalMesh, swirlMat });
      }
    }

    // 6. Build Photo Frame & Artwork Meshes for all Placements
    const photoRecords: PhotoMeshRecord[] = [];
    const sharedUnitPlane = new THREE.PlaneGeometry(1, 1);
    const sharedUnitBox = new THREE.BoxGeometry(1, 1, 1);
    const favBadgeGeo = new THREE.CircleGeometry(0.09, 16);
    const playBadgeGeo = new THREE.PlaneGeometry(0.42, 0.42);
    disposableGeometries.push(sharedUnitPlane, sharedUnitBox, favBadgeGeo, playBadgeGeo);

    const favBadgeMat = new THREE.MeshBasicMaterial({ color: '#f5b841' });
    const playBadgeMat = new THREE.MeshBasicMaterial({
      map: playBadgeTex,
      transparent: true,
      depthWrite: false,
    });
    const progTrackMat = new THREE.MeshBasicMaterial({
      color: '#0b0d12',
      transparent: true,
      opacity: 0.7,
    });
    const progFillMat = new THREE.MeshBasicMaterial({ color: '#f3be68' });
    disposableMaterials.push(favBadgeMat, playBadgeMat, progTrackMat, progFillMat);

    for (const placement of layout.placements) {
      const photo = photosByIdRef.current.get(placement.photoId);
      if (!photo) continue;

      const group = new THREE.Group();
      group.position.set(...placement.position);
      group.rotation.set(...placement.rotation);

      const [w, h] = placement.scale;
      const fStyle = settingsRef.current.frameStyle;

      const framePad = fStyle === 'frameless' ? 0.02 : fStyle === 'classic-mat' ? 0.24 : 0.12;
      const frameColor =
        fStyle === 'halo'
          ? placement.accentColor || photo.dominantHex
          : fStyle === 'classic-mat'
          ? '#241d17'
          : '#12141b';

      const frameMat = new THREE.MeshStandardMaterial({
        color: frameColor,
        roughness: fStyle === 'halo' ? 0.2 : 0.45,
        metalness: fStyle === 'obsidian' ? 0.55 : 0.2,
        emissive:
          fStyle === 'halo'
            ? new THREE.Color(placement.accentColor || photo.dominantHex)
            : new THREE.Color('#000000'),
        emissiveIntensity: fStyle === 'halo' ? 0.45 : 0,
      });
      disposableMaterials.push(frameMat);

      const frameMesh = new THREE.Mesh(sharedUnitBox, frameMat);
      frameMesh.scale.set(w + framePad, h + framePad, 0.045);
      frameMesh.position.z = -0.026;
      group.add(frameMesh);

      const matMat = new THREE.MeshBasicMaterial({ color: '#f4f0e8' });
      disposableMaterials.push(matMat);
      const matMesh = new THREE.Mesh(sharedUnitPlane, matMat);
      matMesh.scale.set(w + 0.16, h + 0.16, 1);
      matMesh.position.z = -0.002;
      matMesh.visible = fStyle === 'classic-mat';
      group.add(matMesh);

      const artMat = new THREE.MeshBasicMaterial({
        color: photo.dominantHex || '#888888',
        side: THREE.DoubleSide,
      });
      disposableMaterials.push(artMat);

      const artMesh = new THREE.Mesh(sharedUnitPlane, artMat);
      artMesh.scale.set(w, h, 1);
      artMesh.position.z = 0.004;
      artMesh.userData = { photoId: photo.id, placement };
      group.add(artMesh);
      interactableMeshes.push(artMesh);

      const favBadge = new THREE.Mesh(favBadgeGeo, favBadgeMat);
      favBadge.position.set(w * 0.5 - 0.12, h * 0.5 - 0.12, 0.012);
      favBadge.visible = Boolean(photo.favorite);
      group.add(favBadge);

      let playBadge: THREE.Mesh | undefined;
      let progressFill: THREE.Mesh | undefined;
      if (photo.mediaType === 'video') {
        playBadge = new THREE.Mesh(playBadgeGeo, playBadgeMat);
        playBadge.position.set(0, 0, 0.016);
        group.add(playBadge);

        const track = new THREE.Mesh(sharedUnitPlane, progTrackMat);
        track.scale.set(w, 0.032, 1);
        track.position.set(0, -h * 0.5 + 0.018, 0.014);
        group.add(track);

        progressFill = new THREE.Mesh(sharedUnitPlane, progFillMat);
        progressFill.scale.set(0.001, 0.034, 1);
        progressFill.position.set(-w * 0.5, -h * 0.5 + 0.018, 0.016);
        progressFill.visible = false;
        group.add(progressFill);
      }

      scene.add(group);
      photoRecords.push({
        photoId: photo.id,
        placement,
        group,
        artMesh,
        artMat,
        frameMesh,
        frameMat,
        matMesh,
        favBadge,
        playBadge,
        progressFill,
        progressWidth: w,
        currentLod: 'none',
        liveActive: false,
        lastThumbKey: `${photo.thumb256Url || ''}|${photo.thumb1024Url || ''}`,
      });
    }

    // 7. Glowing Floor Breadcrumb Trail for the Labyrinth Maze
    const breadcrumbGroup = new THREE.Group();
    scene.add(breadcrumbGroup);
    const breadcrumbPositions: THREE.Vector3[] = [];
    const crumbGeo = new THREE.RingGeometry(0.14, 0.28, 20);
    const crumbMat = new THREE.MeshBasicMaterial({
      color: '#63a4ff',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.65,
    });
    disposableGeometries.push(crumbGeo);
    disposableMaterials.push(crumbMat);

    // 8. Live Media Manager (videos, animated GIFs/WebPs, and demo reels)
    const liveManager = new LiveMediaManager();
    const failedLiveIds = new Set<string>();
    let lastSpatialAudio = settingsRef.current.spatialAudio;
    let lastVolume = settingsRef.current.videoVolume;

    // 9. Input & Camera Controller
    const keysPressed = new Set<string>();
    let isDraggingLook = false;
    let dragDistance = 0;
    let pointerDownPos = { x: 0, y: 0 };
    const mouseNdc = new THREE.Vector2(0, 0);
    let isMouseInside = false;
    let hoveredRecord: PhotoMeshRecord | null = null;
    let doorwayCooldownUntil = performance.now() + 900;

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'VIDEO') return;

      const code = e.code;
      keysPressed.add(code);

      if (hoveredRecord) {
        const hoveredPhoto = photosByIdRef.current.get(hoveredRecord.photoId);
        if (hoveredPhoto) {
          if (code === 'KeyF') {
            e.preventDefault();
            callbacksRef.current.onQuickActionPhoto(hoveredPhoto, { type: 'favorite' });
          } else if (
            ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'].includes(code) &&
            e.shiftKey
          ) {
            e.preventDefault();
            const stars = parseInt(code.replace('Digit', ''), 10);
            callbacksRef.current.onQuickActionPhoto(hoveredPhoto, {
              type: 'rating',
              rating: stars,
            });
          }
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysPressed.delete(e.code);
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0 && e.button !== 2) return;
      isDraggingLook = true;
      dragDistance = 0;
      pointerDownPos = { x: e.clientX, y: e.clientY };
      if (audioListener.context.state === 'suspended') {
        audioListener.context.resume().catch(() => undefined);
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      mouseNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouseNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      isMouseInside = true;

      const sens = 0.0022 * (settingsRef.current.mouseSensitivity || 1);

      if (document.pointerLockElement === renderer.domElement) {
        pState.yaw -= e.movementX * sens;
        pState.pitch = Math.max(
          -1.35,
          Math.min(1.35, pState.pitch - e.movementY * sens)
        );
      } else if (isDraggingLook) {
        dragDistance += Math.abs(e.movementX) + Math.abs(e.movementY);
        pState.yaw -= e.movementX * sens * 1.15;
        pState.pitch = Math.max(
          -1.35,
          Math.min(1.35, pState.pitch - e.movementY * sens * 1.15)
        );
        pointerDownPos = { x: e.clientX, y: e.clientY };
      }
    };

    const raycaster = new THREE.Raycaster();

    const onMouseUp = (e: MouseEvent) => {
      if (!isDraggingLook) return;
      isDraggingLook = false;

      if (dragDistance < 7 && e.button === 0) {
        const rect = renderer.domElement.getBoundingClientRect();
        const clickNdc = new THREE.Vector2(
          document.pointerLockElement === renderer.domElement
            ? 0
            : ((e.clientX - rect.left) / rect.width) * 2 - 1,
          document.pointerLockElement === renderer.domElement
            ? 0
            : -((e.clientY - rect.top) / rect.height) * 2 + 1
        );
        raycaster.setFromCamera(clickNdc, camera);
        const hits = raycaster.intersectObjects(interactableMeshes, false);
        if (hits.length > 0 && hits[0].distance < 48) {
          const hitObj = hits[0].object;
          if (hitObj.userData?.isOnThisDayPortal) {
            callbacksRef.current.onOpenOnThisDayModal();
            return;
          }
          if (hitObj.userData?.doorwayTargetId) {
            callbacksRef.current.onEnterDoorway?.(
              hitObj.userData.doorwayTargetId,
              hitObj.userData.doorwayIsBack
            );
            return;
          }
          const photoId = hitObj.userData?.photoId;
          if (photoId) {
            const clickedPhoto = photosByIdRef.current.get(photoId);
            if (clickedPhoto) {
              callbacksRef.current.onSelectPhoto(clickedPhoto);
            }
          }
        }
      }
    };

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      composer.setSize(w, h);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    renderer.domElement.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('resize', onResize);

    // 10. Animation Loop
    let animId = 0;
    let lastTime = performance.now();
    let frameCounter = 0;
    let tourIndex = 0;
    let lastReportedTourIndex = -1;
    let tourTimer = 0;
    const tourLookTarget = new THREE.Vector3();
    const frustum = new THREE.Frustum();
    const projScreenMatrix = new THREE.Matrix4();

    const releaseRecordLive = (rec: PhotoMeshRecord) => {
      liveManager.release(rec.photoId);
      if (rec.liveActive) {
        rec.liveActive = false;
        const cached = sharedTextureStreamer.peek(rec.photoId);
        if (cached) {
          rec.artMat.map = cached;
          rec.artMat.needsUpdate = true;
        }
      }
    };

    const animate = (now: number) => {
      animId = requestAnimationFrame(animate);
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      frameCounter++;

      portalRing.rotation.z = now * 0.0006;
      portalDisc.scale.setScalar(1 + Math.sin(now * 0.0025) * 0.03);

      for (const dw of doorwayRecords) {
        dw.swirlMat.uniforms.uTime.value = now * 0.001;
      }

      if (Math.abs(camera.fov - settingsRef.current.fov) > 0.5) {
        camera.fov = settingsRef.current.fov;
        camera.updateProjectionMatrix();
      }

      // Smooth Fly-To Teleport Arc
      if (pState.flyFlight) {
        const fl = pState.flyFlight;
        fl.elapsed += dt;
        const rawT = Math.min(1, fl.elapsed / fl.duration);
        const ease = rawT < 0.5 ? 4 * rawT * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 3) / 2;
        pState.position.lerpVectors(fl.fromPos, fl.toPos, ease);
        pState.position.y += Math.sin(rawT * Math.PI) * fl.arcHeight;
        pState.yaw = fl.fromYaw + (fl.toYaw - fl.fromYaw) * ease;
        pState.pitch = fl.fromPitch + (fl.toPitch - fl.fromPitch) * ease;
        camera.position.copy(pState.position);
        const lookTarget = new THREE.Vector3(
          pState.position.x - Math.sin(pState.yaw) * Math.cos(pState.pitch),
          pState.position.y + Math.sin(pState.pitch),
          pState.position.z - Math.cos(pState.yaw) * Math.cos(pState.pitch)
        );
        camera.lookAt(lookTarget);
        if (rawT >= 1) {
          pState.flyFlight = null;
        }
      } else if (autoTourRef.current && photoRecords.length > 0) {
        // Guided Auto-Tour
        tourTimer += dt;
        const interval = Math.max(3, settingsRef.current.autoTourIntervalSec || 6);
        if (tourTimer >= interval) {
          tourTimer = 0;
          tourIndex = (tourIndex + 1) % photoRecords.length;
        }
        const targetRec = photoRecords[tourIndex % photoRecords.length];
        if (lastReportedTourIndex !== tourIndex) {
          lastReportedTourIndex = tourIndex;
          const targetPhoto = photosByIdRef.current.get(targetRec.photoId) || null;
          callbacksRef.current.onAutoTourPhotoChange(targetPhoto);
        }

        const artPos = targetRec.group.position;
        let vantage: THREE.Vector3;
        if (targetRec.placement.isBillboard) {
          const dirFromOrigin = artPos.clone().normalize();
          if (dirFromOrigin.lengthSq() < 0.01) dirFromOrigin.set(0, 0, 1);
          vantage = artPos.clone().addScaledVector(dirFromOrigin, 3.3);
        } else {
          const normal = new THREE.Vector3(0, 0, 1).applyEuler(targetRec.group.rotation);
          vantage = artPos.clone().addScaledVector(normal, 2.85);
          vantage.y = 1.75;
        }

        pState.position.lerp(vantage, Math.min(1, dt * 2.2));
        tourLookTarget.lerp(artPos, Math.min(1, dt * 3.4));
        camera.position.copy(pState.position);
        camera.lookAt(tourLookTarget);
        // Sync yaw/pitch so leaving Auto-Tour doesn't snap the camera
        const ldx = tourLookTarget.x - pState.position.x;
        const ldy = tourLookTarget.y - pState.position.y;
        const ldz = tourLookTarget.z - pState.position.z;
        pState.yaw = Math.atan2(-ldx, -ldz);
        pState.pitch = Math.atan2(ldy, Math.max(0.01, Math.hypot(ldx, ldz)));
      } else {
        if (lastReportedTourIndex !== -1) {
          lastReportedTourIndex = -1;
          callbacksRef.current.onAutoTourPhotoChange(null);
        }

        const baseSpeed = (settingsRef.current.moveSpeed || 7.5) * (isSpace ? 1.65 : 1);
        const sprintMult =
          keysPressed.has('ShiftLeft') || keysPressed.has('ShiftRight') ? 2.15 : 1;
        const moveStep = baseSpeed * sprintMult * dt;

        const forward = new THREE.Vector3(
          -Math.sin(pState.yaw),
          isSpace ? Math.sin(pState.pitch) : 0,
          -Math.cos(pState.yaw)
        ).normalize();
        const right = new THREE.Vector3(
          Math.cos(pState.yaw),
          0,
          -Math.sin(pState.yaw)
        ).normalize();

        let moved = false;
        if (keysPressed.has('KeyW') || keysPressed.has('ArrowUp')) {
          pState.position.addScaledVector(forward, moveStep);
          moved = true;
        }
        if (keysPressed.has('KeyS') || keysPressed.has('ArrowDown')) {
          pState.position.addScaledVector(forward, -moveStep);
          moved = true;
        }
        if (keysPressed.has('KeyD') || keysPressed.has('ArrowRight')) {
          pState.position.addScaledVector(right, moveStep);
          moved = true;
        }
        if (keysPressed.has('KeyA') || keysPressed.has('ArrowLeft')) {
          pState.position.addScaledVector(right, -moveStep);
          moved = true;
        }

        if (isSpace) {
          if (keysPressed.has('Space') || keysPressed.has('KeyE')) {
            pState.position.y += moveStep * 0.85;
          }
          if (
            keysPressed.has('ControlLeft') ||
            keysPressed.has('KeyC') ||
            keysPressed.has('KeyQ')
          ) {
            pState.position.y -= moveStep * 0.85;
          }
        } else {
          pState.position.y = 1.7;
          if (moved && settingsRef.current.collideWithWalls) {
            resolveWallCollisions(pState.position, layout.walls, 0.3);
          }
        }

        // Walk-through doorway trigger (check before wall push so threshold is reachable)
        if (isDoorways && doorwayRecords.length > 0 && now > doorwayCooldownUntil) {
          for (const dw of doorwayRecords) {
            const dPos = dw.descriptor.position;
            const dx = pState.position.x - dPos[0];
            const dz = pState.position.z - dPos[2];
            const nx = Math.sin(dw.descriptor.rotationY);
            const nz = Math.cos(dw.descriptor.rotationY);
            const normalDist = Math.abs(dx * nx + dz * nz);
            const lateralDist = Math.abs(dx * nz - dz * nx);
            if (normalDist < 0.88 && lateralDist < dw.descriptor.width * 0.44) {
              doorwayCooldownUntil = now + 2500;
              callbacksRef.current.onEnterDoorway?.(
                dw.descriptor.targetNodeId,
                dw.descriptor.isBack
              );
              break;
            }
          }
        }

        camera.position.copy(pState.position);
        const lookTarget = new THREE.Vector3(
          pState.position.x - Math.sin(pState.yaw) * Math.cos(pState.pitch),
          pState.position.y + Math.sin(pState.pitch),
          pState.position.z - Math.cos(pState.yaw) * Math.cos(pState.pitch)
        );
        camera.lookAt(lookTarget);
      }

      // Drop glowing floor breadcrumbs in Labyrinth Maze mode
      if (isMaze && mazeSubMode === 'labyrinth' && frameCounter % 18 === 0) {
        const flatPos = new THREE.Vector3(camera.position.x, 0.03, camera.position.z);
        const tooClose = breadcrumbPositions.some(
          (bp) => bp.distanceToSquared(flatPos) < 2.2
        );
        if (!tooClose) {
          breadcrumbPositions.push(flatPos);
          const crumb = new THREE.Mesh(crumbGeo, crumbMat);
          crumb.rotation.x = -Math.PI / 2;
          crumb.position.copy(flatPos);
          breadcrumbGroup.add(crumb);
        }
      }

      // Update Billboard orientations, Hover scale, and Progressive LOD Texture Streaming
      for (let i = 0; i < photoRecords.length; i++) {
        const rec = photoRecords[i];
        const photo = photosByIdRef.current.get(rec.photoId);
        if (!photo) continue;

        rec.favBadge.visible = Boolean(photo.favorite);

        // If a newly generated video/GIF poster arrived, reset LOD so the fresh poster streams in
        const thumbKey = `${photo.thumb256Url || ''}|${photo.thumb1024Url || ''}`;
        if (thumbKey !== rec.lastThumbKey) {
          rec.lastThumbKey = thumbKey;
          rec.currentLod = 'none';
          rec.artMat.color.set(photo.dominantHex || '#888888');
        }

        const shouldBillboard =
          settingsRef.current.billboardMode === 'always-billboard'
            ? true
            : settingsRef.current.billboardMode === 'always-flat'
            ? false
            : rec.placement.isBillboard;

        if (shouldBillboard) {
          rec.group.lookAt(camera.position);
        } else {
          rec.group.rotation.set(...rec.placement.rotation);
        }

        // Subtle hover scale lift
        const targetScale = hoveredRecord === rec ? 1.05 : 1.0;
        const curScale = rec.group.scale.x;
        if (Math.abs(curScale - targetScale) > 0.002) {
          const next = curScale + (targetScale - curScale) * Math.min(1, dt * 12);
          rec.group.scale.setScalar(next);
        }

        // Update live video progress bar & play badge visibility
        if (rec.playBadge) {
          rec.playBadge.visible = !rec.liveActive;
        }
        if (rec.progressFill) {
          const prog = rec.liveActive ? liveManager.progress(rec.photoId) : null;
          if (prog !== null && prog > 0) {
            rec.progressFill.visible = true;
            const fw = Math.max(0.01, rec.progressWidth * prog);
            rec.progressFill.scale.x = fw;
            rec.progressFill.position.x = -rec.progressWidth * 0.5 + fw * 0.5;
          } else {
            rec.progressFill.visible = false;
          }
        }

        // Stagger LOD distance checks across frames
        if (!rec.liveActive && (i + frameCounter) % 10 === 0) {
          const distSq = rec.group.position.distanceToSquared(camera.position);
          const desiredLod: 'high' | 'low' | 'none' =
            distSq < 260 ? 'high' : distSq < 4200 ? 'low' : 'none';

          if (desiredLod !== 'none' && rec.currentLod !== desiredLod) {
            const tex = sharedTextureStreamer.getOrLoadTexture(
              photo,
              desiredLod,
              (loadedTex) => {
                if (!rec.liveActive) {
                  rec.artMat.map = loadedTex;
                  rec.artMat.color.set('#ffffff');
                  rec.artMat.needsUpdate = true;
                }
                rec.currentLod = desiredLod;
              }
            );
            if (tex && rec.artMat.map !== tex) {
              rec.artMat.map = tex;
              rec.artMat.color.set('#ffffff');
              rec.artMat.needsUpdate = true;
              rec.currentLod = desiredLod;
            }
          }
        }
      }

      // Live Video & Animated GIF scheduling (every 12th frame)
      if (settingsRef.current.spatialAudio !== lastSpatialAudio) {
        lastSpatialAudio = settingsRef.current.spatialAudio;
        for (const rec of photoRecords) {
          if (rec.liveActive) releaseRecordLive(rec);
        }
      }
      if (Math.abs(settingsRef.current.videoVolume - lastVolume) > 0.01) {
        lastVolume = settingsRef.current.videoVolume;
        liveManager.setVolume(lastVolume);
      }

      if (frameCounter % 12 === 0) {
        camera.updateMatrixWorld();
        projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        frustum.setFromProjectionMatrix(projScreenMatrix);

        const videoCandidates: { rec: PhotoMeshRecord; photo: PhotoItem; distSq: number }[] = [];
        const gifCandidates: { rec: PhotoMeshRecord; photo: PhotoItem; distSq: number }[] = [];
        const focusId = autoTourRef.current
          ? photoRecords[tourIndex % Math.max(1, photoRecords.length)]?.photoId
          : hoveredRecord?.photoId;

        for (let i = 0; i < photoRecords.length; i++) {
          const rec = photoRecords[i];
          const photo = photosByIdRef.current.get(rec.photoId);
          if (!photo || failedLiveIds.has(photo.id)) continue;

          const isVideo = photo.mediaType === 'video' && !photo.unplayable;
          const isAnimGif = Boolean(photo.isAnimatedGif) && photo.mediaType === 'image';
          if (!isVideo && !isAnimGif) continue;

          const distSq = rec.group.position.distanceToSquared(camera.position);
          const maxDistSq = isVideo ? 28 * 28 : 32 * 32;
          if (distSq > maxDistSq) continue;
          if (!frustum.containsPoint(rec.group.position) && rec.photoId !== focusId) continue;

          if (isVideo) {
            if (settingsRef.current.autoplayVideos || rec.photoId === focusId) {
              videoCandidates.push({ rec, photo, distSq });
            }
          } else if (isAnimGif && settingsRef.current.animateGifs) {
            gifCandidates.push({ rec, photo, distSq });
          }
        }

        videoCandidates.sort((a, b) => a.distSq - b.distSq);
        gifCandidates.sort((a, b) => a.distSq - b.distSq);

        const maxVids = Math.max(1, settingsRef.current.maxLiveVideos || 6);
        const desiredIds = new Set<string>();
        for (const c of videoCandidates.slice(0, maxVids)) desiredIds.add(c.photo.id);
        for (const c of gifCandidates.slice(0, 10)) desiredIds.add(c.photo.id);

        // Release frames that left view or exceeded budget
        for (const rec of photoRecords) {
          if (liveManager.has(rec.photoId) && !desiredIds.has(rec.photoId)) {
            releaseRecordLive(rec);
          }
        }

        // Acquire and bind ready textures for active candidates
        for (const c of [...videoCandidates.slice(0, maxVids), ...gifCandidates.slice(0, 10)]) {
          const entry = liveManager.acquire(c.photo, {
            spatialAudio: settingsRef.current.spatialAudio,
            listener: audioListener,
            volume: settingsRef.current.videoVolume,
            parentObject: c.rec.group,
          });
          if (!entry) continue;
          if (entry.failed) {
            failedLiveIds.add(c.photo.id);
            releaseRecordLive(c.rec);
            continue;
          }
          if (entry.ready && entry.texture && c.rec.artMat.map !== entry.texture) {
            c.rec.artMat.map = entry.texture;
            c.rec.artMat.color.set('#ffffff');
            c.rec.artMat.needsUpdate = true;
            c.rec.liveActive = true;
          }
        }
      }

      liveManager.tick(now);

      // Space signs softly face player
      for (const sEntry of signMeshes) {
        if (sEntry.isSpaceSign) {
          sEntry.mesh.lookAt(camera.position);
        }
      }

      // Raycast Hover Detection (every 4th frame)
      if (
        frameCounter % 4 === 0 &&
        (isMouseInside || document.pointerLockElement === renderer.domElement)
      ) {
        const aimCoords =
          document.pointerLockElement === renderer.domElement
            ? new THREE.Vector2(0, 0)
            : mouseNdc;
        raycaster.setFromCamera(aimCoords, camera);
        const hits = raycaster.intersectObjects(interactableMeshes, false);

        let nextHovered: PhotoMeshRecord | null = null;
        if (hits.length > 0 && hits[0].distance < 38) {
          const hitPhotoId = hits[0].object.userData?.photoId;
          if (hitPhotoId) {
            nextHovered = photoRecords.find((r) => r.photoId === hitPhotoId) || null;
          }
        }

        if (hoveredRecord !== nextHovered) {
          if (hoveredRecord) {
            hoveredRecord.artMesh.position.z = 0.004;
          }
          hoveredRecord = nextHovered;
          if (hoveredRecord) {
            hoveredRecord.artMesh.position.z = 0.06;
            const p = photosByIdRef.current.get(hoveredRecord.photoId) || null;
            callbacksRef.current.onHoverPhoto(p, hoveredRecord.placement);
          } else {
            callbacksRef.current.onHoverPhoto(null, null);
          }
        }
      }

      // Report player position, yaw, and current room title to HUD & Minimap (every 6th frame)
      if (frameCounter % 6 === 0) {
        let activeRoomTitle =
          worldId === 'space'
            ? `Aether Expanse · ${spaceClusterMode.replace('-', ' ')}`
            : worldId === 'timeline'
            ? 'Timeline Town Promenade'
            : worldId === 'maze'
            ? mazeSubMode === 'hallway'
              ? 'Chronological Hallway'
              : 'The Memory Labyrinth'
            : worldId === 'doorways'
            ? layout.rooms[0]?.title || 'Doorway Halls'
            : 'Grand Sanctuary Promenade';

        for (const rm of layout.rooms) {
          if (
            camera.position.x >= rm.bounds.minX &&
            camera.position.x <= rm.bounds.maxX &&
            camera.position.z >= rm.bounds.minZ &&
            camera.position.z <= rm.bounds.maxZ
          ) {
            activeRoomTitle = rm.title;
            break;
          }
        }

        callbacksRef.current.onPlayerTransformChange(
          [camera.position.x, camera.position.y, camera.position.z],
          pState.yaw,
          activeRoomTitle
        );
      }

      if (settingsRef.current.cinematicBloom) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
    };

    animId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      renderer.domElement.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('resize', onResize);

      liveManager.releaseAll();
      composer.dispose();
      disposableGeometries.forEach((g) => g.dispose());
      disposableMaterials.forEach((m) => m.dispose());
      disposableTextures.forEach((t) => t.dispose());
      renderer.dispose();
      renderer.forceContextLoss();
    };
  }, [
    layout,
    worldId,
    spaceClusterMode,
    mazeSubMode,
    settings.frameStyle,
    settings.dynamicRoomLighting,
  ]);

  return (
    <div
      ref={containerRef}
      id="ritual-3d-viewport"
      className="ritual-viewport-canvas"
      title="Drag mouse to look around · WASD / Arrow Keys to move · Click any photograph, video or doorway to inspect or enter"
    />
  );
};
