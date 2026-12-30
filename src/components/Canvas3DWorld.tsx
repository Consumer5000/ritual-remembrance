import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  AppSettings,
  Block3D,
  BlockColorKind,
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
  isUiBlocked?: boolean;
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
  onPlayerTransformChange: (
    pos: [number, number, number],
    yaw: number,
    currentRoomTitle: string,
    compassHeading: string
  ) => void;
  onAutoTourPhotoChange: (photo: PhotoItem | null) => void;
  onEnterDoorway?: (targetNodeId: string, isBack?: boolean) => void;
}

interface PhotoMeshRecord {
  photoId: string;
  placement: WorldPlacement;
  basePosition: THREE.Vector3;
  normal: THREE.Vector3;
  group: THREE.Group;
  twinGroup?: THREE.Group;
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

const PALETTE_NATURAL = {
  bg: '#161410',
  wall: 0x383430,
  floor: 0x262320,
  ceiling: 0x3f3a35,
  path: 0xb7aa96,
  trim: 0xd7b56d,
};

const PALETTE_DREAM = {
  bg: '#0e0916',
  wall: 0x261e3d,
  floor: 0x130e21,
  ceiling: 0x1f1733,
  path: 0x5ee0d0,
  trim: 0x7ef0e2,
};

function compassHeadingOf(yaw: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const deg = (((-yaw * 180) / Math.PI) % 360 + 360) % 360;
  return dirs[Math.round(deg / 45) % 8]!;
}

function isWalkWorld(worldId: WorldId, spaceClusterMode: SpaceClusterMode): boolean {
  if (worldId === 'tunnel' || worldId === 'runway') return false;
  if (worldId === 'space') return spaceClusterMode === 'spiral';
  return true;
}

function orientObjectByNormal(obj: THREE.Object3D, normal: THREE.Vector3): void {
  const up = new THREE.Vector3(0, 1, 0);
  const basisZ = normal.clone().normalize();
  const basisX = new THREE.Vector3().crossVectors(up, basisZ);
  if (basisX.lengthSq() < 1e-6) basisX.set(1, 0, 0);
  basisX.normalize();
  const basisY = new THREE.Vector3().crossVectors(basisZ, basisX).normalize();
  const mat = new THREE.Matrix4().makeBasis(basisX, basisY, basisZ);
  obj.quaternion.setFromRotationMatrix(mat);
}

function createSignTexture(sign: SignLabel3D): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(18, 16, 14, 0.9)';
  ctx.beginPath();
  ctx.roundRect(12, 12, 1000, 232, 18);
  ctx.fill();

  ctx.strokeStyle = sign.accentHex || '#d7b56d';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = sign.accentHex || '#d7b56d';
  ctx.fillRect(42, 48, 8, 160);

  ctx.fillStyle = '#f4efe6';
  ctx.font = '600 54px "Fraunces", "Cormorant Garamond", Georgia, serif';
  ctx.fillText(sign.text.slice(0, 34), 74, 118);

