import * as THREE from 'three';
import { toThree } from '../lib/coords';
import type { BuildingModel, Opening, Point2D, Wall } from '../types/model';
import { buildFixture } from './furniture';
import { add, box, thin, type Content, type Cutaway, type Kit } from './kit';

const SLAB = 0.14;
const STUB = 0.3;

function inside([x, y]: Point2D, polygon: Point2D[]): boolean {
  let result = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) result = !result;
  }
  return result;
}

function polygonShape(points: Point2D[]): THREE.Shape {
  return new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x / 1000, y / 1000)));
}

/** 窓・扉を抜いた壁。heightで切った断面は濃い色にして、間取りを読みやすくする。 */
function wallBody(wall: Wall, openings: Opening[], height: number, kit: Kit, inner = 0): THREE.Group {
  const g = new THREE.Group();
  const length = Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]) / 1000;
  const t = wall.thickness / 1000;
  const paint = kit.plaster('#f5f2ec');
  const section = kit.plain('#6b6a67', 0.9);
  const skirting = kit.plain('#fdfcfa', 0.5);

  const solid = (x0: number, x1: number, y0: number, y1: number) => {
    if (x1 - x0 < 0.001 || y1 - y0 < 0.001) return;
    const size = x1 - x0;
    const x = (x0 + x1) / 2;
    box(g, paint, [size, y1 - y0, t], [x, y0, 0]);
    if (y1 >= height - 0.001) box(g, section, [size, 0.006, t + 0.001], [x, height, 0]);
    if (y0 === 0 && y1 > 0.1) thin(box(g, skirting, [size, 0.06, t + 0.018], [x, 0, 0]));
  };

  // 端は壁厚の半分だけ延ばし、角の欠けをなくす。
  let cursor = -t / 2;
  for (const op of [...openings].sort((a, b) => a.offset - b.offset)) {
    const x0 = op.offset / 1000;
    const x1 = Math.min(length, (op.offset + op.width) / 1000);
    solid(cursor, x0, 0, height);
    const sill = Math.min(op.sillHeight / 1000, height);
    const top = Math.min((op.sillHeight + op.height) / 1000, height);
    solid(x0, x1, 0, sill);
    solid(x0, x1, top, height);
    if (top - sill > 0.02) {
      const unit = new THREE.Group();
      unit.position.set((x0 + x1) / 2, sill, 0);
      unit.userData.selection = { kind: 'opening', id: op.id };
      const cut = top < (op.sillHeight + op.height) / 1000 - 0.001;
      if (op.type === 'window') {
        windowUnit(unit, kit, x1 - x0, top - sill, t, cut);
        if (!cut && inner !== 0) windowTrim(unit, kit, x1 - x0, top - sill, t, inner, sill < 0.4);
      }
      else doorUnit(unit, kit, x1 - x0, top - sill, t, cut);
      g.add(unit);
    }
    cursor = x1;
  }
  solid(cursor, length + t / 2, 0, height);

  const [x, , z] = toThree(wall.start[0], wall.start[1]);
  g.position.set(x, 0, z);
  g.rotation.y = Math.atan2(wall.end[1] - wall.start[1], wall.end[0] - wall.start[0]);
  g.userData.selection = { kind: 'wall', id: wall.id };
  return g;
}

function windowUnit(g: THREE.Object3D, kit: Kit, w: number, h: number, t: number, cut: boolean) {
  const frame = kit.plain('#4d5053', 0.42, 0.25);
  const bar = 0.035;
  box(g, frame, [w, bar, t * 0.8], [0, 0, 0]);
  if (!cut) box(g, frame, [w, bar, t * 0.8], [0, h - bar, 0]);
  for (const sx of [-1, 1]) box(g, frame, [bar, h, t * 0.8], [sx * (w / 2 - bar / 2), 0, 0]);
  // 広い窓は引き違い。障子を前後にずらして重ねる。
  const sashes = w > 0.95 ? 2 : 1;
  const sashW = sashes === 2 ? w / 2 + 0.02 : w - bar;
  for (let i = 0; i < sashes; i += 1) {
    const x = sashes === 2 ? (i ? 1 : -1) * (w / 4 - 0.01) : 0;
    const z = sashes === 2 ? (i ? 0.016 : -0.016) : 0;
    for (const sx of [-1, 1]) box(g, frame, [0.028, h - bar, 0.026], [x + sx * (sashW / 2 - 0.014), bar / 2, z]);
    box(g, frame, [sashW, 0.04, 0.026], [x, bar, z]);
    if (!cut) box(g, frame, [sashW, 0.03, 0.026], [x, h - bar - 0.03, z]);
    box(g, kit.glass(), [sashW - 0.05, h - 0.06, 0.006], [x, 0.03, z]);
  }
}

