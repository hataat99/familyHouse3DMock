import * as THREE from 'three';
import type { BuildingModel, Fixture } from '../types/model';
import { add, box, cylinder, type Kit } from './kit';
import { foliage } from './planting';

type Side = 'north' | 'south' | 'east' | 'west';

const LONG_BACK = new Set(['kitchen', 'counter', 'storage', 'washstand', 'sofa', 'appliance']);
const SHORT_BACK = new Set(['bed', 'toilet']);

/** 背中を付ける向きを、近い壁と家具の形から決める。 */
function backSide(fx: Fixture, model: BuildingModel): Side {
  if (fx.category === 'chair') {
    const cx = fx.x + fx.width / 2;
    const cy = fx.y + fx.depth / 2;
    const tables = model.fixtures
      .filter((f) => f.category === 'table' || f.category === 'counter')
      .map((f) => [f.x + f.width / 2 - cx, f.y + f.depth / 2 - cy, f.width, f.depth])
      .sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
    if (tables.length === 0) return 'north';
    const [dx, dy, w, d] = tables[0];
    if (Math.abs(dy) / d >= Math.abs(dx) / w) return dy > 0 ? 'south' : 'north';
    return dx > 0 ? 'west' : 'east';
  }
  const wide = fx.width >= fx.depth;
  let sides: Side[] = ['north', 'south', 'east', 'west'];
  if (Math.abs(fx.width - fx.depth) > 60) {
    if (LONG_BACK.has(fx.category)) sides = wide ? ['north', 'south'] : ['east', 'west'];
    if (SHORT_BACK.has(fx.category)) sides = wide ? ['east', 'west'] : ['north', 'south'];
  }
  const gap = (side: Side) => {
    const horizontal = side === 'north' || side === 'south';
    const edge = { north: fx.y + fx.depth, south: fx.y, east: fx.x + fx.width, west: fx.x }[side];
    const middle = horizontal ? fx.x + fx.width / 2 : fx.y + fx.depth / 2;
    let best = Infinity;
    for (const w of model.walls) {
      const [p, q] = horizontal ? [1, 0] : [0, 1];
      if (Math.abs(w.start[p] - w.end[p]) > 1) continue;
      const lo = Math.min(w.start[q], w.end[q]);
      const hi = Math.max(w.start[q], w.end[q]);
      if (middle < lo || middle > hi) continue;
      const distance = side === 'north' || side === 'east' ? w.start[p] - edge : edge - w.start[p];
      if (distance > -200) best = Math.min(best, Math.abs(distance));
    }
    return best;
  };
  return sides.reduce((a, b) => (gap(b) < gap(a) ? b : a));
}

const TURN: Record<Side, number> = { north: 0, south: Math.PI, east: -Math.PI / 2, west: Math.PI / 2 };

/** 設備・家具を1点作る。登録された幅・奥行・高さに収める。 */
export function buildFixture(fx: Fixture, model: BuildingModel, kit: Kit): THREE.Group {
  const group = new THREE.Group();
  const back = backSide(fx, model);
  const turned = back === 'east' || back === 'west';
  const w = (turned ? fx.depth : fx.width) / 1000;
  const d = (turned ? fx.width : fx.depth) / 1000;
  const h = fx.height / 1000;
  group.rotation.y = TURN[back];
  // 以降は、背中が奥（-Z）、正面が手前（+Z）、床の中心が原点。
  switch (fx.category) {
    case 'kitchen': {
      kitchen(group, kit, w, h, d, fx.color);
      const wallId = hoodWall(fx, group.rotation.y, w, d, model);
      if (wallId) group.userData.mounted = { object: hood(group, kit, w, h, d, model.floor.ceilingHeight / 1000), wallId };
      break;
    }
    case 'counter': counter(group, kit, w, h, d, fx.color); break;
    case 'table': table(group, kit, w, h, d, fx.color); break;
    case 'chair': chair(group, kit, w, h, d, fx.color); break;
    case 'appliance': appliance(group, kit, w, h, d, fx); break;
    case 'storage': storage(group, kit, w, h, d, fx.color); break;
    case 'sofa': sofa(group, kit, w, h, d, fx.color); break;
    case 'bed': bed(group, kit, w, h, d, fx.color); break;
    case 'bath': bath(group, kit, w, h, d); break;
    case 'toilet': toilet(group, kit, w, h, d); break;
    case 'washstand': washstand(group, kit, w, h, d, fx.color); break;
  }
  return group;
}

