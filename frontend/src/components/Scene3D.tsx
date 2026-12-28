import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { toThree } from '../lib/coords';
import type { BuildingModel, CameraSnapshot, Material, Selection, Wall } from '../types/model';

export interface Scene3DProps {
  model: BuildingModel;
  selection: Selection;
  lowWallMode: boolean;
  cameraCommand: { seq: number; snapshot: CameraSnapshot } | null;
  onSelect: (selection: Selection) => void;
  onCameraChange?: (snapshot: CameraSnapshot) => void;
}

function createPatternTexture(mat: Material): THREE.CanvasTexture | null {
  if (mat.pattern === 'solid') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = mat.color;
  ctx.fillRect(0, 0, 256, 256);

  if (mat.pattern === 'wood') {
    for (let y = 0; y < 256; y += 32) {
      ctx.fillStyle = y % 64 === 0 ? 'rgba(0,0,0,0.035)' : 'rgba(255,255,255,0.05)';
      ctx.fillRect(0, y, 256, 30);
      ctx.strokeStyle = 'rgba(70,45,20,0.16)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(70,45,20,0.08)';
    for (let i = 0; i < 40; i += 1) {
      const y = (i * 19) % 256;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y + (i % 3) - 1);
      ctx.stroke();
    }
  } else if (mat.pattern === 'tile') {
    ctx.strokeStyle = 'rgba(50,60,70,0.18)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 256; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 256);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(256, i);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function disposeGroup(group: THREE.Group) {
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if ('map' in m && m.map instanceof THREE.Texture) {
          m.map.dispose();
        }
        m.dispose();
      }
    }
  });
  group.clear();
}

function addBox(
  parent: THREE.Group,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  material: THREE.Material,
  selection: Selection
) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.selection = selection;
  parent.add(mesh);
}

function buildWall(
  wall: Wall,
  model: BuildingModel,
  selection: Selection,
  lowWallMode: boolean
): THREE.Group {
  const group = new THREE.Group();
  const dx = wall.end[0] - wall.start[0];
  const dy = wall.end[1] - wall.start[1];
  const lenMm = Math.hypot(dx, dy);
  if (lenMm <= 0) return group;

  const wallHeightMm = lowWallMode ? Math.min(wall.height, 900) : wall.height;
  const wallLen = lenMm / 1000;
  const wallH = wallHeightMm / 1000;
  const thick = wall.thickness / 1000;

  const isSelected = selection?.kind === 'wall' && selection.id === wall.id;
  const wallMat = new THREE.MeshStandardMaterial({
    color: isSelected ? '#60a5fa' : wall.exterior ? '#f2f1ec' : '#ebe9e3',
    roughness: 0.9,
    metalness: 0.02,
  });

  const [sx, sy, sz] = toThree(wall.start[0], wall.start[1], 0);
  group.position.set(sx, sy, sz);
  group.rotation.y = Math.atan2(dy, dx);

  const openings = model.openings
    .filter((op) => op.wallId === wall.id)
    .sort((a, b) => a.offset - b.offset);

  let cursor = 0;
  const wallSel: Selection = { kind: 'wall', id: wall.id };

  for (const op of openings) {
    const startMm = Math.max(cursor, op.offset);
    const endMm = Math.min(lenMm, op.offset + op.width);
    if (startMm > cursor) {
      const segW = (startMm - cursor) / 1000;
      addBox(
        group,
        segW,
        wallH,
        thick,
        (cursor + (startMm - cursor) / 2) / 1000,
        wallH / 2,
        0,
        wallMat.clone(),
        wallSel
      );
    }

    const opW = Math.max(0, endMm - startMm) / 1000;
    const opX = (startMm + (endMm - startMm) / 2) / 1000;
    const sillMm = Math.min(op.sillHeight, wallHeightMm);
    const topMm = Math.min(op.sillHeight + op.height, wallHeightMm);

    // Lower solid part (under window)
    if (sillMm > 0 && opW > 0) {
      const lowerH = sillMm / 1000;
      addBox(group, opW, lowerH, thick, opX, lowerH / 2, 0, wallMat.clone(), wallSel);
    }
    // Upper solid part (lintel above opening)
    if (topMm < wallHeightMm && opW > 0) {
      const upperH = (wallHeightMm - topMm) / 1000;
      addBox(
        group,
        opW,
        upperH,
        thick,
        opX,
        topMm / 1000 + upperH / 2,
        0,
        wallMat.clone(),
        wallSel
      );
    }

    // Translucent glass or door indicator
    if (topMm > sillMm && opW > 0) {
      const visH = (topMm - sillMm) / 1000;
      const opSelected = selection?.kind === 'opening' && selection.id === op.id;
      const opMat =
        op.type === 'window'
          ? new THREE.MeshStandardMaterial({
              color: opSelected ? '#3b82f6' : '#bae6fd',
              transparent: true,
              opacity: 0.45,
              roughness: 0.15,
              metalness: 0.1,
            })
          : new THREE.MeshStandardMaterial({
              color: opSelected ? '#3b82f6' : '#c8a984',
              transparent: true,
              opacity: 0.35,
              roughness: 0.65,
            });
      addBox(
        group,
        opW,
        visH,
        op.type === 'window' ? 0.025 : 0.04,
        opX,
        sillMm / 1000 + visH / 2,
        0,
        opMat,
        { kind: 'opening', id: op.id }
      );
    }

    cursor = Math.max(cursor, endMm);
  }

  // Remaining wall segment
  if (cursor < lenMm) {
    const segW = (lenMm - cursor) / 1000;
    addBox(
      group,
      segW,
      wallH,
      thick,
      (cursor + (lenMm - cursor) / 2) / 1000,
      wallH / 2,
      0,
      wallMat.clone(),
      wallSel
    );
  }

  wallMat.dispose();
  if (wallLen <= 0) return group;
  return group;
}

