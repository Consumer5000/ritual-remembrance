import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
  AppSettings,
  MazeSubMode,
  PhotoItem,
  SpaceClusterMode,
  WorldId,
  WorldPlacement,
} from '../types/photo';
import { BuiltWorldLayout, SignLabel3D } from '../worlds/worldLayouts';
import { sharedTextureStreamer } from '../utils/textureStreamer';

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
  currentLod: 'none' | 'low' | 'high';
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

  // Accent bar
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
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Refs for latest callbacks and reactive props inside requestAnimationFrame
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
  });
  callbacksRef.current = {
    onSelectPhoto,
    onHoverPhoto,
    onQuickActionPhoto,
    onOpenOnThisDayModal,
    onPlayerTransformChange,
    onAutoTourPhotoChange,
  };

  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const playerStateRef = useRef({
    position: new THREE.Vector3(...layout.spawnPosition),
    yaw: 0,
    pitch: 0,
    targetPosition: null as THREE.Vector3 | null,
    targetLookAt: null as THREE.Vector3 | null,
  });

  // Handle explicit teleport commands from Search / Minimap / Room Jumper / Scrubber
  useEffect(() => {
    if (!teleportTarget) return;
    const pState = playerStateRef.current;
    pState.position.set(...teleportTarget.position);
    const dx = teleportTarget.lookAt[0] - teleportTarget.position[0];
    const dy = teleportTarget.lookAt[1] - teleportTarget.position[1];
    const dz = teleportTarget.lookAt[2] - teleportTarget.position[2];
    pState.yaw = Math.atan2(-dx, -dz);
    const horizDist = Math.sqrt(dx * dx + dz * dz);
    pState.pitch = Math.max(-1.2, Math.min(1.2, Math.atan2(dy, Math.max(0.01, horizDist))));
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

    scene.background = new THREE.Color(
      isSpace ? '#04050a' : isTown ? '#0b0f17' : '#090b10'
    );
    scene.fog = new THREE.FogExp2(
      isSpace ? '#04050a' : isTown ? '#0b0f17' : '#090b10',
      isSpace ? 0.0065 : isTown ? 0.011 : 0.014
    );

    const camera = new THREE.PerspectiveCamera(
      settingsRef.current.fov || 68,
      width / height,
      0.1,
      450
    );
    cameraRef.current = camera;

    // Initialize player position at world spawn
    const pState = playerStateRef.current;
    pState.position.set(...layout.spawnPosition);
    const sdx = layout.spawnLookAt[0] - layout.spawnPosition[0];
    const sdz = layout.spawnLookAt[2] - layout.spawnPosition[2];
    pState.yaw = Math.atan2(-sdx, -sdz);
    pState.pitch = 0;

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

    // 1. World Environment Geometry (Floor, Grass/Paths, Starfield, Chromatic Rings)
    if (!isSpace) {
      // Main architectural floor or town field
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
        // Central stone promenade path in Timeline Town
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

        // House interior wood/stone floors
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

    // Starfield for Space AND night sky above Timeline Town
    if (isSpace || isTown) {
      const starCount = isSpace ? 2600 : 1200;
      const starPositions = new Float32Array(starCount * 3);
      const starColors = new Float32Array(starCount * 3);
      const cTmp = new THREE.Color();

      for (let i = 0; i < starCount; i++) {
        const r = 70 + Math.random() * 160;
        const theta = Math.random() * Math.PI * 2;
        const phi = isTown
          ? Math.random() * (Math.PI * 0.46) // Upper hemisphere sky for Town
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

      // If Space Color-Vibe mode is active, draw subtle 3D chromatic orbit rings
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

      // Glowing baseboard / ceiling cove accent strip tinted by room photo colors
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

    // 3. Dynamic Room Accent Point Lights (Feature #3)
    const roomLights: { light: THREE.PointLight; accentHex: string }[] = [];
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
      roomLights.push({ light: pLight, accentHex: room.accentHex });
    });

    // 4. 3D Architectural Signs (Year Houses, Month Plaques, Gallery Wings, Galaxy Labels)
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

    // 5. "On This Day" Illuminated Spawn Portal (Feature #2)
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

    // 6. Build Photo Frame & Artwork Meshes for all Placements
    const photoRecords: PhotoMeshRecord[] = [];
    const interactableMeshes: THREE.Object3D[] = [portalDisc];

    const sharedUnitPlane = new THREE.PlaneGeometry(1, 1);
    const sharedUnitBox = new THREE.BoxGeometry(1, 1, 1);
    const favBadgeGeo = new THREE.CircleGeometry(0.09, 16);
    disposableGeometries.push(sharedUnitPlane, sharedUnitBox, favBadgeGeo);

    const favBadgeMat = new THREE.MeshBasicMaterial({ color: '#f5b841' });
    disposableMaterials.push(favBadgeMat);

    for (const placement of layout.placements) {
      const photo = photosByIdRef.current.get(placement.photoId);
      if (!photo) continue;

      const group = new THREE.Group();
      group.position.set(...placement.position);
      group.rotation.set(...placement.rotation);

      const [w, h] = placement.scale;
      const fStyle = settingsRef.current.frameStyle;

      // Frame backing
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
        emissive: fStyle === 'halo' ? new THREE.Color(placement.accentColor || photo.dominantHex) : new THREE.Color('#000000'),
        emissiveIntensity: fStyle === 'halo' ? 0.45 : 0,
      });
      disposableMaterials.push(frameMat);

      const frameMesh = new THREE.Mesh(sharedUnitBox, frameMat);
      frameMesh.scale.set(w + framePad, h + framePad, 0.045);
      frameMesh.position.z = -0.026;
      group.add(frameMesh);

      // Archival white mat board (visible when 'classic-mat' is active)
      const matMat = new THREE.MeshBasicMaterial({ color: '#f4f0e8' });
      disposableMaterials.push(matMat);
      const matMesh = new THREE.Mesh(sharedUnitPlane, matMat);
      matMesh.scale.set(w + 0.16, h + 0.16, 1);
      matMesh.position.z = -0.002;
      matMesh.visible = fStyle === 'classic-mat';
      group.add(matMesh);

      // Artwork surface (starts with dominant color proxy until LOD texture streams in)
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

      // Golden favorite badge on top-right corner
      const favBadge = new THREE.Mesh(favBadgeGeo, favBadgeMat);
      favBadge.position.set(w * 0.5 - 0.12, h * 0.5 - 0.12, 0.012);
      favBadge.visible = Boolean(photo.favorite);
      group.add(favBadge);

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
        currentLod: 'none',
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

    // 8. Input & Camera Controller (Keyboard WASD/Arrows + PointerLock OR Drag-Look + Click/Hover Raycast)
    const keysPressed = new Set<string>();
    let isDraggingLook = false;
    let dragDistance = 0;
    let pointerDownPos = { x: 0, y: 0 };
    const mouseNdc = new THREE.Vector2(0, 0);
    let isMouseInside = false;
    let hoveredRecord: PhotoMeshRecord | null = null;

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const code = e.code;
      keysPressed.add(code);

      // Quick-action hotkeys on hovered photo while walking!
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
        const dx = e.clientX - pointerDownPos.x;
        const dy = e.clientY - pointerDownPos.y;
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

      // If it was a clean click (not a camera drag), check if user clicked a photo or the On This Day Portal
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
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    renderer.domElement.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('resize', onResize);

    // 9. Animation Loop (Movement, Auto-Tour Spline, Billboard Rotation, LOD Texture Streaming, Raycast Hover)
    let animId = 0;
    let lastTime = performance.now();
    let frameCounter = 0;
    let tourIndex = 0;
    let tourTimer = 0;
    const tourLookTarget = new THREE.Vector3();

    const animate = (now: number) => {
      animId = requestAnimationFrame(animate);
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      frameCounter++;

      // Animate On This Day portal ring
      portalRing.rotation.z = now * 0.0006;
      portalDisc.scale.setScalar(1 + Math.sin(now * 0.0025) * 0.03);

      // Update camera FOV or frame styling if settings changed dynamically
      if (Math.abs(camera.fov - settingsRef.current.fov) > 0.5) {
        camera.fov = settingsRef.current.fov;
        camera.updateProjectionMatrix();
      }

      // Guided Auto-Tour ("Screensaver Mode" — Feature #1)
      if (autoTourRef.current && photoRecords.length > 0) {
        tourTimer += dt;
        const interval = Math.max(3, settingsRef.current.autoTourIntervalSec || 6);
        if (tourTimer >= interval) {
          tourTimer = 0;
          tourIndex = (tourIndex + 1) % photoRecords.length;
        }
        const targetRec = photoRecords[tourIndex % photoRecords.length];
        const targetPhoto = photosByIdRef.current.get(targetRec.photoId) || null;
        callbacksRef.current.onAutoTourPhotoChange(targetPhoto);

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
      } else {
        if (frameCounter % 15 === 0) {
          callbacksRef.current.onAutoTourPhotoChange(null);
        }

        // Standard First-Person / 6-DOF Flight Movement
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

        if (keysPressed.has('KeyW') || keysPressed.has('ArrowUp')) {
          pState.position.addScaledVector(forward, moveStep);
        }
        if (keysPressed.has('KeyS') || keysPressed.has('ArrowDown')) {
          pState.position.addScaledVector(forward, -moveStep);
        }
        if (keysPressed.has('KeyD') || keysPressed.has('ArrowRight')) {
          pState.position.addScaledVector(right, moveStep);
        }
        if (keysPressed.has('KeyA') || keysPressed.has('ArrowLeft')) {
          pState.position.addScaledVector(right, -moveStep);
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

      // Update Billboard orientations & Progressive LOD Texture Streaming
      for (let i = 0; i < photoRecords.length; i++) {
        const rec = photoRecords[i];
        const photo = photosByIdRef.current.get(rec.photoId);
        if (!photo) continue;

        rec.favBadge.visible = Boolean(photo.favorite);

        // Rotate billboard photos so they always face the player!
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

        // Stagger LOD distance checks across frames for zero frame-time spikes
        if ((i + frameCounter) % 10 === 0) {
          const distSq = rec.group.position.distanceToSquared(camera.position);
          const desiredLod: 'high' | 'low' | 'none' =
            distSq < 260 ? 'high' : distSq < 4200 ? 'low' : 'none';

          if (desiredLod !== 'none' && rec.currentLod !== desiredLod) {
            const tex = sharedTextureStreamer.getOrLoadTexture(
              photo,
              desiredLod,
              (loadedTex) => {
                rec.artMat.map = loadedTex;
                rec.artMat.color.set('#ffffff');
                rec.artMat.needsUpdate = true;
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

      // Space signs softly face player
      for (const sEntry of signMeshes) {
        if (sEntry.isSpaceSign) {
          sEntry.mesh.lookAt(camera.position);
        }
      }

      // Raycast Hover Detection (every 4th frame)
      if (frameCounter % 4 === 0 && (isMouseInside || document.pointerLockElement === renderer.domElement)) {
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
            nextHovered =
              photoRecords.find((r) => r.photoId === hitPhotoId) || null;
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

      renderer.render(scene, camera);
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

      disposableGeometries.forEach((g) => g.dispose());
      disposableMaterials.forEach((m) => m.dispose());
      disposableTextures.forEach((t) => t.dispose());
      renderer.dispose();
    };
  }, [layout, worldId, spaceClusterMode, mazeSubMode]);

  return (
    <div
      ref={containerRef}
      id="ritual-3d-viewport"
      className="ritual-viewport-canvas"
      title="Drag mouse to look around · WASD / Arrow Keys to move · Click any photograph to inspect & edit"
    />
  );
};