/** コンロの後ろに、窓のない壁があるときだけその壁を返す。 */
function hoodWall(fx: Fixture, turn: number, w: number, d: number, model: BuildingModel): string | null {
  const at = (x: number, z: number): [number, number] => [
    fx.x + fx.width / 2 + (x * Math.cos(turn) + z * Math.sin(turn)) * 1000,
    fx.y + fx.depth / 2 + (x * Math.sin(turn) - z * Math.cos(turn)) * 1000,
  ];
  const p = at(w * 0.27, -d / 2);
  for (const wall of model.walls) {
    const length = Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]) || 1;
    const u = [(wall.end[0] - wall.start[0]) / length, (wall.end[1] - wall.start[1]) / length];
    const v = [p[0] - wall.start[0], p[1] - wall.start[1]];
    const along = v[0] * u[0] + v[1] * u[1];
    if (Math.abs(v[0] * u[1] - v[1] * u[0]) > 200 || along < 300 || along > length - 300) continue;
    const blocked = model.openings.some(
      (o) => o.wallId === wall.id && o.offset < along + 380 && o.offset + o.width > along - 380
    );
    return blocked ? null : wall.id;
  }
  return null;
}

/** レンジフードと、コンロ前のパネル。 */
function hood(g: THREE.Object3D, kit: Kit, w: number, h: number, d: number, ceiling: number): THREE.Group {
  const unit = new THREE.Group();
  const steel = kit.plain('#d9dcdd', 0.28, 0.6);
  const x = w * 0.27;
  const wide = Math.min(0.75, w * 0.36);
  const back = -d / 2 + 0.07;
  const y = Math.min(1.68, ceiling - 0.5);
  box(unit, kit.plain('#eceae5', 0.12), [wide, y - h, 0.008], [x, h, back]);
  box(unit, steel, [wide, 0.06, d * 0.8], [x, y, back + d * 0.4], 0.01);
  box(unit, kit.plain('#54585b', 0.4, 0.5), [wide - 0.12, 0.004, d * 0.6], [x, y - 0.004, back + d * 0.4]);
  box(unit, steel, [wide * 0.62, ceiling - y - 0.07, d * 0.44], [x, y + 0.06, back + d * 0.23], 0.008);
  g.add(unit);
  return unit;
}

/** 扉を等間隔に割り付け、取っ手を付ける。 */
function doors(
  g: THREE.Object3D, kit: Kit, color: string, w: number, y: number, h: number, front: number, handle: 'top' | 'side' | 'low'
) {
  const count = Math.max(1, Math.round(w / 0.6));
  const each = w / count;
  const steel = kit.plain('#8d9296', 0.3, 0.9);
  for (let i = 0; i < count; i += 1) {
    const x = -w / 2 + each * (i + 0.5);
    box(g, kit.plain(color, 0.42), [each - 0.006, h - 0.006, 0.02], [x, y + 0.003, front + 0.01], 0.003);
    if (handle === 'top') box(g, steel, [each * 0.5, 0.012, 0.018], [x, y + h - 0.05, front + 0.028], 0.004);
    else {
      const hx = x + (i % 2 ? -1 : 1) * (each / 2 - 0.045);
      const hy = handle === 'low' ? y + h * 0.12 : y + h * 0.62;
      box(g, steel, [0.012, Math.min(0.24, h * 0.3), 0.018], [hx, hy, front + 0.028], 0.004);
    }
  }
}

function faucet(g: THREE.Object3D, kit: Kit, x: number, y: number, z: number, size: number) {
  const chrome = kit.plain('#d5dadd', 0.12, 1);
  cylinder(g, chrome, 0.012, 0.016, size, [x, y, z]);
  const arc = add(g, new THREE.TorusGeometry(size * 0.35, 0.011, 10, 24, Math.PI), chrome, [x, y + size, z + size * 0.35]);
  arc.rotation.y = Math.PI / 2;
}