export function Scene3D({
  model,
  selection,
  lowWallMode,
  cameraCommand,
  onSelect,
  onCameraChange,
}: Scene3DProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const modelGroupRef = useRef<THREE.Group | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const onSelectRef = useRef(onSelect);
  const onCameraChangeRef = useRef(onCameraChange);

  onSelectRef.current = onSelect;
  onCameraChangeRef.current = onCameraChange;

  // Initialize Three.js scene once so camera state persists across model switches.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#eef2f6');

    const camera = new THREE.PerspectiveCamera(
      42,
      Math.max(1, host.clientWidth) / Math.max(1, host.clientHeight),
      0.1,
      100
    );
    camera.position.set(8.6, 6.2, 4.6);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    host.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.minDistance = 2;
    controls.maxDistance = 25;
    controls.target.set(3.2, 0.8, -2.3);
    controls.update();
    controlsRef.current = controls;

    // Soft daylight lighting
    const hemi = new THREE.HemisphereLight(0xffffff, 0xd8cfc4, 0.9);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff7ed, 1.15);
    sun.position.set(9, 12, 7);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 1024;
    sun.shadow.mapSize.height = 1024;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 30;
    sun.shadow.camera.left = -8;
    sun.shadow.camera.right = 8;
    sun.shadow.camera.top = 8;
    sun.shadow.camera.bottom = -8;
    scene.add(sun);

    const fill = new THREE.DirectionalLight(0xe0f2fe, 0.35);
    fill.position.set(-6, 5, -5);
    scene.add(fill);

    // Subtle ground grid
    const grid = new THREE.GridHelper(20, 22, 0xcbd5e1, 0xe2e8f0);
    grid.position.set(3.2, -0.02, -2.3);
    scene.add(grid);

    const modelGroup = new THREE.Group();
    scene.add(modelGroup);
    modelGroupRef.current = modelGroup;

    // Notify parent of camera state changes for saving viewpoints.
    const emitCamera = () => {
      onCameraChangeRef.current?.({
        position: [
          Number(camera.position.x.toFixed(2)),
          Number(camera.position.y.toFixed(2)),
          Number(camera.position.z.toFixed(2)),
        ],
        target: [
          Number(controls.target.x.toFixed(2)),
          Number(controls.target.y.toFixed(2)),
          Number(controls.target.z.toFixed(2)),
        ],
        fov: Math.round(camera.fov),
      });
    };
    controls.addEventListener('end', emitCamera);

    // Click selection (ignore drags)
    let downX = 0;
    let downY = 0;
    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(modelGroup.children, true);
      const hit = hits.find((h) => h.object.userData.selection);
      if (hit) {
        onSelectRef.current(hit.object.userData.selection as Selection);
      } else {
        onSelectRef.current(null);
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const resizeObserver = new ResizeObserver(() => {
      if (!host) return;
      const w = Math.max(1, host.clientWidth);
      const h = Math.max(1, host.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(host);

    let rafId = 0;
    const animate = () => {
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.removeEventListener('end', emitCamera);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      disposeGroup(modelGroup);
      grid.geometry.dispose();
      (grid.material as THREE.Material).dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Rebuild meshes when model, selection, or lowWallMode changes. Camera stays untouched.
  useEffect(() => {
    const group = modelGroupRef.current;
    if (!group) return;
    disposeGroup(group);

    // Rooms (floors)
    for (const room of model.rooms) {
      if (room.polygon.length < 3) continue;
      const shape = new THREE.Shape();
      room.polygon.forEach(([x, y], idx) => {
        const [tx, , tz] = toThree(x, y, 0);
        // After rotating -90deg around X, shape (x, y) maps to (x, 0, -y)
        if (idx === 0) shape.moveTo(tx, -tz);
        else shape.lineTo(tx, -tz);
      });
      shape.closePath();

      const geo = new THREE.ShapeGeometry(shape);
      geo.rotateX(-Math.PI / 2);
      const matDef = model.materials.find((m) => m.id === room.floorMaterialId);
      const tex = matDef ? createPatternTexture(matDef) : null;
      const isSelected = selection?.kind === 'room' && selection.id === room.id;
      const floorMat = new THREE.MeshStandardMaterial({
        color: isSelected ? '#93c5fd' : tex ? '#ffffff' : matDef?.color ?? '#d6d3d1',
        map: tex ?? undefined,
        roughness: 0.78,
        metalness: 0.02,
      });
      const mesh = new THREE.Mesh(geo, floorMat);
      mesh.position.y = 0.002;
      mesh.receiveShadow = true;
      mesh.userData.selection = { kind: 'room', id: room.id } satisfies Selection;
      group.add(mesh);
    }

    // Walls & openings
    for (const wall of model.walls) {
      group.add(buildWall(wall, model, selection, lowWallMode));
    }

    // Fixtures
    for (const fx of model.fixtures) {
      const isSelected = selection?.kind === 'fixture' && selection.id === fx.id;
      const w = fx.width / 1000;
      const h = fx.height / 1000;
      const d = fx.depth / 1000;
      const [x, , z] = toThree(fx.x + fx.width / 2, fx.y + fx.depth / 2, 0);
      const fxMat = new THREE.MeshStandardMaterial({
        color: isSelected ? '#60a5fa' : fx.color,
        roughness: 0.55,
        metalness: 0.08,
      });
      addBox(group, w, h, d, x, h / 2, z, fxMat, { kind: 'fixture', id: fx.id });
    }
  }, [model, selection, lowWallMode]);

  // Apply explicit viewpoint camera commands
  useEffect(() => {
    if (!cameraCommand || !cameraRef.current || !controlsRef.current) return;
    const { position, target, fov } = cameraCommand.snapshot;
    cameraRef.current.position.set(position[0], position[1], position[2]);
    cameraRef.current.fov = fov;
    cameraRef.current.updateProjectionMatrix();
    controlsRef.current.target.set(target[0], target[1], target[2]);
    controlsRef.current.update();
  }, [cameraCommand]);

  return <div ref={hostRef} className="canvas-host" />;
}