/** 室内側の窓枠と、掃き出し窓のカーテン。innerは室内のある側。 */
function windowTrim(g: THREE.Object3D, kit: Kit, w: number, h: number, t: number, inner: number, floorLength: boolean) {
  const casing = kit.plain('#fbf9f5', 0.5);
  const z = inner * (t / 2 + 0.006);
  thin(box(g, casing, [w + 0.09, 0.045, 0.03], [0, h, z]));
  for (const sx of [-1, 1]) thin(box(g, casing, [0.045, h, 0.03], [sx * (w / 2 + 0.0225), 0, z]));
  if (!floorLength) {
    box(g, casing, [w + 0.13, 0.03, 0.09], [0, -0.03, inner * (t / 2 + 0.03)]);
    return;
  }
  const rail = thin(add(g, new THREE.CylinderGeometry(0.011, 0.011, w + 0.4, 12), kit.plain('#8a8580', 0.35, 0.6), [0, h + 0.1, inner * (t / 2 + 0.09)]));
  rail.rotation.z = Math.PI / 2;
  const drape = h + 0.08;
  for (const sx of [-1, 1]) {
    for (const [material, width, depth, x] of [
      [kit.plain('#d9d0c1', 1), 0.24, 0.1, w / 2 + 0.06],
      [kit.sheer(), Math.min(0.5, w * 0.24), 0.06, w / 2 - 0.2],
    ] as const) {
      const geo = new THREE.PlaneGeometry(width, drape, 40, 1);
      const p = geo.getAttribute('position');
      for (let i = 0; i < p.count; i += 1) p.setZ(i, Math.sin((p.getX(i) / width) * Math.PI * 11) * 0.022);
      geo.computeVertexNormals();
      // 両面から見えるよう、裏向きの面を重ねる。
      const cloth = thin(add(g, geo, material, [sx * x, drape / 2, inner * (t / 2 + depth)]));
      if (inner < 0) cloth.rotation.y = Math.PI;
    }
  }
}

function doorUnit(g: THREE.Object3D, kit: Kit, w: number, h: number, t: number, cut: boolean) {
  const casing = kit.plain('#efebe3', 0.55);
  const leaf = kit.timber('#B9946C');
  const steel = kit.plain('#8d9296', 0.28, 0.9);
  const edge = 0.03;
  for (const sx of [-1, 1]) thin(box(g, casing, [edge, h, t + 0.03], [sx * (w / 2 - edge / 2), 0, 0]));
  if (!cut) thin(box(g, casing, [w, edge, t + 0.03], [0, h - edge, 0]));
  const count = w > 1.2 ? 2 : 1;
  const each = (w - edge * 2) / count;
  for (let i = 0; i < count; i += 1) {
    const x = -w / 2 + edge + each * (i + 0.5);
    box(g, leaf, [each - 0.006, h - edge, 0.038], [x, 0.004, 0]);
    if (h < 1) continue;
    const hx = x + (i === 0 ? 1 : -1) * (each / 2 - 0.07);
    for (const sz of [-1, 1]) box(g, steel, [0.11, 0.016, 0.02], [hx - 0.03, 0.98, sz * 0.045], 0.006);
  }
}

/** 下から見たときだけ現れる天井。上からの俯瞰は遮らない。 */
function ceiling(g: THREE.Object3D, model: BuildingModel, kit: Kit) {
  const height = model.floor.ceilingHeight / 1000;
  const flat = (points: Point2D[]) => {
    const geo = new THREE.ShapeGeometry(polygonShape(points.map(([x, y]) => [x, -y])));
    geo.rotateX(Math.PI / 2);
    return geo;
  };
  const board = add(g, flat(model.floor.outline), kit.ceiling(), [0, height, 0]);
  board.castShadow = false;
  board.receiveShadow = false;
  for (const room of model.rooms) {
    const xs = room.polygon.map((p) => p[0]);
    const ys = room.polygon.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const nx = Math.max(1, Math.round((x1 - x0) / 1800));
    const ny = Math.max(1, Math.round((y1 - y0) / 1800));
    for (let i = 0; i < nx * ny; i += 1) {
      const at: Point2D = [x0 + ((x1 - x0) * ((i % nx) + 0.5)) / nx, y0 + ((y1 - y0) * (Math.floor(i / nx) + 0.5)) / ny];
      if (!inside(at, room.polygon)) continue;
      const [x, , z] = toThree(at[0], at[1]);
      for (const [r, material, drop] of [[0.062, kit.plain('#ffffff', 0.4), 0.002], [0.045, kit.glow(), 0.004]] as const) {
        const lamp = thin(add(g, new THREE.CircleGeometry(r, 28), material, [x, height - drop, z]));
        lamp.rotation.x = Math.PI / 2;
        lamp.castShadow = false;
      }
    }
  }
}