function kitchen(g: THREE.Object3D, kit: Kit, w: number, h: number, d: number, color: string) {
  const top = kit.plain('#e9e7e2', 0.22);
  const toe = 0.09;
  const slab = 0.03;
  box(g, kit.plain('#33363a', 0.7), [w - 0.02, toe, d - 0.08], [0, 0, -0.03]);
  box(g, kit.plain(color, 0.5), [w, h - toe - slab, d - 0.03], [0, toe, -0.015]);
  doors(g, kit, color, w, toe, h - toe - slab - 0.01, d / 2 - 0.03, 'top');
  // 天板はシンクの部分を空け、くぼみを実際に見せる。
  const sinkW = Math.min(0.75, w * 0.34);
  const sinkD = d * 0.62;
  const sinkX = -w * 0.22;
  const y = h - slab;
  const left = sinkX - sinkW / 2 + w / 2;
  const right = w / 2 - sinkX - sinkW / 2;
  box(g, top, [left, slab, d], [-w / 2 + left / 2, y, 0]);
  box(g, top, [right, slab, d], [w / 2 - right / 2, y, 0]);
  const rim = (d - sinkD) / 2;
  box(g, top, [sinkW, slab, rim], [sinkX, y, -d / 2 + rim / 2]);
  box(g, top, [sinkW, slab, rim], [sinkX, y, d / 2 - rim / 2]);
  box(g, kit.plain('#8b9195', 0.35, 0.85), [sinkW, 0.004, sinkD], [sinkX, y, 0]);
  faucet(g, kit, sinkX, h, -d / 2 + rim * 0.5, 0.24);
  // IHコンロ
  const hobW = Math.min(0.6, w * 0.3);
  const hobX = w * 0.27;
  box(g, kit.plain('#15171a', 0.08, 0.2), [hobW, 0.008, d * 0.74], [hobX, h, 0], 0.003);
  for (const [dx, dz, r] of [[-0.24, 0.12, 0.17], [0.24, 0.12, 0.17], [0, -0.24, 0.12]]) {
    const ring = add(g, new THREE.TorusGeometry(hobW * r, 0.0018, 6, 40), kit.plain('#9aa0a5', 0.4), [
      hobX + hobW * dx, h + 0.009, d * dz,
    ]);
    ring.rotation.x = Math.PI / 2;
  }
}

function counter(g: THREE.Object3D, kit: Kit, w: number, h: number, d: number, color: string) {
  box(g, kit.plain('#f2efe9', 0.75), [w - 0.08, h - 0.045, d * 0.62], [0, 0, -d * 0.12]);
  box(g, kit.timber(color), [w, 0.045, d], [0, h - 0.045, 0]);
  const along = w >= d;
  vase(g, kit, along ? w * 0.36 : 0, h, along ? 0 : -d * 0.36, 0.17, 5);
}

function table(g: THREE.Object3D, kit: Kit, w: number, h: number, d: number, color: string) {
  if (h > 0.5) vase(g, kit, 0, h, 0, 0.2, 9);
  const wood = kit.timber(color);
  box(g, wood, [w, 0.032, d], [0, h - 0.032, 0]);
  box(g, wood, [w - 0.24, 0.06, 0.02], [0, h - 0.092, d / 2 - 0.09]);
  box(g, wood, [w - 0.24, 0.06, 0.02], [0, h - 0.092, -d / 2 + 0.09]);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      cylinder(g, kit.plain(color, 0.5), 0.028, 0.017, h - 0.032, [sx * (w / 2 - 0.09), 0, sz * (d / 2 - 0.09)]);
    }
  }
}

/** 枝ものを挿した花器。提案写真に添える小物で、設備ではない。 */
function vase(g: THREE.Object3D, kit: Kit, x: number, y: number, z: number, size: number, seed: number) {
  const profile = [[0, 0], [0.3, 0], [0.42, 0.25], [0.36, 0.62], [0.17, 0.86], [0.2, 1]];
  add(g, new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r * size, h * size)), 32), kit.plain('#efeae0', 0.55), [x, y, z]);
  foliage(g, kit, [
    { at: [x + size * 0.25, y + size * 1.7, z], size: [size * 0.5, size * 0.42, size * 0.42] },
    { at: [x - size * 0.4, y + size * 1.95, z + size * 0.15], size: [size * 0.36, size * 0.3, size * 0.34] },
  ], { density: 1500, leaf: size * 0.12, seed, tones: ['#7d9468', '#93a67c', '#69805a'] });
}

function chair(g: THREE.Object3D, kit: Kit, w: number, h: number, d: number, color: string) {
  const wood = kit.plain(color, 0.5);
  const fabric = kit.plain('#d8d2c6', 0.95);
  const seat = Math.min(0.44, h * 0.55);
  box(g, fabric, [w * 0.92, 0.05, d * 0.88], [0, seat - 0.03, 0.01], 0.022);
  for (const sx of [-1, 1]) {
    cylinder(g, wood, 0.014, 0.01, seat - 0.03, [sx * w * 0.4, 0, d * 0.38]);
    cylinder(g, wood, 0.013, 0.012, h, [sx * w * 0.4, 0, -d * 0.42]);
  }
  box(g, wood, [w * 0.84, h * 0.2, 0.018], [0, h * 0.78, -d * 0.42], 0.008);
}

