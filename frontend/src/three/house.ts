import * as THREE from 'three';
import type { BuildingModel, Exterior } from '../types/model';
import { add, box, cylinder, thin, type Content, type Kit } from './kit';
import { foliage, tree } from './planting';

const BASE = 0.45;
const STORY = 2.85;
const EAVE = 0.6;
const VERGE = 0.45;
const ROOF_T = 0.14;

type Face = 'south' | 'north' | 'east' | 'west';

/** 屋根の1面。原点は軒先の中央、-Zが棟の方向、+Yが屋根から離れる方向。 */
interface Slope {
  frame: THREE.Group;
  length: number;
  halfWidth: (fromEave: number) => number;
}

/** 家全体の外観。間取りは使わず、階数・屋根・太陽光の有無だけから作る。 */
export function buildHouse(model: BuildingModel, exterior: Exterior, kit: Kit): Content {
  const xs = model.floor.outline.map((p) => p[0] / 1000);
  const ys = model.floor.outline.map((p) => p[1] / 1000);
  const w = Math.max(...xs) - Math.min(...xs);
  const d = Math.max(...ys) - Math.min(...ys);
  const cx = Math.min(...xs) + w / 2;
  const cz = -(Math.min(...ys) + d / 2);

  const group = new THREE.Group();
  group.position.set(cx, 0, cz);
  const top = BASE + exterior.stories * STORY;
  walls(group, kit, w, d, exterior.stories, top);
  roof(group, kit, w, d, top, exterior);
  site(group, kit, w, d);

  return {
    group,
    center: new THREE.Vector3(cx, top / 2, cz),
    radius: Math.max(w, d) / 2 + top + 3,
    setting: 'outdoor',
    cutaways: [],
  };
}

/** 外壁の面に合わせた作業用の枠。+Zが屋外、Xが面に沿った横方向。 */
function onFace(g: THREE.Object3D, face: Face, w: number, d: number, along: number, y: number): THREE.Group {
  const f = new THREE.Group();
  if (face === 'south') f.position.set(along, y, d / 2);
  if (face === 'north') f.position.set(-along, y, -d / 2);
  if (face === 'east') f.position.set(w / 2, y, -along);
  if (face === 'west') f.position.set(-w / 2, y, along);
  f.rotation.y = { south: 0, north: Math.PI, east: Math.PI / 2, west: -Math.PI / 2 }[face];
  g.add(f);
  return f;
}

function houseWindow(f: THREE.Object3D, kit: Kit, x: number, w: number, h: number) {
  const frame = kit.plain('#2f3336', 0.4, 0.5);
  const bar = 0.05;
  add(f, new THREE.PlaneGeometry(w, h), kit.houseWindow(), [x, h / 2, 0.015]);
  box(f, frame, [w + bar, bar, 0.1], [x, h - bar / 2, 0.04]);
  box(f, frame, [w + bar * 3, bar, 0.16], [x, -bar / 2, 0.06]);
  const bars = w > 1.2 ? [-w / 2, 0, w / 2] : [-w / 2, w / 2];
  for (const at of bars) box(f, frame, [bar, h, at === 0 ? 0.06 : 0.1], [x + at, 0, 0.035]);
}