export function buildInterior(model: BuildingModel, lowWalls: boolean, kit: Kit): Content {
  const group = new THREE.Group();
  const cutaways: Cutaway[] = [];
  const outline = model.floor.outline;
  const xs = outline.map((p) => p[0] / 1000);
  const ys = outline.map((p) => p[1] / 1000);
  const width = Math.max(...xs) - Math.min(...xs);
  const depth = Math.max(...ys) - Math.min(...ys);
  const cx = Math.min(...xs) + width / 2;
  const cz = -(Math.min(...ys) + depth / 2);
  const radius = Math.hypot(width, depth) / 2 + 1.6;

  // 床下の厚みと、周囲に落ちる影で、模型としての立体感を出す。
  const slab = add(
    group,
    new THREE.ExtrudeGeometry(polygonShape(outline), { depth: SLAB, bevelEnabled: false }),
    kit.plain('#d9d3c8', 0.9),
    [0, -SLAB - 0.003, 0]
  );
  slab.rotation.x = -Math.PI / 2;
  const ground = add(group, new THREE.CircleGeometry(radius * 3, 48), kit.shadowGround(), [cx, -SLAB - 0.005, cz]);
  ground.rotation.x = -Math.PI / 2;

  for (const room of model.rooms) {
    if (room.polygon.length < 3) continue;
    const def = model.materials.find((m) => m.id === room.floorMaterialId);
    const color = def?.color ?? '#d6d3d1';
    const material =
      def?.pattern === 'wood' ? kit.wood(color) : def?.pattern === 'tile' ? kit.tile(color) : kit.plain(color);
    const floor = add(group, new THREE.ShapeGeometry(polygonShape(room.polygon)), material, [0, 0, 0]);
    floor.rotation.x = -Math.PI / 2;
    floor.castShadow = false;
    floor.userData.selection = { kind: 'room', id: room.id };
  }

  for (const wall of model.walls) {
    const dx = wall.end[0] - wall.start[0];
    const dy = wall.end[1] - wall.start[1];
    const length = Math.hypot(dx, dy);
    if (length <= 0) continue;
    const openings = model.openings.filter((o) => o.wallId === wall.id);
    const height = wall.height / 1000;
    const mid: Point2D = [(wall.start[0] + wall.end[0]) / 2, (wall.start[1] + wall.end[1]) / 2];
    const normal: Point2D = [-dy / length, dx / length];
    const step = wall.thickness + 50;
    const a = inside([mid[0] + normal[0] * step, mid[1] + normal[1] * step], outline);
    const b = inside([mid[0] - normal[0] * step, mid[1] - normal[1] * step], outline);
    // 壁のローカル座標では、平面の法線の側が奥（-Z）になる。
    const inner = !wall.exterior || a === b ? 0 : a ? -1 : 1;
    const full = wallBody(wall, openings, lowWalls ? Math.min(0.9, height) : height, kit, inner);
    group.add(full);
    if (lowWalls || inner === 0) continue;
    const sign = a ? -1 : 1;
    const stub = wallBody(wall, openings, Math.min(STUB, height), kit);
    stub.visible = false;
    group.add(stub);
    cutaways.push({
      full,
      stub,
      wallId: wall.id,
      attached: [],
      middle: new THREE.Vector3(...toThree(mid[0], mid[1], wall.height / 2)),
      outward: new THREE.Vector3(...toThree(normal[0] * sign * 1000, normal[1] * sign * 1000)),
    });
  }

  for (const fx of model.fixtures) {
    const item = buildFixture(fx, model, kit);
    const [x, , z] = toThree(fx.x + fx.width / 2, fx.y + fx.depth / 2);
    item.position.set(x, 0, z);
    item.userData.selection = { kind: 'fixture', id: fx.id };
    group.add(item);
    const mounted = item.userData.mounted as { object: THREE.Object3D; wallId: string } | undefined;
    if (mounted) {
      mounted.object.visible = !lowWalls;
      cutaways.find((c) => c.wallId === mounted.wallId)?.attached.push(mounted.object);
    }
  }
  if (!lowWalls) ceiling(group, model, kit);

  return { group, center: new THREE.Vector3(cx, 0.8, cz), radius, setting: 'studio', cutaways };
}