function appliance(g: THREE.Object3D, kit: Kit, w: number, h: number, d: number, fx: Fixture) {
  const body = kit.plain(fx.color, 0.3, 0.35);
  box(g, body, [w, h, d - 0.03], [0, 0, -0.015], 0.015);
  const front = d / 2 - 0.02;
  if (/洗濯|乾燥/.test(fx.name)) {
    const ring = add(g, new THREE.TorusGeometry(w * 0.27, 0.022, 14, 48), kit.plain('#c4c9cc', 0.2, 0.9), [0, h * 0.48, front + 0.012]);
    ring.castShadow = false;
    const door = add(g, new THREE.CylinderGeometry(w * 0.26, w * 0.26, 0.012, 48), kit.plain('#1f262b', 0.06, 0.3), [0, h * 0.48, front + 0.01]);
    door.rotation.x = Math.PI / 2;
    return;
  }
  if (h < 1.1) {
    box(g, kit.plain('#20252a', 0.12, 0.2), [w * 0.86, h * 0.6, 0.012], [0, h * 0.22, front], 0.004);
    return;
  }
  // 冷蔵庫：上段は観音開き、下段は引き出し
  const face = kit.plain(fx.color, 0.16, 0.45);
  const grip = kit.plain('#5f666b', 0.3, 0.9);
  const split = h * 0.42;
  for (const sx of [-1, 1]) {
    box(g, face, [w / 2 - 0.005, h - split - 0.012, 0.022], [sx * w / 4, split + 0.004, front + 0.008], 0.005);
    box(g, grip, [0.01, (h - split) * 0.5, 0.012], [sx * 0.022, split + 0.05, front + 0.024], 0.003);
  }
  box(g, face, [w - 0.006, split * 0.48, 0.022], [0, split * 0.5, front + 0.008], 0.005);
  box(g, face, [w - 0.006, split * 0.46, 0.022], [0, 0.02, front + 0.008], 0.005);
}

function storage(g: THREE.Object3D, kit: Kit, w: number, h: number, d: number, color: string) {
  box(g, kit.plain('#3a3d40', 0.7), [w - 0.02, 0.06, d - 0.05], [0, 0, -0.02]);
  box(g, kit.plain(color, 0.55), [w, h - 0.06, d - 0.022], [0, 0.06, -0.011]);
  const front = d / 2 - 0.022;
  if (h < 1.5) {
    doors(g, kit, color, w, 0.06, h - 0.07, front, 'side');
    return;
  }
  // 背の高い収納は、中段を木目の飾り棚にして上下の扉を分ける。
  const low = 0.85;
  const gap = Math.min(0.4, h * 0.2);
  doors(g, kit, color, w, 0.06, low - 0.06, front, 'top');
  box(g, kit.timber('#B89572'), [w - 0.03, gap - 0.03, 0.012], [0, low + 0.015, front + 0.004]);
  box(g, kit.plain('#e9e7e2', 0.25), [w, 0.02, d], [0, low, 0]);
  doors(g, kit, color, w, low + gap, h - low - gap, front, 'low');
}

function sofa(g: THREE.Object3D, kit: Kit, w: number, h: number, d: number, color: string) {
  const fabric = kit.plain(color, 0.96);
  const arm = Math.min(0.18, w * 0.12);
  const inner = w - arm * 2;
  const seats = Math.max(1, Math.round(inner / 0.75));
  box(g, fabric, [w, h * 0.3, d], [0, 0.1, 0], 0.04);
  box(g, fabric, [w, h - 0.12, d * 0.24], [0, 0.12, -d * 0.38], 0.06);
  for (const sx of [-1, 1]) {
    box(g, fabric, [arm, h * 0.62, d * 0.96], [sx * (w / 2 - arm / 2), 0.1, 0.01], 0.05);
    for (const sz of [-1, 1]) {
      cylinder(g, kit.plain('#5a4330', 0.5), 0.018, 0.013, 0.11, [sx * (w / 2 - 0.1), 0, sz * (d / 2 - 0.1)]);
    }
  }
  for (let i = 0; i < seats; i += 1) {
    const x = -inner / 2 + (inner / seats) * (i + 0.5);
    box(g, fabric, [inner / seats - 0.008, 0.15, d * 0.68], [x, 0.1 + h * 0.28, d * 0.13], 0.05);
    const cushion = box(g, fabric, [inner / seats - 0.03, h * 0.42, 0.15], [x, 0.1 + h * 0.42, -d * 0.2], 0.06);
    cushion.rotation.x = -0.16;
  }
}