function walls(g: THREE.Object3D, kit: Kit, w: number, d: number, stories: number, top: number) {
  const trim = kit.plain('#f7f6f2', 0.6);
  const steel = kit.plain('#2f3336', 0.4, 0.5);
  box(g, kit.plain('#a7a5a0', 0.95), [w - 0.04, BASE, d - 0.04], [0, 0, 0]);
  box(g, kit.siding('#efece4'), [w, top - BASE, d], [0, BASE, 0]);
  thin(box(g, steel, [w + 0.04, 0.05, d + 0.04], [0, BASE - 0.02, 0]));
  for (let s = 1; s < stories; s += 1) thin(box(g, trim, [w + 0.05, 0.12, d + 0.05], [0, BASE + s * STORY - 0.06, 0]));

  // 玄関まわりだけ濃い外壁を重ね、面に奥行きを付ける。
  const accentW = Math.min(2.7, d * 0.42);
  const entry = onFace(g, 'east', w, d, d * 0.1, 0);
  box(entry, kit.siding('#6d6862'), [accentW, top - BASE, 0.12], [0, BASE, 0.06]);
  const door = onFace(g, 'east', w + 0.24, d, d * 0.1, BASE);
  box(door, steel, [1.34, 2.36, 0.08], [0, 0, 0.02]);
  box(door, kit.timber('#8A5F3C'), [0.92, 2.26, 0.05], [-0.16, 0.03, 0.05]);
  add(door, new THREE.PlaneGeometry(0.24, 2.2), kit.houseWindow(), [0.46, 1.16, 0.066]);
  box(door, kit.plain('#c9cdd0', 0.25, 0.9), [0.03, 0.8, 0.04], [0.2, 0.75, 0.1], 0.01);
  box(door, steel, [2, 0.12, 1.15], [0, 2.5, 0.57]);
  box(door, kit.paving(), [2.1, BASE - 0.15, 1.3], [0, -BASE, 0.65]);
  box(door, kit.paving(), [2.1, BASE - 0.3, 1.65], [0, -BASE, 0.825]);

  // 南面：1階は掃き出し窓、2階以上は腰窓
  for (const side of [-1, 1]) {
    houseWindow(onFace(g, 'south', w, d, side * w * 0.24, BASE + 0.12), kit, 0, Math.min(2.55, w * 0.36), 2.1);
  }
  for (let s = 1; s < stories; s += 1) {
    const y = BASE + s * STORY;
    const balcony = s === 1;
    houseWindow(onFace(g, 'south', w, d, -w * 0.24, y + (balcony ? 0.15 : 0.9)), kit, 0, 1.75, balcony ? 2 : 1.2);
    houseWindow(onFace(g, 'south', w, d, w * 0.24, y + 0.9), kit, 0, 1.65, 1.2);
    houseWindow(onFace(g, 'east', w + 0.24, d, d * 0.1, y + 0.95), kit, 0, 0.75, 1.1);
    houseWindow(onFace(g, 'east', w, d, -d * 0.3, y + 0.95), kit, 0, 0.75, 1.1);
    houseWindow(onFace(g, 'west', w, d, d * 0.2, y + 0.95), kit, 0, 1.2, 1.1);
    houseWindow(onFace(g, 'north', w, d, -w * 0.25, y + 1.1), kit, 0, 0.75, 0.9);
    houseWindow(onFace(g, 'north', w, d, w * 0.25, y + 1.1), kit, 0, 0.75, 0.9);
  }
  houseWindow(onFace(g, 'east', w, d, -d * 0.3, BASE + 0.9), kit, 0, 1.2, 1.1);
  houseWindow(onFace(g, 'west', w, d, d * 0.2, BASE + 0.9), kit, 0, 1.65, 1.1);
  houseWindow(onFace(g, 'north', w, d, -w * 0.25, BASE + 1.1), kit, 0, 0.75, 0.9);
  houseWindow(onFace(g, 'north', w, d, w * 0.25, BASE + 1.1), kit, 0, 0.75, 0.9);

  if (stories > 1) {
    const bw = w * 0.46;
    const b = onFace(g, 'south', w, d, -w * 0.24, BASE + STORY - 0.12);
    box(b, trim, [bw, 0.18, 1.05], [0, 0, 0.525]);
    box(b, steel, [bw, 0.05, 0.05], [0, 1.2, 1.02]);
    for (const sx of [-1, 1]) box(b, steel, [0.05, 0.05, 1.02], [sx * (bw / 2 - 0.025), 1.2, 0.51]);
    const slats = Math.floor(bw / 0.11);
    for (let i = 0; i <= slats; i += 1) {
      thin(box(b, steel, [0.018, 1.02, 0.018], [-bw / 2 + 0.025 + (i * (bw - 0.05)) / slats, 0.18, 1.02]));
    }
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 9; i += 1) thin(box(b, steel, [0.018, 1.02, 0.018], [sx * (bw / 2 - 0.025), 0.18, 0.08 + i * 0.11]));
    }
  }
}

