import * as THREE from 'three';
import { add, cylinder, seeded, type Kit } from './kit';

/** 葉の集まり。中心と、横・縦・奥行きの半径。 */
interface Clump {
  at: [number, number, number];
  size: [number, number, number];
}

interface FoliageOptions {
  /** 1m²あたりの葉の数。 */
  density: number;
  leaf: number;
  seed: number;
  tones?: string[];
  /** 生け垣のように四角く刈り込む。 */
  square?: boolean;
}

const GREENS = ['#6f8f52', '#5d7d45', '#82a062', '#4f6f3d'];

/** 濃い芯の表面に小さな葉を散らし、近くで見ても塊に見えない植栽を作る。 */
export function foliage(g: THREE.Object3D, kit: Kit, clumps: Clump[], options: FoliageOptions) {
  const { density, leaf, seed, tones = GREENS, square = false } = options;
  const rand = seeded(seed);
  const spots: { p: THREE.Vector3; shade: number }[] = [];
  const core = kit.plain('#48623a', 1);
  for (const { at, size } of clumps) {
    const [a, b, c] = size;
    const geo = square ? new THREE.BoxGeometry(2, 2, 2) : new THREE.IcosahedronGeometry(1, 3);
    const inner = add(g, geo, core, at);
    const shrink = square ? 0.03 : Math.min(a, b, c) * 0.12;
    inner.scale.set(a - shrink, b - shrink, c - shrink);
    const area = square ? 8 * (a * b + b * c + a * c) : 4 * Math.PI * ((a * b + b * c + a * c) / 3);
    for (let i = 0; i < area * density; i += 1) {
      const n = new THREE.Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1);
      if (square) {
        const faces = [b * c, a * c, a * b];
        let pick = rand() * (faces[0] + faces[1] + faces[2]);
        const axis = faces.findIndex((f) => (pick -= f) <= 0);
        n.setComponent(Math.max(0, axis), rand() > 0.5 ? 1 : -1);
      } else {
        n.normalize().multiplyScalar(0.88 + rand() * 0.2);
      }
      spots.push({
        p: new THREE.Vector3(at[0] + n.x * a, at[1] + n.y * b, at[2] + n.z * c),
        shade: 0.82 + (n.y + 1) * 0.12 + rand() * 0.12,
      });
    }
  }
  const mesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), kit.plain('#ffffff', 0.9), spots.length);
  const pose = new THREE.Object3D();
  const color = new THREE.Color();
  spots.forEach(({ p, shade }, i) => {
    pose.position.copy(p);
    pose.rotation.set(rand() * 6.3, rand() * 6.3, rand() * 6.3);
    const s = leaf * (0.7 + rand() * 0.6);
    pose.scale.set(s, s * 0.14, s * 0.6);
    pose.updateMatrix();
    mesh.setMatrixAt(i, pose.matrix);
    mesh.setColorAt(i, color.set(tones[Math.floor(rand() * tones.length)]).multiplyScalar(shade));
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  g.add(mesh);
}

export function tree(g: THREE.Object3D, kit: Kit, x: number, z: number, size: number, seed: number) {
  const rand = seeded(seed);
  const bark = kit.plain('#7a6552', 0.95);
  // 株立ちの幹
  for (let i = 0; i < 3; i += 1) {
    const stem = cylinder(g, bark, 0.025 * size, 0.055 * size, 2.7 * size, [x, 0, z]);
    stem.rotation.set((rand() - 0.5) * 0.3, 0, (rand() - 0.5) * 0.3);
  }
  const clumps: Clump[] = [];
  for (let i = 0; i < 11; i += 1) {
    const a = i * 2.4;
    const h = i / 10;
    const reach = (0.75 - Math.abs(h - 0.35) * 0.65) * size;
    const r = (0.42 + rand() * 0.2) * size;
    clumps.push({
      at: [x + Math.cos(a) * reach, (1.75 + h * 1.75) * size, z + Math.sin(a) * reach],
      size: [r, r * 0.72, r],
    });
  }
  foliage(g, kit, clumps, { density: 85 / size, leaf: 0.085 * size, seed });
}