function bed(g: THREE.Object3D, kit: Kit, w: number, h: number, d: number, color: string) {
  const linen = kit.plain('#f6f3ed', 0.95);
  const base = h * 0.5;
  box(g, kit.timber('#A98660'), [w, base, d], [0, 0.04, 0]);
  box(g, kit.timber('#A98660'), [w, h + 0.45, 0.05], [0, 0, -d / 2 + 0.025]);
  box(g, linen, [w - 0.05, h - base, d - 0.1], [0, base + 0.03, 0.03], 0.06);
  box(g, kit.plain(color, 0.98), [w + 0.02, 0.1, d * 0.66], [0, h - 0.04, d * 0.17], 0.045);
  const count = w > 1.3 ? 2 : 1;
  for (let i = 0; i < count; i += 1) {
    const x = count === 1 ? 0 : (i ? 1 : -1) * w * 0.24;
    box(g, linen, [Math.min(0.62, w * 0.7), 0.12, 0.38], [x, h + 0.02, -d / 2 + 0.3], 0.055);
  }
}

function roundedRect(w: number, d: number, r: number): [THREE.Shape, THREE.Path] {
  const trace = <T extends THREE.Path>(p: T, a: number, b: number, c: number): T => {
    p.moveTo(-a + c, -b);
    p.lineTo(a - c, -b);
    p.quadraticCurveTo(a, -b, a, -b + c);
    p.lineTo(a, b - c);
    p.quadraticCurveTo(a, b, a - c, b);
    p.lineTo(-a + c, b);
    p.quadraticCurveTo(-a, b, -a, b - c);
    p.lineTo(-a, -b + c);
    p.quadraticCurveTo(-a, -b, -a + c, -b);
    return p;
  };
  const rim = 0.07;
  return [trace(new THREE.Shape(), w / 2, d / 2, r), trace(new THREE.Path(), w / 2 - rim, d / 2 - rim, r)];
}

/** 縁と深さのある器。浴槽と洗面ボウルに使う。 */
function basin(g: THREE.Object3D, kit: Kit, w: number, h: number, d: number, y: number, water: boolean) {
  const white = kit.plain('#fbfbf9', 0.12);
  const [outer, hole] = roundedRect(w, d, Math.min(w, d) * 0.2);
  outer.holes.push(hole);
  const shell = add(g, new THREE.ExtrudeGeometry(outer, { depth: h, bevelEnabled: false, curveSegments: 10 }), white, [0, y, 0]);
  shell.rotation.x = -Math.PI / 2;
  box(g, white, [w - 0.12, 0.02, d - 0.12], [0, y + 0.02, 0]);
  if (water) box(g, kit.plain('#a9d3dd', 0.04, 0.1), [w - 0.14, 0.01, d - 0.14], [0, y + h * 0.7, 0]);
}

function bath(g: THREE.Object3D, kit: Kit, w: number, h: number, d: number) {
  basin(g, kit, w, h, d, 0, true);
}

function toilet(g: THREE.Object3D, kit: Kit, w: number, h: number, d: number) {
  const white = kit.plain('#fbfbf9', 0.14);
  const seat = Math.min(0.42, h * 0.55);
  box(g, white, [w * 0.6, seat - 0.04, d * 0.6], [0, 0, 0], 0.08);
  const bowl = cylinder(g, white, w * 0.48, w * 0.34, seat * 0.6, [0, seat * 0.4, d * 0.14]);
  bowl.scale.z = (d * 0.7) / (w * 0.96);
  const lid = cylinder(g, kit.plain('#f1f1ee', 0.25), w * 0.49, w * 0.49, 0.035, [0, seat, d * 0.14]);
  lid.scale.z = bowl.scale.z;
  box(g, white, [w * 0.94, Math.max(0.1, h - seat + 0.05), d * 0.24], [0, seat - 0.05, -d * 0.37], 0.03);
}

function washstand(g: THREE.Object3D, kit: Kit, w: number, h: number, d: number, color: string) {
  const top = Math.min(0.8, h * 0.6);
  box(g, kit.plain(color, 0.5), [w, top - 0.12, d - 0.03], [0, 0.06, -0.015]);
  doors(g, kit, color, w, 0.06, top - 0.13, d / 2 - 0.03, 'top');
  basin(g, kit, w, 0.1, d, top - 0.06, false);
  faucet(g, kit, 0, top + 0.03, -d * 0.34, 0.15);
  if (h > 1.3) {
    box(g, kit.plain('#eceae5', 0.5), [w, h - top - 0.25, 0.1], [0, top + 0.25, -d / 2 + 0.05]);
    box(g, kit.mirror(), [w - 0.04, h - top - 0.31, 0.008], [0, top + 0.28, -d / 2 + 0.104]);
  }
}