function roof(g: THREE.Object3D, kit: Kit, w: number, d: number, top: number, ex: Exterior) {
  // 主な屋根面が手前（+Z）を向く状態で作り、方角に合わせて回す。
  const r = new THREE.Group();
  const turned = ex.roofFacing !== 'south';
  r.rotation.y = { south: 0, east: Math.PI / 2, west: -Math.PI / 2 }[ex.roofFacing];
  g.add(r);
  const l = turned ? d : w;
  const s = turned ? w : d;
  const covering = kit.slate('#4b4f55');
  const metal = kit.plain('#3a3e42', 0.45, 0.4);
  const trim = kit.plain('#f7f6f2', 0.6);

  if (ex.roofType === 'flat') {
    box(r, trim, [l + 0.24, 0.3, s + 0.24], [0, top, 0]);
    box(r, kit.plain('#9da1a3', 0.95), [l - 0.1, 0.02, s - 0.1], [0, top + 0.3, 0]);
    for (const sz of [-1, 1]) box(r, trim, [l + 0.24, 0.35, 0.16], [0, top + 0.3, sz * (s / 2 + 0.04)]);
    for (const sx of [-1, 1]) box(r, trim, [0.16, 0.35, s + 0.24], [sx * (l / 2 + 0.04), top + 0.3, 0]);
    if (ex.solar) flatPanels(r, kit, l, s, top + 0.32);
    return;
  }

  const angle = Math.atan(ex.roofType === 'shed' ? 0.2 : 0.4);
  const tan = Math.tan(angle);
  const cos = Math.cos(angle);
  const slope = (parent: THREE.Object3D, z: number, y: number): THREE.Group => {
    const f = new THREE.Group();
    f.position.set(0, y, z);
    f.rotation.x = angle;
    parent.add(f);
    return f;
  };
  const gutter = (parent: THREE.Object3D, z: number, y: number, length: number) => {
    const pipe = add(parent, new THREE.CylinderGeometry(0.06, 0.06, length, 14), metal, [0, y - 0.09, z + 0.04]);
    pipe.rotation.z = Math.PI / 2;
  };
  const gableEnd = (points: [number, number][]) => {
    const geo = new THREE.ExtrudeGeometry(new THREE.Shape(points.map((p) => new THREE.Vector2(...p))), {
      depth: l, bevelEnabled: false,
    });
    geo.rotateY(Math.PI / 2);
    add(r, geo, kit.siding('#efece4'), [-l / 2, top, 0]);
  };

  let main: Slope;
  if (ex.roofType === 'hip') {
    const a = l / 2 + EAVE;
    const b = s / 2 + EAVE;
    const run = Math.min(a, b);
    const eaveY = top - EAVE * tan + 0.18;
    const ridgeY = eaveY + run * tan;
    const ridge: [THREE.Vector3, THREE.Vector3] = a >= b
      ? [new THREE.Vector3(-(a - b), ridgeY, 0), new THREE.Vector3(a - b, ridgeY, 0)]
      : [new THREE.Vector3(0, ridgeY, b - a), new THREE.Vector3(0, ridgeY, -(b - a))];
    const corner = (sx: number, sz: number) => new THREE.Vector3(sx * a, eaveY, sz * b);
    const plane = (pts: THREE.Vector3[], axis: 'x' | 'z') => {
      const position: number[] = [];
      const uv: number[] = [];
      for (let i = 1; i + 1 < pts.length; i += 1) {
        for (const p of [pts[0], pts[i], pts[i + 1]]) {
          position.push(p.x, p.y, p.z);
          uv.push(p[axis], (p.y - eaveY) / Math.sin(angle));
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.computeVertexNormals();
      add(r, geo, covering, [0, 0, 0]);
    };
    const [p, q] = ridge;
    if (a >= b) {
      plane([corner(-1, 1), corner(1, 1), q, p], 'x');
      plane([corner(1, -1), corner(-1, -1), p, q], 'x');
      plane([corner(1, 1), corner(1, -1), q], 'z');
      plane([corner(-1, -1), corner(-1, 1), p], 'z');
    } else {
      plane([corner(-1, 1), corner(1, 1), p], 'x');
      plane([corner(1, -1), corner(-1, -1), q], 'x');
      plane([corner(1, 1), corner(1, -1), q, p], 'z');
      plane([corner(-1, -1), corner(-1, 1), p, q], 'z');
    }
    box(r, trim, [a * 2 - 0.02, 0.17, b * 2 - 0.02], [0, eaveY - 0.175, 0]);
    const edges: [THREE.Vector3, THREE.Vector3][] = [
      [p, q],
      [corner(-1, 1), p],
      [corner(1, -1), q],
      [corner(1, 1), a >= b ? q : p],
      [corner(-1, -1), a >= b ? p : q],
    ];
    for (const [from, to] of edges) {
      const length = from.distanceTo(to);
      if (length < 0.05) continue;
      const cap = add(r, new THREE.CylinderGeometry(0.06, 0.06, length, 10), metal, [
        (from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2,
      ]);
      cap.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
    }
    gutter(r, b, eaveY, a * 2);
    main = { frame: slope(r, b, eaveY), length: run / cos, halfWidth: (v) => a - v * cos };
  } else {
    const shed = ex.roofType === 'shed';
    const reach = shed ? s + EAVE * 2 : s / 2 + EAVE;
    const length = reach / cos;
    const half = l / 2 + VERGE;
    const eaveY = top - EAVE * tan + ROOF_T / cos;
    const side = (parent: THREE.Object3D): THREE.Group => {
      const f = slope(parent, s / 2 + EAVE, eaveY);
      box(f, covering, [half * 2, ROOF_T, length], [0, -ROOF_T, -length / 2]);
      for (const sx of [-1, 1]) box(f, trim, [0.04, 0.2, length], [sx * (half + 0.02), -0.19, -length / 2]);
      gutter(parent, s / 2 + EAVE, eaveY, half * 2);
      return f;
    };
    main = { frame: side(r), length, halfWidth: () => half };
    if (shed) {
      gableEnd([[-s / 2, 0], [s / 2, 0], [s / 2, s * tan]]);
    } else {
      const other = new THREE.Group();
      other.rotation.y = Math.PI;
      r.add(other);
      side(other);
      gableEnd([[-s / 2, 0], [s / 2, 0], [0, (s / 2) * tan]]);
      box(r, metal, [half * 2 + 0.04, 0.07, 0.26], [0, eaveY + reach * tan - 0.04, 0], 0.02);
    }
  }
  thin(cylinder(r, trim, 0.035, 0.035, top - 0.2, [l / 2 - 0.15, 0.05, s / 2 + 0.06]));
  if (ex.solar) slopePanels(main, kit);
}

const PANEL_W = 1.72;
const PANEL_D = 1.04;
const GAP = 0.02;

function panel(f: THREE.Object3D, kit: Kit, x: number, y: number, z: number) {
  box(f, kit.plain('#14181d', 0.35, 0.7), [PANEL_W, 0.036, PANEL_D], [x, y, z]);
  const face = add(f, new THREE.PlaneGeometry(PANEL_W - 0.03, PANEL_D - 0.03), kit.solarCells(), [x, y + 0.038, z]);
  face.rotation.x = -Math.PI / 2;
}

/** 屋根の縁を空けて、収まる範囲に並べる。枚数は見た目の目安で、設計値ではない。 */
function slopePanels({ frame, length, halfWidth }: Slope, kit: Kit) {
  const margin = 0.45;
  const rows = Math.min(4, Math.floor((length - margin * 2 + GAP) / (PANEL_D + GAP)));
  if (rows < 1) return;
  const used = rows * (PANEL_D + GAP) - GAP;
  const start = halfWidth(length) < 0.5 ? margin : (length - used) / 2;
  for (let r = 0; r < rows; r += 1) {
    const from = start + r * (PANEL_D + GAP);
    const usable = (halfWidth(from + PANEL_D) - margin) * 2;
    const cols = Math.min(6, Math.floor((usable + GAP) / (PANEL_W + GAP)));
    if (cols < 1) continue;
    const z = -(from + PANEL_D / 2);
    const rowW = cols * (PANEL_W + GAP) - GAP;
    for (const dz of [-0.26, 0.26]) {
      box(frame, kit.plain('#aeb3b7', 0.35, 0.85), [rowW + 0.1, 0.05, 0.04], [0, 0.015, z + dz]);
    }
    for (let c = 0; c < cols; c += 1) {
      panel(frame, kit, -rowW / 2 + PANEL_W / 2 + c * (PANEL_W + GAP), 0.07, z);
    }
  }
}

function flatPanels(r: THREE.Object3D, kit: Kit, l: number, s: number, y: number) {
  const pitch = 1.6;
  const rows = Math.min(4, Math.max(1, Math.floor((s - 1) / pitch)));
  const cols = Math.min(5, Math.max(1, Math.floor((l - 1.2) / (PANEL_W + GAP))));
  for (let i = 0; i < rows; i += 1) {
    const f = new THREE.Group();
    f.position.set(0, y + 0.28, (i - (rows - 1) / 2) * pitch);
    f.rotation.x = THREE.MathUtils.degToRad(12);
    r.add(f);
    for (let c = 0; c < cols; c += 1) {
      const x = (c - (cols - 1) / 2) * (PANEL_W + GAP);
      panel(f, kit, x, 0, 0);
      for (const dz of [-0.4, 0.4]) box(f, kit.plain('#aeb3b7', 0.35, 0.85), [0.04, 0.26, 0.04], [x, -0.26, dz]);
    }
  }
}

/** 敷地・外構。周囲は淡い地面に溶け込ませ、家に目が向くようにする。 */
function site(g: THREE.Object3D, kit: Kit, w: number, d: number) {
  const ground = add(g, new THREE.CircleGeometry(160, 64), kit.plain('#e4e1d9', 1), [0, -0.06, 0]);
  ground.rotation.x = -Math.PI / 2;
  ground.castShadow = false;

  const west = -w / 2 - 4.2;
  const east = w / 2 + 6;
  const north = -d / 2 - 3.4;
  const south = d / 2 + 5.4;
  const cx = (west + east) / 2;
  const cz = (north + south) / 2;
  const curb = kit.plain('#cfccc4', 0.9);
  box(g, curb, [east - west + 0.24, 0.1, south - north + 0.24], [cx, -0.06, cz]);
  box(g, kit.grass(), [east - west, 0.02, south - north], [cx, 0.04, cz]);

  // 東側の前面道路
  box(g, kit.asphalt(), [4.6, 0.03, 44], [east + 3.3, -0.06, cz]);
  for (const x of [east + 1.15, east + 5.45]) box(g, kit.plain('#f4f3ef', 0.8), [0.12, 0.005, 44], [x, -0.03, cz]);

  // 南のウッドデッキ、玄関アプローチ、駐車スペース
  box(g, kit.wood('#9C7B5C'), [w * 0.62, 0.36, 1.7], [-w * 0.1, 0.02, d / 2 + 0.87]);
  box(g, kit.wood('#8E6E50'), [1.5, 0.18, 0.35], [-w * 0.1, 0.04, d / 2 + 1.89]);
  box(g, kit.paving(), [6.1, 0.05, 1.5], [w / 2 + 3.05, 0.03, -d * 0.1]);
  const parking = north + 0.3;
  const parkD = -d * 0.1 - 0.95 - parking;
  box(g, kit.plain('#cdcac2', 0.95), [5.8, 0.04, parkD], [w / 2 + 3.2, 0.03, parking + parkD / 2]);
  box(g, kit.grass(), [5.8, 0.005, 0.1], [w / 2 + 3.2, 0.068, parking + parkD / 2]);

  // 門柱と、道路沿いの低い塀
  box(g, kit.plaster('#f1eee7'), [0.2, 1.35, 1.1], [east - 0.35, 0.04, -d * 0.1 + 1.45]);
  box(g, kit.plain('#33373a', 0.4, 0.5), [0.02, 0.28, 0.36], [east - 0.24, 0.85, -d * 0.1 + 1.45]);
  const wallFrom = -d * 0.1 + 2;
  box(g, kit.plaster('#f1eee7'), [0.14, 0.6, south - wallFrom], [east - 0.35, 0.04, (south + wallFrom) / 2]);

  const half = (south - north) / 2;
  foliage(g, kit, [
    { at: [west + 0.35, 0.6, cz], size: [0.28, 0.55, half - 0.2] },
    { at: [(west + w / 2) / 2, 0.6, north + 0.35], size: [(w / 2 - west) / 2 - 0.2, 0.55, 0.28] },
  ], { density: 60, leaf: 0.075, seed: 71, square: true });
  // 南の斜め前から見たときに、家を隠さない位置に植える。
  tree(g, kit, -w / 2 - 2.7, 0.6, 0.95, 7);
  tree(g, kit, w / 2 + 4.6, d / 2 + 0.9, 0.62, 19);
  tree(g, kit, -w / 2 - 2.6, -d / 2 - 1.6, 1.15, 31);
  foliage(g, kit, [0, 1, 2, 3, 4].map((i) => {
    const r = 0.24 + ((i * 7) % 5) * 0.035;
    return { at: [w * 0.27 + i * 0.58, 0.04 + r * 0.7, d / 2 + 0.55], size: [r * 1.15, r, r] };
  }), { density: 330, leaf: 0.045, seed: 83, tones: ['#7f9a5c', '#6a8650', '#97a873', '#a3a56b'] });
}