  if (sign.subtext) {
    ctx.fillStyle = 'rgba(218, 210, 198, 0.78)';
    ctx.font = '500 25px "JetBrains Mono", monospace';
    ctx.fillText(sign.subtext.slice(0, 56), 74, 178);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Monarch / Drift Hall floating serif typography header (no heavy box). */
function createFloatingSerifTexture(text: string, subtext: string | undefined, isDream: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 220;
  const ctx = canvas.getContext('2d')!;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '600 76px "Fraunces", "Cormorant Garamond", Georgia, serif';
  ctx.fillStyle = isDream ? '#e7d4ff' : '#f4efe6';
  ctx.fillText(text.slice(0, 36), 512, subtext ? 88 : 110);
  if (subtext) {
    ctx.font = '500 26px "JetBrains Mono", monospace';
    ctx.fillStyle = isDream ? 'rgba(195, 235, 230, 0.78)' : 'rgba(215, 181, 109, 0.85)';
    ctx.fillText(subtext.slice(0, 56), 512, 158);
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
  ctx.fillStyle = 'rgba(14, 12, 10, 0.78)';
  ctx.beginPath();
  ctx.arc(64, 64, 54, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(215, 181, 109, 0.92)';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = '#f4efe6';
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

function resolveBlockCollisions(pos: THREE.Vector3, solidBlocks: Block3D[], radius = 0.32): void {
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < solidBlocks.length; i++) {
      const b = solidBlocks[i];
      const hx = b.size[0] * 0.5 + radius;
      const hz = b.size[2] * 0.5 + radius;
      const dx = pos.x - b.position[0];
      const dz = pos.z - b.position[2];
      if (Math.abs(dx) >= hx || Math.abs(dz) >= hz) continue;
      const pushX = hx - Math.abs(dx);
      const pushZ = hz - Math.abs(dz);
      if (pushX < pushZ) pos.x += Math.sign(dx || 1) * pushX;
      else pos.z += Math.sign(dz || 1) * pushZ;
    }
  }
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
  isUiBlocked = false,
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
  const uiBlockedRef = useRef(isUiBlocked);
  const clearKeysRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    uiBlockedRef.current = isUiBlocked;
    if (isUiBlocked) {
      clearKeysRef.current?.();
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    }
  }, [isUiBlocked]);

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
    velocity: new THREE.Vector3(),
    yaw: 0,
    pitch: 0,
    bobPhase: 0,
    bobAmp: 0,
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

  // Smooth fly-to arc when teleporting from Search / Filmstrip / Minimap / Room Jumper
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

    pState.velocity.set(0, 0, 0);
    if (dist < 1.0) {
      pState.position.copy(toPos);
      pState.yaw = toYaw;
      pState.pitch = toPitch;
      pState.flyFlight = null;
      return;
    }

    let yawDiff = ((toYaw - pState.yaw + Math.PI) % (Math.PI * 2)) - Math.PI;
    if (yawDiff < -Math.PI) yawDiff += Math.PI * 2;

    const walk = isWalkWorld(worldId, spaceClusterMode);
    pState.flyFlight = {
      fromPos: pState.position.clone(),
      toPos,
      fromYaw: pState.yaw,
      toYaw: pState.yaw + yawDiff,
      fromPitch: pState.pitch,
      toPitch,
      arcHeight: walk ? 0 : Math.min(12, dist * 0.14),
      elapsed: 0,
      duration: Math.max(0.45, Math.min(1.4, dist / 42)),
    };
  }, [teleportTarget, worldId, spaceClusterMode]);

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
    const isTunnel = worldId === 'tunnel';
    const isRunway = worldId === 'runway';
    const isDream = settingsRef.current.lookMode === 'dream';
    const palette = isDream ? PALETTE_DREAM : PALETTE_NATURAL;

    const bgColor = new THREE.Color(
      isSpace && !isDream ? '#07080d' : palette.bg
    );
    scene.background = bgColor;
    const fogMult =
      isMaze && mazeSubMode === 'labyrinth'
        ? 1.35
        : isSpace || isTunnel
        ? 0.65
        : 1.0;
    const fog = new THREE.FogExp2(bgColor, (settingsRef.current.fogDensity || 0.012) * fogMult);
    scene.fog = fog;

    const camera = new THREE.PerspectiveCamera(
      settingsRef.current.fov || 68,
      width / height,
      0.08,
      650
    );
    const audioListener = new THREE.AudioListener();
    camera.add(audioListener);
    scene.add(camera);
    cameraRef.current = camera;

    // Only reset player to spawn when switching worlds/modes/doorway halls
    const spawnKey = `${worldId}|${mazeSubMode}|${spaceClusterMode}|${layout.spawnKey || ''}`;
    const pState = playerStateRef.current;
    if (lastSpawnKeyRef.current !== spawnKey) {
      lastSpawnKeyRef.current = spawnKey;
      pState.position.set(...layout.spawnPosition);
      pState.velocity.set(0, 0, 0);
      if (typeof layout.spawnYaw === 'number') {
        pState.yaw = layout.spawnYaw;
      } else {
        const sdx = layout.spawnLookAt[0] - layout.spawnPosition[0];
        const sdz = layout.spawnLookAt[2] - layout.spawnPosition[2];
        pState.yaw = Math.atan2(-sdx, -sdz);
      }
      pState.pitch = 0;
      pState.flyFlight = null;
    }

    let disposed = false;
    const shadowsOn = layout.placements.length > 0 && layout.placements.length <= 160;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: false,
          powerPreference: 'default',
        });
      } catch (err: any) {
        container.innerHTML = '';
        const notice = document.createElement('div');
        notice.className = 'webgl-fallback-notice';
        const heading = document.createElement('h3');
        heading.textContent = 'WebGL 3D Renderer Unavailable';
        const body = document.createElement('p');
        body.textContent = `Could not initialize hardware or software WebGL rendering (${String(
          err?.message || err || 'unknown error'
        )}). Try updating graphics drivers or restarting the app.`;
        notice.append(heading, body);
        container.appendChild(notice);
        return;
      }
    }
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.75);
    renderer.setSize(width, height);
    renderer.setPixelRatio(pixelRatio);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = isDream ? 1.02 : 1.08;
    renderer.shadowMap.enabled = shadowsOn;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    sharedTextureStreamer.setMaxAnisotropy(renderer.capabilities.getMaxAnisotropy());

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Post-processing: Calibrated Bloom + Monarch's Dreamy Chromatic Vignette & Film Grain ShaderPass
    const composer = new EffectComposer(renderer);
    composer.setPixelRatio(pixelRatio);
    composer.addPass(new RenderPass(scene, camera));
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.round(width * 0.5), Math.round(height * 0.5)),
      isDream ? 0.28 : 0.16,
      0.55,
      0.91
    );
    composer.addPass(bloomPass);

    const gradePass = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        time: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float time;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv - 0.5;
          float edge = smoothstep(0.2, 0.9, length(p));
          float fringe = 0.00035 * edge;
          vec4 color;
          color.r = texture2D(tDiffuse, vUv + vec2(fringe, 0.0)).r;
          color.g = texture2D(tDiffuse, vUv).g;
          color.b = texture2D(tDiffuse, vUv - vec2(fringe, fringe * 0.4)).b;
          color.a = 1.0;
          float vignette = smoothstep(1.08, 0.42, length(p));
          color.rgb *= mix(0.84, 1.0, vignette);
          float grain = fract(sin(dot(vUv + fract(time * 0.013), vec2(12.9898, 78.233))) * 43758.5453);
          color.rgb += (grain - 0.5) * 0.009;
          gl_FragColor = color;
        }
      `,
    });
    gradePass.enabled = isDream;
    composer.addPass(gradePass);
    composer.addPass(new OutputPass());

    // Hemisphere + Shadow-casting Key Light + Camera-mounted Flashlight (for Carved Labyrinth)
    const isCarvedLabyrinth = isMaze && mazeSubMode === 'labyrinth';
    const hemiLight = new THREE.HemisphereLight(
      isDream ? '#cbb6ff' : '#fff6ea',
      isDream ? '#122c34' : '#4a4036',
      isCarvedLabyrinth ? 0.65 : 0.95
    );
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(
      isDream ? '#8ef0e4' : '#fff8f0',
      isCarvedLabyrinth ? 0.5 : 1.15
    );
    keyLight.position.set(7, 14, 5);
    keyLight.castShadow = shadowsOn;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 48;
    keyLight.shadow.camera.left = -16;
    keyLight.shadow.camera.right = 16;
    keyLight.shadow.camera.top = 16;
    keyLight.shadow.camera.bottom = -16;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.04;
    scene.add(keyLight);
    scene.add(keyLight.target);

    // Camera-mounted Flashlight + Volumetric Beam Cone (active in Carved Labyrinth Maze)
    const flashlight = new THREE.SpotLight(
      isDream ? '#d7c6ff' : '#fff4e5',
      isCarvedLabyrinth ? 6.5 : 0,
      22,
      0.48,
      0.58,
      1.1
    );
    flashlight.position.set(0, -0.05, 0.15);
    flashlight.target.position.set(0, -0.12, -1);
    camera.add(flashlight);
    camera.add(flashlight.target);

    const disposableGeometries: THREE.BufferGeometry[] = [];
    const disposableMaterials: THREE.Material[] = [];
    const disposableTextures: THREE.Texture[] = [];
    const disposableCleanup: Array<() => void> = [];

    const beamGeo = new THREE.CylinderGeometry(0.06, 1.35, 7.8, 18, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: isDream ? '#7ef0e2' : '#ffeacc',
      transparent: true,
      opacity: 0.032,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    disposableGeometries.push(beamGeo);
    disposableMaterials.push(beamMat);
    const beamMesh = new THREE.Mesh(beamGeo, beamMat);
    beamMesh.rotation.x = Math.PI / 2;
    beamMesh.position.z = -3.9;
    beamMesh.visible = isCarvedLabyrinth;
    beamMesh.raycast = () => undefined;
    camera.add(beamMesh);

    const playBadgeTex = createPlayBadgeTexture();
    const softGlowTex = createSoftGlowTexture();
    disposableTextures.push(playBadgeTex, softGlowTex);

    // Floating Atmospheric Dust Motes (Monarch-style particle field around the player)
    const dustCount = 340;
    const dustOrigin = new Float32Array(dustCount * 3);
    const dustColors = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustOrigin[i * 3] = (Math.random() - 0.5) * 24;
      dustOrigin[i * 3 + 1] = (Math.random() - 0.2) * 6.5;
      dustOrigin[i * 3 + 2] = (Math.random() - 0.5) * 24;
      const warm = i % 2 === 0;
      dustColors[i * 3] = isDream ? (warm ? 0.45 : 0.88) : 0.92;
      dustColors[i * 3 + 1] = isDream ? (warm ? 0.95 : 0.55) : 0.82;
      dustColors[i * 3 + 2] = isDream ? 0.95 : 0.65;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(dustCount * 3), 3));
    dustGeo.setAttribute('color', new THREE.Float32BufferAttribute(dustColors, 3));
    const dustMat = new THREE.PointsMaterial({
      size: 0.045,
      transparent: true,
      opacity: isDream ? 0.48 : 0.22,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexColors: true,
    });
    disposableGeometries.push(dustGeo);
    disposableMaterials.push(dustMat);
    const dustPoints = new THREE.Points(dustGeo, dustMat);
    dustPoints.frustumCulled = false;
    scene.add(dustPoints);

    // Orbiting Dream Rings for Flight Worlds (Tunnel, Space, Runway in Dream mode)
    const dreamAnchor = new THREE.Group();
    scene.add(dreamAnchor);
    const dreamPieces: { mesh: THREE.Mesh; spin: number }[] = [];
    const showDreamRings = isDream && (isSpace || isTunnel || isRunway);
    if (showDreamRings) {
      const specs = [
        { radius: 11, tube: 0.028, tilt: [0.9, 0.25, 0.4], spin: 0.16, color: '#5ee0d0' },
        { radius: 7.2, tube: 0.018, tilt: [0.25, 1.15, 0.55], spin: -0.24, color: '#c48eff' },
        { radius: 15.5, tube: 0.04, tilt: [1.35, 0.15, 0.7], spin: 0.07, color: '#6ea8ff' },
      ];
      for (const sp of specs) {
        const g = new THREE.TorusGeometry(sp.radius, sp.tube, 10, 72);
        const m = new THREE.MeshBasicMaterial({
          color: sp.color,
          transparent: true,
          opacity: 0.24,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
        });
        disposableGeometries.push(g);
        disposableMaterials.push(m);
        const mesh = new THREE.Mesh(g, m);
        mesh.rotation.set(sp.tilt[0], sp.tilt[1], sp.tilt[2]);
        mesh.raycast = () => undefined;
        dreamAnchor.add(mesh);
        dreamPieces.push({ mesh, spin: sp.spin });
      }
    }

    // 1. InstancedMesh Architectural Blocks (Enfilade Rooms, Ceilings, Door Lintels, Carved DFS Maze, Runway)
    const solidBlocks: Block3D[] = [];
    if (layout.blocks && layout.blocks.length > 0) {
      const blockGroups = new Map<string, Block3D[]>();
      for (const b of layout.blocks) {
        if (b.solid) solidBlocks.push(b);
        const key = `${b.size.map((n) => n.toFixed(3)).join('x')}|${b.color}`;
        const list = blockGroups.get(key) || [];
        list.push(b);
        blockGroups.set(key, list);
      }

      const makeBlockMaterial = (kind: BlockColorKind): THREE.Material => {
        if (kind === 'path') {
          return new THREE.MeshBasicMaterial({
            color: palette.path,
          });
        }
        if (kind === 'floor') {
          return new THREE.MeshStandardMaterial({
            color: palette.floor,
            roughness: 0.42,
            metalness: 0.14,
          });
        }
        if (kind === 'ceiling') {
          return new THREE.MeshStandardMaterial({
            color: palette.ceiling,
            roughness: 0.75,
            metalness: 0.05,
          });
        }
        return new THREE.MeshStandardMaterial({
          color: palette.wall,
          roughness: 0.68,
          metalness: 0.08,
        });
      };

      const dummy = new THREE.Object3D();
      for (const list of blockGroups.values()) {
        const sample = list[0];
        const geo = new THREE.BoxGeometry(sample.size[0], sample.size[1], sample.size[2]);
        const mat = makeBlockMaterial(sample.color);
        disposableGeometries.push(geo);
        disposableMaterials.push(mat);

        const inst = new THREE.InstancedMesh(geo, mat, list.length);
        inst.frustumCulled = false;
        inst.castShadow = shadowsOn && sample.color === 'wall';
        inst.receiveShadow = shadowsOn && sample.color !== 'path';
        list.forEach((b, idx) => {
          dummy.position.set(b.position[0], b.position[1], b.position[2]);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          inst.setMatrixAt(idx, dummy.matrix);
        });
        inst.instanceMatrix.needsUpdate = true;
        scene.add(inst);
        disposableCleanup.push(() => inst.dispose());
      }
    }

    // 1b. Timeline Town Outdoor Ground, Promenade & Lanterns (when worldId === 'timeline')
    if (isTown) {
      const floorGeo = new THREE.PlaneGeometry(420, 420);
      const floorMat = new THREE.MeshStandardMaterial({
        color: isDream ? '#110e1c' : '#181614',
        roughness: 0.82,
        metalness: 0.08,
      });
      disposableGeometries.push(floorGeo);
      disposableMaterials.push(floorMat);
      const floorMesh = new THREE.Mesh(floorGeo, floorMat);
      floorMesh.rotation.x = -Math.PI / 2;
      scene.add(floorMesh);

      const pathGeo = new THREE.PlaneGeometry(9.5, 320);
      const pathMat = new THREE.MeshStandardMaterial({
        color: isDream ? '#231c38' : '#2a2622',
        roughness: 0.45,
        metalness: 0.16,
      });
      disposableGeometries.push(pathGeo);
      disposableMaterials.push(pathMat);
      const pathMesh = new THREE.Mesh(pathGeo, pathMat);
      pathMesh.rotation.x = -Math.PI / 2;
      pathMesh.position.set(0, 0.02, -80);
      scene.add(pathMesh);

      const postGeo = new THREE.CylinderGeometry(0.06, 0.08, 2.7, 10);
      const orbGeo = new THREE.SphereGeometry(0.18, 12, 12);
      const postMat = new THREE.MeshStandardMaterial({ color: '#24201c', metalness: 0.5, roughness: 0.4 });
      const orbMat = new THREE.MeshBasicMaterial({ color: isDream ? '#7ef0e2' : '#ffcf86' });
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

      // Build Timeline Town house walls (which are non-instanced segments)
      for (const w of layout.walls) {
        const dx = w.end[0] - w.start[0];
        const dz = w.end[1] - w.start[1];
        const length = Math.sqrt(dx * dx + dz * dz);
        if (length < 0.05) continue;
        const cx = (w.start[0] + w.end[0]) * 0.5;
        const cz = (w.start[1] + w.end[1]) * 0.5;
        const angle = Math.atan2(dz, dx);

        const wallGeo = new THREE.BoxGeometry(length, w.height, w.thickness);
        const wallMat = new THREE.MeshStandardMaterial({
          color: palette.wall,
          roughness: 0.68,
          metalness: 0.1,
        });
        disposableGeometries.push(wallGeo);
        disposableMaterials.push(wallMat);

        const wallMesh = new THREE.Mesh(wallGeo, wallMat);
        wallMesh.position.set(cx, (w.baseY || 0) + w.height * 0.5, cz);
        wallMesh.rotation.y = -angle;
        scene.add(wallMesh);

        if (w.accentHex) {
          const trimGeo = new THREE.BoxGeometry(length, 0.06, w.thickness + 0.04);
          const trimMat = new THREE.MeshBasicMaterial({
            color: settingsRef.current.dynamicRoomLighting ? w.accentHex : '#d7b56d',
          });
          disposableGeometries.push(trimGeo);
          disposableMaterials.push(trimMat);
          const topTrim = new THREE.Mesh(trimGeo, trimMat);
          topTrim.position.set(cx, (w.baseY || 0) + w.height - 0.04, cz);
          topTrim.rotation.y = -angle;
          scene.add(topTrim);
        }
      }
    }

    // 1c. Vortex Tunnel Glowing Guide Rings & Helix Spiral Central Spine (Monarch dressing)
    const pulseMeshes: THREE.Mesh[] = [];
    if (isTunnel && layout.tunnelRingsZ && layout.tunnelRingsZ.length > 0) {
      const ringGeo = new THREE.TorusGeometry(5.15, 0.032, 10, 64);
      const ringMat = new THREE.MeshBasicMaterial({
        color: isDream ? '#7ef0e2' : '#c8bba8',
      });
      disposableGeometries.push(ringGeo);
      disposableMaterials.push(ringMat);
      const span = layout.loop?.span ?? 0;
      for (const z of layout.tunnelRingsZ) {
        for (const extra of span ? [0, -span] : [0]) {
          const ring = new THREE.Mesh(ringGeo, ringMat);
          ring.position.set(0, 0, z + extra);
          scene.add(ring);
        }
      }
    }

    if (layout.hasSpiralSpine && layout.placements.length > 0) {
      let minZ = 0;
      for (const pl of layout.placements) {
        minZ = Math.min(minZ, pl.position[2]);
      }
      const spineLen = Math.max(4, Math.abs(minZ) + 2);
      const spineGeo = new THREE.CylinderGeometry(0.035, 0.035, spineLen, 10);
      const spineMat = new THREE.MeshBasicMaterial({
        color: isDream ? '#b88cff' : '#c8bba8',
      });
      disposableGeometries.push(spineGeo);
      disposableMaterials.push(spineMat);
      const spine = new THREE.Mesh(spineGeo, spineMat);
      spine.rotation.x = Math.PI / 2;
      spine.position.set(0, 1.65, minZ / 2);
      scene.add(spine);
      pulseMeshes.push(spine);
    }

    // 1d. Starfield + Soft Nebula Clouds for Space, Tunnel, and Night Sky above Timeline Town
    if (isSpace || isTown || isTunnel || (isDream && isRunway)) {
      const starCount = isSpace || isTunnel ? 2200 : 1100;
      const starPositions = new Float32Array(starCount * 3);
      const starColors = new Float32Array(starCount * 3);
      const cTmp = new THREE.Color();

      for (let i = 0; i < starCount; i++) {
        const r = 65 + Math.random() * 150;
        const theta = Math.random() * Math.PI * 2;
        const phi = isTown
          ? Math.random() * (Math.PI * 0.46)
          : Math.acos(2 * Math.random() - 1);
        starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        starPositions[i * 3 + 1] = isTown
          ? Math.abs(r * Math.cos(phi)) + 14
          : r * Math.cos(phi);
        starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

        cTmp.setHSL((i * 0.13) % 1, isDream ? 0.55 : 0.25, 0.8 + Math.random() * 0.2);
        starColors[i * 3] = cTmp.r;
        starColors[i * 3 + 1] = cTmp.g;
        starColors[i * 3 + 2] = cTmp.b;
      }

      const starGeo = new THREE.BufferGeometry();
      starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
      starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
      disposableGeometries.push(starGeo);

      const starMat = new THREE.PointsMaterial({
        size: isSpace ? 0.52 : 0.42,
        vertexColors: true,
        transparent: true,
        opacity: 0.85,
        fog: false,
      });
      disposableMaterials.push(starMat);
      scene.add(new THREE.Points(starGeo, starMat));

      if (isSpace && layout.placements.length > 0) {
        const samplePlacements = layout.placements;
        const nebulaCount = Math.min(14, Math.max(5, samplePlacements.length));
        for (let n = 0; n < nebulaCount; n++) {
          const pl = samplePlacements[(n * 11) % samplePlacements.length];
          const hex = pl?.accentColor || '#d7b56d';
          const spMat = new THREE.SpriteMaterial({
            map: softGlowTex,
            color: hex,
            transparent: true,
            opacity: 0.13,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          });
          disposableMaterials.push(spMat);
          const sprite = new THREE.Sprite(spMat);
          sprite.position.set(
            pl.position[0] * 1.15,
            pl.position[1] + (n % 2 === 0 ? 4 : -4),
            pl.position[2] * 1.15
          );
          sprite.scale.setScalar(24 + (n % 5) * 6);
          scene.add(sprite);
        }
      }
    }

    // 2. Dynamic Room Accent Point Lights
    if (!isCarvedLabyrinth) {
      layout.rooms.slice(0, 16).forEach((room) => {
        const rx = (room.bounds.minX + room.bounds.maxX) * 0.5;
        const rz = (room.bounds.minZ + room.bounds.maxZ) * 0.5;
        const ry = (room.bounds.centerY || 0) + 3.6;
        const pLight = new THREE.PointLight(
          settingsRef.current.dynamicRoomLighting ? room.accentHex : '#fff2dc',
          isSpace ? 1.5 : 1.1,
          22,
          1.4
        );
        pLight.position.set(rx, ry, rz);
        scene.add(pLight);
      });
    }

    // 3. 3D Signs & Floating Fraunces Serif Headers
    const signMeshes: { obj: THREE.Object3D; isSpaceSign: boolean }[] = [];
    for (const sign of layout.signs) {
      if (sign.isFloatingSerif) {
        const tex = createFloatingSerifTexture(sign.text, sign.subtext, isDream);
        disposableTextures.push(tex);
        const sMat = new THREE.SpriteMaterial({
          map: tex,
          transparent: true,
          depthWrite: false,
        });
        disposableMaterials.push(sMat);
        const sprite = new THREE.Sprite(sMat);
        sprite.position.set(...sign.position);
        const w = Math.max(2.6, Math.min(7.2, 1.8 + sign.text.length * 0.21)) * sign.scale;
        sprite.scale.set(w, 1.05 * sign.scale, 1);
        scene.add(sprite);
        signMeshes.push({ obj: sprite, isSpaceSign: false });
      } else {
        const tex = createSignTexture(sign);
        disposableTextures.push(tex);
        const sGeo = new THREE.PlaneGeometry(4.2 * sign.scale, 1.05 * sign.scale);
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
        signMeshes.push({ obj: sMesh, isSpaceSign: isSpace });
      }
    }

    const interactableMeshes: THREE.Object3D[] = [];

    // 4. Optional "On This Day" Portal (Timeline Town Square)
    let portalRing: THREE.Mesh | null = null;
    let portalDisc: THREE.Mesh | null = null;
    if (layout.onThisDayPortal) {
      const portalGroup = new THREE.Group();
      portalGroup.position.set(...layout.onThisDayPortal.position);
      const torusGeo = new THREE.TorusGeometry(2.0, 0.06, 20, 72);
      const torusMat = new THREE.MeshBasicMaterial({ color: '#d7b56d' });
      const innerDiscGeo = new THREE.CircleGeometry(1.92, 48);
      const innerDiscMat = new THREE.MeshBasicMaterial({
        color: '#d7b56d',
        transparent: true,
        opacity: 0.12,
        side: THREE.DoubleSide,
      });
      disposableGeometries.push(torusGeo, innerDiscGeo);
      disposableMaterials.push(torusMat, innerDiscMat);

      portalRing = new THREE.Mesh(torusGeo, torusMat);
      portalRing.position.y = 2.15;
      portalGroup.add(portalRing);

      portalDisc = new THREE.Mesh(innerDiscGeo, innerDiscMat);
      portalDisc.position.y = 2.15;
      portalDisc.userData = { isOnThisDayPortal: true };
      portalGroup.add(portalDisc);
      scene.add(portalGroup);
      interactableMeshes.push(portalDisc);
    }

    // 5. Doorway Portals (World 2: Doorway Halls)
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
          emissive: new THREE.Color(dw.accentHex || '#d7b56d'),
          emissiveIntensity: 0.38,
        });
        disposableMaterials.push(trimMat);

        const leftPillar = new THREE.Mesh(pillarGeo, trimMat);
        leftPillar.position.set(-r, straightH * 0.5, 0);
        const rightPillar = new THREE.Mesh(pillarGeo, trimMat);
        rightPillar.position.set(r, straightH * 0.5, 0);
        const archRing = new THREE.Mesh(archTorusGeo, trimMat);
        archRing.position.set(0, straightH, 0);
        group.add(leftPillar, rightPillar, archRing);

        const portalMat = new THREE.MeshBasicMaterial({
          color: dw.accentHex || '#3a342c',
          side: THREE.DoubleSide,
        });
        disposableMaterials.push(portalMat);
        const coverId = dw.previewPhotoIds[0];
        if (coverId) {
          const coverPhoto = photosByIdRef.current.get(coverId);
          if (coverPhoto) {
            const tex = sharedTextureStreamer.getOrLoadTexture(coverPhoto, 'low', (loaded) => {
              if (disposed) return;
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

        const swirlMat = new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          uniforms: {
            uTime: { value: 0 },
            uColor: { value: new THREE.Color(dw.accentHex || '#d7b56d') },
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
              float alpha = (rim * 0.36 + ripple * 0.12);
              gl_FragColor = vec4(uColor, alpha);
            }
          `,
        });
        disposableMaterials.push(swirlMat);
        const swirlMesh = new THREE.Mesh(archPortalGeo, swirlMat);
        swirlMesh.position.z = 0.03;
        group.add(swirlMesh);

        const threshMat = new THREE.MeshBasicMaterial({
          color: dw.accentHex || '#d7b56d',
          transparent: true,
          opacity: 0.2,
          side: THREE.DoubleSide,
        });
        disposableMaterials.push(threshMat);
        const thresh = new THREE.Mesh(thresholdGeo, threshMat);
        thresh.rotation.x = -Math.PI / 2;
        thresh.position.set(0, 0.025, 0.45);
        group.add(thresh);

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

    // 6. Build Photo & Video Frame Meshes (with Twin Loop Clones for Infinite Vortex Tunnel)
    const photoRecords: PhotoMeshRecord[] = [];
    const sharedUnitPlane = new THREE.PlaneGeometry(1, 1);
    const sharedUnitBox = new THREE.BoxGeometry(1, 1, 1);
    const favBadgeGeo = new THREE.CircleGeometry(0.085, 16);
    const playBadgeGeo = new THREE.PlaneGeometry(0.42, 0.42);
    disposableGeometries.push(sharedUnitPlane, sharedUnitBox, favBadgeGeo, playBadgeGeo);

    const favBadgeMat = new THREE.MeshBasicMaterial({ color: '#d7b56d' });
    const playBadgeMat = new THREE.MeshBasicMaterial({
      map: playBadgeTex,
      transparent: true,
      depthWrite: false,
    });
    const progTrackMat = new THREE.MeshBasicMaterial({
      color: '#0e0c0a',
      transparent: true,
      opacity: 0.72,
    });
    const progFillMat = new THREE.MeshBasicMaterial({ color: '#d7b56d' });
    disposableMaterials.push(favBadgeMat, playBadgeMat, progTrackMat, progFillMat);

    const loopSpan = layout.loop?.span ?? null;

    for (const placement of layout.placements) {
      const photo = photosByIdRef.current.get(placement.photoId);
      if (!photo) continue;

      const group = new THREE.Group();
      group.position.set(...placement.position);
      const normalVec = placement.normal
        ? new THREE.Vector3(...placement.normal)
        : new THREE.Vector3(0, 0, 1).applyEuler(new THREE.Euler(...placement.rotation));

      if (!placement.isBillboard && (isTunnel || (isSpace && spaceClusterMode === 'spiral'))) {
        orientObjectByNormal(group, normalVec);
      } else {
        group.rotation.set(...placement.rotation);
      }

      const [w, h] = placement.scale;
      const fStyle = settingsRef.current.frameStyle;

      const framePad = fStyle === 'frameless' ? 0.02 : fStyle === 'classic-mat' ? 0.22 : 0.12;
      const frameColor =
        fStyle === 'halo'
          ? placement.accentColor || photo.dominantHex
          : fStyle === 'classic-mat'
          ? isDream
            ? '#382e4c'
            : '#c6baa8'
          : '#1c1a17';

      const frameMat = new THREE.MeshStandardMaterial({
        color: frameColor,
        roughness: fStyle === 'halo' ? 0.25 : 0.5,
        metalness: fStyle === 'obsidian' ? 0.5 : 0.15,
        emissive:
          fStyle === 'halo'
            ? new THREE.Color(placement.accentColor || photo.dominantHex)
            : new THREE.Color('#000000'),
        emissiveIntensity: fStyle === 'halo' ? 0.35 : 0,
      });
      disposableMaterials.push(frameMat);

      const frameMesh = new THREE.Mesh(sharedUnitBox, frameMat);
      frameMesh.scale.set(w + framePad, h + framePad, 0.04);
      frameMesh.position.z = -0.024;
      frameMesh.castShadow = shadowsOn;
      group.add(frameMesh);

      const matMat = new THREE.MeshBasicMaterial({ color: '#f4efe6' });
      disposableMaterials.push(matMat);
      const matMesh = new THREE.Mesh(sharedUnitPlane, matMat);
      matMesh.scale.set(w + 0.14, h + 0.14, 1);
      matMesh.position.z = -0.002;
      matMesh.visible = fStyle === 'classic-mat';
      group.add(matMesh);

      const artMat = new THREE.MeshBasicMaterial({
        color: photo.dominantHex || '#3a342c',
        side: THREE.DoubleSide,
      });
      disposableMaterials.push(artMat);

      const artMesh = new THREE.Mesh(sharedUnitPlane, artMat);
      artMesh.scale.set(w, h, 1);
      artMesh.position.z = 0.004;
      artMesh.castShadow = shadowsOn;
      artMesh.userData = { photoId: photo.id, placement };
      group.add(artMesh);
      interactableMeshes.push(artMesh);

      const favBadge = new THREE.Mesh(favBadgeGeo, favBadgeMat);
      favBadge.position.set(w * 0.5 - 0.11, h * 0.5 - 0.11, 0.012);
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

      // Twin loop clone for seamless Infinite Vortex Tunnel wraparound
      let twinGroup: THREE.Group | undefined;
      if (loopSpan) {
        twinGroup = new THREE.Group();
        twinGroup.position.copy(group.position);
        twinGroup.position.z -= loopSpan;
        twinGroup.quaternion.copy(group.quaternion);

        const twinFrame = new THREE.Mesh(sharedUnitBox, frameMat);
        twinFrame.scale.copy(frameMesh.scale);
        twinFrame.position.copy(frameMesh.position);
        twinGroup.add(twinFrame);

        const twinArt = new THREE.Mesh(sharedUnitPlane, artMat);
        twinArt.scale.copy(artMesh.scale);
        twinArt.position.copy(artMesh.position);
        twinArt.userData = { photoId: photo.id, placement };
        twinGroup.add(twinArt);
        interactableMeshes.push(twinArt);

        scene.add(twinGroup);
      }

      photoRecords.push({
        photoId: photo.id,
        placement,
        basePosition: group.position.clone(),
        normal: normalVec,
        group,
        twinGroup,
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

    // 7. Glowing Floor Breadcrumb Trail for the Carved Labyrinth Maze
    const breadcrumbGroup = new THREE.Group();
    scene.add(breadcrumbGroup);
    const breadcrumbPositions: THREE.Vector3[] = [];
    const crumbGeo = new THREE.RingGeometry(0.12, 0.24, 20);
    const crumbMat = new THREE.MeshBasicMaterial({
      color: isDream ? '#5ee0d0' : '#d7b56d',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.6,
    });
    disposableGeometries.push(crumbGeo);
    disposableMaterials.push(crumbMat);

    // 8. Live Media Manager (videos & animated GIFs/WebPs)
    const liveManager = new LiveMediaManager();
    const failedLiveIds = new Set<string>();
    let lastSpatialAudio = settingsRef.current.spatialAudio;
    let lastVolume = settingsRef.current.videoVolume;

    // 9. Input & Camera Controller (WASD + Q/R turn + Double-Click PointerLock + Drag-Look)
    const keysPressed = new Set<string>();
    let isDraggingLook = false;
    let dragDistance = 0;
    let pointerDownPos = { x: 0, y: 0 };
    const mouseNdc = new THREE.Vector2(0, 0);
    let isMouseInside = false;
    let hoveredRecord: PhotoMeshRecord | null = null;
    let doorwayCooldownUntil = performance.now() + 900;

    clearKeysRef.current = () => {
      keysPressed.clear();
      isDraggingLook = false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (uiBlockedRef.current) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'VIDEO') return;

      const code = e.code;
      keysPressed.add(code);

      if (
        [
          'KeyW',
          'KeyA',
          'KeyS',
          'KeyD',
          'ArrowUp',
          'ArrowDown',
          'ArrowLeft',
          'ArrowRight',
          'Space',
          'KeyC',
          'KeyQ',
          'KeyR',
        ].includes(code)
      ) {
        pState.flyFlight = null;
      }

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

    const onBlur = () => {
      keysPressed.clear();
      isDraggingLook = false;
    };

    const onMouseDown = (e: MouseEvent) => {
      if (uiBlockedRef.current) return;
      if (e.button !== 0 && e.button !== 2) return;
      isDraggingLook = true;
      dragDistance = 0;
      pointerDownPos = { x: e.clientX, y: e.clientY };
      if (audioListener.context.state === 'suspended') {
        audioListener.context.resume().catch(() => undefined);
      }
    };

    const onDoubleClick = () => {
      if (uiBlockedRef.current) return;
      renderer.domElement.requestPointerLock?.();
    };

    const onMouseMove = (e: MouseEvent) => {
      if (uiBlockedRef.current) return;
      const rect = renderer.domElement.getBoundingClientRect();
      mouseNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouseNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      isMouseInside = true;

      const sens = 0.0022 * (settingsRef.current.mouseSensitivity || 1);

      if (document.pointerLockElement === renderer.domElement) {
        pState.yaw -= e.movementX * sens;
        pState.pitch = Math.max(-1.25, Math.min(1.25, pState.pitch - e.movementY * sens));
        pState.flyFlight = null;
      } else if (isDraggingLook) {
        dragDistance += Math.abs(e.movementX) + Math.abs(e.movementY);
        pState.yaw -= e.movementX * sens * 1.35;
        pState.pitch = Math.max(-1.25, Math.min(1.25, pState.pitch - e.movementY * sens * 1.35));
        pointerDownPos = { x: e.clientX, y: e.clientY };
        pState.flyFlight = null;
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
        if (hits.length > 0 && hits[0].distance < 52) {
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
      if (w < 2 || h < 2) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      composer.setSize(w, h);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    renderer.domElement.addEventListener('mousedown', onMouseDown);
    renderer.domElement.addEventListener('dblclick', onDoubleClick);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('resize', onResize);

    // 10. Animation Loop
    let animId = 0;
    let lastTime = performance.now();
    let startTime = lastTime;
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
      const dt = Math.min(0.06, (now - lastTime) / 1000);
      const elapsed = (now - startTime) / 1000;
      lastTime = now;
      frameCounter++;

      if (portalRing && portalDisc) {
        portalRing.rotation.z = now * 0.0006;
        portalDisc.scale.setScalar(1 + Math.sin(now * 0.0025) * 0.03);
      }

      for (const dw of doorwayRecords) {
        dw.swirlMat.uniforms.uTime.value = elapsed;
      }

      // Dynamic fog density update
      fog.density = (settingsRef.current.fogDensity || 0.012) * fogMult;
      gradePass.uniforms.time.value = elapsed;
      bloomPass.enabled = settingsRef.current.cinematicBloom;

      const walking = isWalkWorld(worldId, spaceClusterMode);
      const sprinting = keysPressed.has('ShiftLeft') || keysPressed.has('ShiftRight');

      // Smooth Fly-To Teleport Arc
      if (pState.flyFlight) {
        const fl = pState.flyFlight;
        fl.elapsed += dt;
        const rawT = Math.min(1, fl.elapsed / fl.duration);
        const ease = rawT * rawT * (3 - 2 * rawT);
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

        const artPos = targetRec.basePosition;
        const dist = Math.max(2.3, targetRec.placement.scale[1] * 1.45);
        const vantage = targetRec.placement.isBillboard
          ? new THREE.Vector3(artPos.x, artPos.y, artPos.z + dist)
          : artPos.clone().addScaledVector(targetRec.normal, dist);

        pState.position.lerp(vantage, Math.min(1, dt * 2.2));
        tourLookTarget.lerp(artPos, Math.min(1, dt * 3.4));
        camera.position.copy(pState.position);
        camera.lookAt(tourLookTarget);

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

        // Q / R yaw turn keys (from Monarch)
        if (keysPressed.has('KeyQ')) pState.yaw += 1.25 * dt;
        if (keysPressed.has('KeyR')) pState.yaw -= 1.25 * dt;

        const baseSpeed = (settingsRef.current.moveSpeed || 7.5) * (walking ? 0.52 : 0.85);
        const sprintMult = sprinting ? 1.9 : 1;
        const mag = baseSpeed * sprintMult;

        let forwardInput =
          (keysPressed.has('KeyW') || keysPressed.has('ArrowUp') ? 1 : 0) -
          (keysPressed.has('KeyS') || keysPressed.has('ArrowDown') ? 1 : 0);
        if (!walking && settingsRef.current.autoGlide) {
          forwardInput += 1;
        }
        const strafeInput =
          (keysPressed.has('KeyD') || keysPressed.has('ArrowRight') ? 1 : 0) -
          (keysPressed.has('KeyA') || keysPressed.has('ArrowLeft') ? 1 : 0);

        const cp = Math.cos(pState.pitch);
        const fx = -Math.sin(pState.yaw);
        const fz = -Math.cos(pState.yaw);
        const rx = Math.cos(pState.yaw);
        const rz = -Math.sin(pState.yaw);

        let targetVx = 0;
        let targetVy = 0;
        let targetVz = 0;

        if (!walking) {
          const rise =
            (keysPressed.has('Space') ? 1 : 0) -
            (keysPressed.has('KeyC') || keysPressed.has('ControlLeft') || keysPressed.has('ControlRight')
              ? 1
              : 0);
          targetVx = (fx * cp * forwardInput + rx * strafeInput) * mag;
          targetVy = (Math.sin(pState.pitch) * forwardInput + rise) * mag;
          targetVz = (fz * cp * forwardInput + rz * strafeInput) * mag;
        } else {
          targetVx = (fx * forwardInput + rx * strafeInput) * mag;
          targetVz = (fz * forwardInput + rz * strafeInput) * mag;
        }

        // Smooth velocity inertia & damping (Monarch feel)
        const blend = 1 - Math.exp(-dt * 8.0);
        pState.velocity.x += (targetVx - pState.velocity.x) * blend;
        pState.velocity.y += (targetVy - pState.velocity.y) * blend;
        pState.velocity.z += (targetVz - pState.velocity.z) * blend;

        pState.position.x += pState.velocity.x * dt;
        pState.position.y += pState.velocity.y * dt;
        pState.position.z += pState.velocity.z * dt;

        const speedLen = pState.velocity.length();

        // Doorway threshold check before wall collision pushes the player back
        if (isDoorways && doorwayRecords.length > 0 && now > doorwayCooldownUntil) {
          for (const dw of doorwayRecords) {
            const dPos = dw.descriptor.position;
            const dx = pState.position.x - dPos[0];
            const dz = pState.position.z - dPos[2];
            const nx = Math.sin(dw.descriptor.rotationY);
            const nz = Math.cos(dw.descriptor.rotationY);
            const normalDist = Math.abs(dx * nx + dz * nz);
            const lateralDist = Math.abs(dx * nz - dz * nx);
            if (normalDist < 0.92 && lateralDist < dw.descriptor.width * 0.44) {
              doorwayCooldownUntil = now + 2500;
              callbacksRef.current.onEnterDoorway?.(
                dw.descriptor.targetNodeId,
                dw.descriptor.isBack
              );
              break;
            }
          }
        }

        if (walking) {
          if (settingsRef.current.collideWithWalls) {
            if (solidBlocks.length > 0) {
              resolveBlockCollisions(pState.position, solidBlocks, 0.32);
            }
            if (isTown && layout.walls.length > 0) {
              resolveWallCollisions(pState.position, layout.walls, 0.3);
            }
          }
          pState.position.y += (1.65 - pState.position.y) * Math.min(1, dt * 8);
        } else if (layout.loop) {
          // Seamless Infinite Vortex Tunnel Z-wraparound
          while (pState.position.z <= layout.loop.minZ) {
            pState.position.z += layout.loop.span;
          }
          while (pState.position.z > layout.loop.minZ + layout.loop.span) {
            pState.position.z -= layout.loop.span;
          }
        }

        // Subtle head-bob & dynamic sprint FOV kick (Monarch feel)
        const moving = speedLen > 0.45;
        if (moving) {
          pState.bobPhase += dt * (sprinting ? 8.2 : walking ? 6.2 : 1.6);
        }
        pState.bobAmp += ((moving ? 1 : 0) - pState.bobAmp) * Math.min(1, dt * 4);
        const bobV = Math.sin(pState.bobPhase) * (walking ? 0.018 : 0.01) * pState.bobAmp;
        const bobL = Math.cos(pState.bobPhase * 0.5) * (walking ? 0.011 : 0.005) * pState.bobAmp;

        camera.position.set(
          pState.position.x + rx * bobL,
          pState.position.y + bobV,
          pState.position.z + rz * bobL
        );
        const lookTarget = new THREE.Vector3(
          camera.position.x - Math.sin(pState.yaw) * cp,
          camera.position.y + Math.sin(pState.pitch),
          camera.position.z - Math.cos(pState.yaw) * cp
        );
        camera.lookAt(lookTarget);

        const baseFov = settingsRef.current.fov || 68;
        const targetFov = sprinting && speedLen > 1.2 ? baseFov + 4 : baseFov;
        if (Math.abs(camera.fov - targetFov) > 0.05) {
          camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 4.5);
          camera.updateProjectionMatrix();
        }
      }

      // Move keyLight shadow frustum & dust motes + dream rings with the player
      keyLight.position.set(pState.position.x + 6, pState.position.y + 12, pState.position.z + 5);
      keyLight.target.position.set(pState.position.x, 0.2, pState.position.z - 2);

      const dustAttr = dustGeo.getAttribute('position');
      const dustArr = dustAttr.array as Float32Array;
      for (let i = 0; i < dustCount; i++) {
        const ox = dustOrigin[i * 3];
        const oy = dustOrigin[i * 3 + 1];
        const oz = dustOrigin[i * 3 + 2];
        dustArr[i * 3] = pState.position.x + ox + Math.sin(elapsed * 0.08 + i) * 0.12;
        dustArr[i * 3 + 1] = pState.position.y + oy + Math.sin(elapsed * 0.12 + ox) * 0.06;
        dustArr[i * 3 + 2] = pState.position.z + oz + Math.cos(elapsed * 0.07 + i) * 0.12;
      }
      dustAttr.needsUpdate = true;

      if (showDreamRings) {
        const follow = Math.min(1, dt * 0.25);
        dreamAnchor.position.x += (pState.position.x - dreamAnchor.position.x) * follow;
        dreamAnchor.position.z += (pState.position.z - dreamAnchor.position.z) * follow;
        dreamAnchor.position.y = 1.4 + Math.sin(elapsed * 0.12) * 0.06;
        for (const piece of dreamPieces) {
          piece.mesh.rotation.y += dt * piece.spin * 0.28;
          piece.mesh.rotation.x += dt * piece.spin * 0.08;
        }
      }

      for (const pm of pulseMeshes) {
        const mat = pm.material as THREE.MeshBasicMaterial;
        const pulse = 0.85 + Math.sin(elapsed * 0.8) * 0.15;
        mat.opacity = pulse;
      }

      // Drop glowing floor breadcrumbs in Carved Labyrinth mode
      if (isCarvedLabyrinth && frameCounter % 18 === 0) {
        const flatPos = new THREE.Vector3(camera.position.x, 0.045, camera.position.z);
        const tooClose = breadcrumbPositions.some((bp) => bp.distanceToSquared(flatPos) < 2.2);
        if (!tooClose) {
          breadcrumbPositions.push(flatPos);
          const crumb = new THREE.Mesh(crumbGeo, crumbMat);
          crumb.rotation.x = -Math.PI / 2;
          crumb.position.copy(flatPos);
          breadcrumbGroup.add(crumb);
        }
      }

      // Update Billboard orientations, Floating bob, Hover scale, and Progressive LOD Texture Streaming
      for (let i = 0; i < photoRecords.length; i++) {
        const rec = photoRecords[i];
        const photo = photosByIdRef.current.get(rec.photoId);
        if (!photo) continue;

        rec.favBadge.visible = Boolean(photo.favorite);

        const thumbKey = `${photo.thumb256Url || ''}|${photo.thumb1024Url || ''}`;
        if (
          thumbKey !== rec.lastThumbKey ||
          (!rec.liveActive && sharedTextureStreamer.isEvicted(rec.artMat.map))
        ) {
          rec.lastThumbKey = thumbKey;
          rec.currentLod = 'none';
          if (!rec.liveActive) {
            rec.artMat.map = null;
            rec.artMat.needsUpdate = true;
          }
          rec.artMat.color.set(photo.dominantHex || '#3a342c');
        }

        const shouldBillboard =
          settingsRef.current.billboardMode === 'always-billboard'
            ? true
            : settingsRef.current.billboardMode === 'always-flat'
            ? false
            : rec.placement.isBillboard;

        if (shouldBillboard) {
          rec.group.quaternion.copy(camera.quaternion);
          rec.group.position.copy(rec.basePosition);
          rec.group.position.y +=
            Math.sin(elapsed * 0.45 + (rec.placement.phase || 0)) * 0.035;
        }

        const targetScale = hoveredRecord === rec ? 1.05 : 1.0;
        const curScale = rec.group.scale.x;
        if (Math.abs(curScale - targetScale) > 0.002) {
          const next = curScale + (targetScale - curScale) * Math.min(1, dt * 12);
          rec.group.scale.setScalar(next);
        }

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

        if (!rec.liveActive && (i + frameCounter) % 8 === 0) {
          let distSq = rec.group.position.distanceToSquared(camera.position);
          if (rec.twinGroup) {
            distSq = Math.min(distSq, rec.twinGroup.position.distanceToSquared(camera.position));
          }
          const desiredLod: 'high' | 'low' | 'none' =
            distSq < 320 ? 'high' : distSq < 5200 ? 'low' : 'none';

          if (desiredLod !== 'none' && rec.currentLod !== desiredLod) {
            const tex = sharedTextureStreamer.getOrLoadTexture(
              photo,
              desiredLod,
              (loadedTex) => {
                if (disposed || sharedTextureStreamer.isEvicted(loadedTex)) return;
                if (!rec.liveActive) {
                  rec.artMat.map = loadedTex;
                  rec.artMat.color.set('#ffffff');
                  rec.artMat.needsUpdate = true;
                }
                rec.currentLod = desiredLod;
              }
            );
            if (tex && !sharedTextureStreamer.isEvicted(tex) && rec.artMat.map !== tex) {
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

        for (const rec of photoRecords) {
          if (liveManager.has(rec.photoId) && !desiredIds.has(rec.photoId)) {
            releaseRecordLive(rec);
          }
        }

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

      for (const sEntry of signMeshes) {
        if (sEntry.isSpaceSign) {
          sEntry.obj.lookAt(camera.position);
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
        if (hits.length > 0 && hits[0].distance < 42) {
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
            hoveredRecord.artMesh.position.z = 0.055;
            const p = photosByIdRef.current.get(hoveredRecord.photoId) || null;
            callbacksRef.current.onHoverPhoto(p, hoveredRecord.placement);
          } else {
            callbacksRef.current.onHoverPhoto(null, null);
          }
        }
      }

      // Report player position, yaw, compass heading, and current room title (every 6th frame)
      if (frameCounter % 6 === 0) {
        let activeRoomTitle =
          worldId === 'tunnel'
            ? 'Infinite Vortex Tunnel'
            : worldId === 'runway'
            ? 'Chronological Date Runway'
            : worldId === 'space'
            ? spaceClusterMode === 'float'
              ? 'Aether Drift Cloud'
              : spaceClusterMode === 'spiral'
              ? 'Helix Ribbon Spiral'
              : spaceClusterMode === 'color-vibe'
              ? '3D Color / Vibe Spectrum'
              : 'Folder Galaxies'
            : worldId === 'timeline'
            ? 'Timeline Town Promenade'
            : worldId === 'maze'
            ? mazeSubMode === 'hallway'
              ? 'Chronological Hallway'
              : 'Carved Labyrinth'
            : worldId === 'doorways'
            ? layout.rooms[0]?.title || 'Doorway Halls'
            : 'Enfilade Sanctuary Rooms';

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
          activeRoomTitle,
          compassHeadingOf(pState.yaw)
        );
      }

      if (settingsRef.current.cinematicBloom || isDream) {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
    };

    animId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      clearKeysRef.current = null;
      cancelAnimationFrame(animId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      renderer.domElement.removeEventListener('mousedown', onMouseDown);
      renderer.domElement.removeEventListener('dblclick', onDoubleClick);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost, false);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('resize', onResize);

      liveManager.releaseAll();
      composer.dispose();
      disposableCleanup.forEach((fn) => fn());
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
    settings.lookMode,
    settings.dynamicRoomLighting,
  ]);

  return (
    <div
      ref={containerRef}
      id="ritual-3d-viewport"
      className="ritual-viewport-canvas"
      title="WASD / Arrows to move · Drag or Double-Click to look · Q/R to turn · Click any work or doorway"
    />
  );
};
