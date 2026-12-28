import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/** 表示中の3Dの中身。寸法はメートル、上方向はY。 */
export interface Content {
  group: THREE.Group;
  /** 影を計算する範囲。 */
  center: THREE.Vector3;
  radius: number;
  setting: 'studio' | 'outdoor';
  cutaways: Cutaway[];
}

/** カメラ側に来たとき、視界を遮らないよう低く切る外周壁。 */
export interface Cutaway {
  full: THREE.Group;
  stub: THREE.Group;
  middle: THREE.Vector3;
  outward: THREE.Vector3;
  wallId: string;
  /** 壁と一緒に隠す取り付け物。 */
  attached: THREE.Object3D[];
}

type Vec3 = [number, number, number];

/** 毎回同じ模様になる乱数。現況と改修案で素材の見え方を変えない。 */
export function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const shade = (hex: string, amount: number) =>
  new THREE.Color(hex).offsetHSL(0, 0, amount).getStyle();

/** 素材と画像を作り、画面を閉じるまで使い回す。 */
export class Kit {
  private readonly materials = new Map<string, THREE.Material>();
  private readonly textures: THREE.Texture[] = [];

  constructor(private readonly anisotropy: number) {}

  private cached<T extends THREE.Material>(key: string, make: () => T): T {
    const found = this.materials.get(key);
    if (found) return found as T;
    const made = make();
    this.materials.set(key, made);
    return made;
  }

  /** 実寸（メートル）で繰り返す画像を作る。 */
  private paint(
    size: [number, number],
    meters: [number, number],
    draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
    isColor = true
  ): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = size;
    const ctx = canvas.getContext('2d');
    if (ctx) draw(ctx, size[0], size[1]);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1 / meters[0], 1 / meters[1]);
    tex.anisotropy = this.anisotropy;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    this.textures.push(tex);
    return tex;
  }

  plain(color: string, roughness = 0.7, metalness = 0): THREE.MeshStandardMaterial {
    return this.cached(`plain:${color}:${roughness}:${metalness}`, () =>
      new THREE.MeshStandardMaterial({ color, roughness, metalness })
    );
  }

  /** 幅150mmの板を、継ぎ目をずらして張った床。 */
  wood(color: string): THREE.MeshStandardMaterial {
    return this.cached(`wood:${color}`, () => {
      const rows = 8;
      const layout = (ctx: CanvasRenderingContext2D, w: number, h: number, colored: boolean) => {
        const rand = seeded(11);
        const rowH = h / rows;
        for (let r = 0; r < rows; r += 1) {
          const joint = Math.floor(rand() * w);
          for (const [x0, x1] of [[joint - w, joint - w / 2], [joint - w / 2, joint], [joint, joint + w / 2], [joint + w / 2, joint + w]]) {
            // 画像の左右をまたぐ板は、同じ色で描いて継ぎ目を出さない。
            const plank = seeded(r * 100 + (((x0 % w) + w) % w) + 1);
            ctx.save();
            ctx.beginPath();
            ctx.rect(x0, r * rowH, x1 - x0, rowH);
            ctx.clip();
            ctx.fillStyle = colored ? shade(color, (plank() - 0.5) * 0.07) : '#ffffff';
            ctx.fillRect(x0, r * rowH, x1 - x0, rowH);
            if (colored) {
              for (let i = 0; i < 46; i += 1) {
                const y = r * rowH + plank() * rowH;
                const bend = (plank() - 0.5) * 10;
                ctx.strokeStyle = plank() > 0.35
                  ? `rgba(74,46,22,${0.03 + plank() * 0.09})`
                  : `rgba(255,244,222,${0.04 + plank() * 0.08})`;
                ctx.lineWidth = 0.6 + plank() * 2;
                ctx.beginPath();
                ctx.moveTo(x0, y);
                ctx.bezierCurveTo(x0 + (x1 - x0) * 0.3, y + bend, x0 + (x1 - x0) * 0.7, y - bend, x1, y);
                ctx.stroke();
              }
            }
            ctx.strokeStyle = colored ? 'rgba(48,30,14,0.42)' : '#000000';
            ctx.lineWidth = colored ? 2 : 4;
            ctx.strokeRect(x0, r * rowH, x1 - x0, rowH);
            ctx.restore();
          }
        }
      };
      return new THREE.MeshStandardMaterial({
        map: this.paint([2048, 1024], [2.4, 1.2], (c, w, h) => layout(c, w, h, true)),
        bumpMap: this.paint([1024, 512], [2.4, 1.2], (c, w, h) => layout(c, w, h, false), false),
        bumpScale: 0.6,
        roughness: 0.46,
      });
    });
  }

  /** 家具や建具に使う、継ぎ目のない木目。 */
  timber(color: string): THREE.MeshStandardMaterial {
    return this.cached(`timber:${color}`, () => {
      const map = this.paint([1024, 1024], [1.6, 1.6], (ctx, w, h) => {
        const rand = seeded(17);
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 420; i += 1) {
          const y = rand() * h;
          const bend = Math.sin(i) * 14;
          ctx.strokeStyle = rand() > 0.4 ? `rgba(74,46,22,${0.02 + rand() * 0.07})` : `rgba(255,244,222,${0.03 + rand() * 0.07})`;
          ctx.lineWidth = 0.6 + rand() * 3.4;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.bezierCurveTo(w * 0.33, y + bend, w * 0.67, y - bend, w, y);
          ctx.stroke();
        }
      });
      return new THREE.MeshStandardMaterial({ map, roughness: 0.5 });
    });
  }

  /** 細かな凹凸のある塗り壁・クロス。 */
  plaster(color: string): THREE.MeshStandardMaterial {
    return this.cached(`plaster:${color}`, () => {
      const bumpMap = this.paint([512, 512], [0.6, 0.6], (ctx, w, h) => {
        const rand = seeded(29);
        ctx.fillStyle = '#808080';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 12000; i += 1) {
          ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.10)';
          ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 4, 1 + rand() * 2);
        }
      }, false);
      return new THREE.MeshStandardMaterial({ color, bumpMap, bumpScale: 0.25, roughness: 0.95 });
    });
  }

  /** 光を通すレースのカーテン。 */
  sheer(): THREE.MeshStandardMaterial {
    return this.cached('sheer', () => new THREE.MeshStandardMaterial({
      color: '#fbf9f4', roughness: 1, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false,
    }));
  }

  /** 床からの照り返しを受けた天井。 */
  ceiling(): THREE.MeshStandardMaterial {
    return this.cached('ceiling', () => new THREE.MeshStandardMaterial({
      color: '#fbf9f5', emissive: '#f6f1e8', emissiveIntensity: 0.28, roughness: 1,
    }));
  }

  glow(): THREE.MeshBasicMaterial {
    return this.cached('glow', () => new THREE.MeshBasicMaterial({ color: '#fff6e2' }));
  }

  asphalt(): THREE.MeshStandardMaterial {
    return this.cached('asphalt', () => {
      const map = this.paint([512, 512], [2, 2], (ctx, w, h) => {
        const rand = seeded(59);
        ctx.fillStyle = '#8b8c8c';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 14000; i += 1) {
          ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(20,20,20,0.12)';
          ctx.fillRect(rand() * w, rand() * h, 2, 2);
        }
      });
      return new THREE.MeshStandardMaterial({ map, roughness: 0.95 });
    });
  }

  /** 600mm角のタイル。 */
  tile(color: string): THREE.MeshStandardMaterial {
    return this.cached(`tile:${color}`, () => {
      const map = this.paint([1024, 1024], [1.2, 1.2], (ctx, w, h) => {
        const rand = seeded(23);
        for (let i = 0; i < 4; i += 1) {
          const x = (i % 2) * (w / 2);
          const y = Math.floor(i / 2) * (h / 2);
          ctx.fillStyle = shade(color, (rand() - 0.5) * 0.03);
          ctx.fillRect(x, y, w / 2, h / 2);
          for (let k = 0; k < 900; k += 1) {
            ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(60,66,72,0.06)';
            const s = 1 + rand() * 5;
            ctx.fillRect(x + rand() * (w / 2 - s), y + rand() * (h / 2 - s), s, s * 0.7);
          }
          ctx.strokeStyle = 'rgba(96,100,104,0.55)';
          ctx.lineWidth = 5;
          ctx.strokeRect(x, y, w / 2, h / 2);
        }
      });
      return new THREE.MeshStandardMaterial({ map, roughness: 0.34 });
    });
  }

  /** 横張りの外壁材。 */
  siding(color: string): THREE.MeshStandardMaterial {
    return this.cached(`siding:${color}`, () => {
      const map = this.paint([512, 512], [1.82, 0.91], (ctx, w, h) => {
        const rand = seeded(37);
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 5200; i += 1) {
          ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(40,40,40,0.045)';
          ctx.fillRect(rand() * w, rand() * h, 2 + rand() * 5, 1 + rand());
        }
        for (let y = 0; y < h; y += h / 4) {
          ctx.fillStyle = 'rgba(30,30,30,0.30)';
          ctx.fillRect(0, y, w, 3);
          ctx.fillStyle = 'rgba(255,255,255,0.35)';
          ctx.fillRect(0, y + 3, w, 2);
        }
      });
      return new THREE.MeshStandardMaterial({ map, roughness: 0.86 });
    });
  }

  /** スレート屋根。 */
  slate(color: string): THREE.MeshStandardMaterial {
    return this.cached(`slate:${color}`, () => {
      const map = this.paint([1024, 1024], [1.82, 1.82], (ctx, w, h) => {
        const rand = seeded(41);
        const rows = 10;
        for (let r = 0; r < rows; r += 1) {
          for (let c = -1; c < 6; c += 1) {
            const x = (c + (r % 2) / 2) * (w / 6);
            // 半分ずらした段は左右の端で同じ板になるため、色もそろえる。
            const tone = seeded(r * 10 + ((c + 6) % 6))();
            ctx.fillStyle = shade(color, (tone - 0.5) * 0.05);
            ctx.fillRect(x, (r * h) / rows, w / 6, h / rows);
            ctx.fillStyle = 'rgba(0,0,0,0.28)';
            ctx.fillRect(x, (r * h) / rows, 2, h / rows);
          }
          ctx.fillStyle = 'rgba(0,0,0,0.45)';
          ctx.fillRect(0, (r * h) / rows, w, 5);
        }
        for (let i = 0; i < 5000; i += 1) {
          ctx.fillStyle = `rgba(255,255,255,${rand() * 0.05})`;
          ctx.fillRect(rand() * w, rand() * h, 2, 2);
        }
      });
      return new THREE.MeshStandardMaterial({ map, roughness: 0.82, side: THREE.DoubleSide });
    });
  }

  grass(): THREE.MeshStandardMaterial {
    return this.cached('grass', () => {
      const map = this.paint([1024, 1024], [3.4, 3.4], (ctx, w, h) => {
        const rand = seeded(53);
        ctx.fillStyle = '#8a9d68';
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 42000; i += 1) {
          ctx.fillStyle = `hsla(${72 + rand() * 26}, ${20 + rand() * 16}%, ${36 + rand() * 26}%, 0.5)`;
          ctx.fillRect(rand() * w, rand() * h, 1.5, 2 + rand() * 5);
        }
      });
      return new THREE.MeshStandardMaterial({ map, roughness: 1 });
    });
  }

  paving(): THREE.MeshStandardMaterial {
    return this.tile('#C9C4BA');
  }

  glass(): THREE.MeshStandardMaterial {
    return this.cached('glass', () =>
      new THREE.MeshStandardMaterial({
        color: '#d6e7ec', roughness: 0.04, transparent: true, opacity: 0.2, depthWrite: false,
        envMapIntensity: 1.8,
      })
    );
  }

  mirror(): THREE.MeshStandardMaterial {
    return this.plain('#dfe7ea', 0.04, 0.95);
  }

  /** 外から見た昼間の窓。室内のカーテンがうっすら見える。 */
  houseWindow(): THREE.MeshStandardMaterial {
    return this.cached('house-window', () => {
      const map = this.paint([256, 256], [1, 1], (ctx, w, h) => {
        const back = ctx.createLinearGradient(0, 0, 0, h);
        back.addColorStop(0, '#6f8795');
        back.addColorStop(1, '#34424c');
        ctx.fillStyle = back;
        ctx.fillRect(0, 0, w, h);
        for (const x of [0, w * 0.8]) {
          for (let i = 0; i < 8; i += 1) {
            ctx.fillStyle = i % 2 ? 'rgba(236,234,226,0.62)' : 'rgba(206,204,196,0.62)';
            ctx.fillRect(x + (i * w * 0.2) / 8, 0, (w * 0.2) / 8 + 1, h);
          }
        }
      });
      return new THREE.MeshStandardMaterial({ map, roughness: 0.06, metalness: 0.25, envMapIntensity: 1.5 });
    });
  }

  solarCells(): THREE.MeshStandardMaterial {
    return this.cached('solar', () => {
      const map = this.paint([1024, 620], [1, 1], (ctx, w, h) => {
        ctx.fillStyle = '#0b1526';
        ctx.fillRect(0, 0, w, h);
        const cols = 12;
        const rows = 6;
        for (let c = 0; c < cols; c += 1) {
          for (let r = 0; r < rows; r += 1) {
            const x = (c * w) / cols;
            const y = (r * h) / rows;
            const cell = ctx.createLinearGradient(x, y, x + w / cols, y + h / rows);
            cell.addColorStop(0, '#1d3354');
            cell.addColorStop(1, '#13233d');
            ctx.fillStyle = cell;
            ctx.fillRect(x + 2, y + 2, w / cols - 4, h / rows - 4);
            ctx.fillStyle = 'rgba(190,205,222,0.28)';
            for (let k = 1; k < 4; k += 1) ctx.fillRect(x + 2, y + (k * h) / rows / 4, w / cols - 4, 1);
          }
        }
        ctx.fillStyle = 'rgba(190,205,222,0.4)';
        ctx.fillRect(w / 2 - 2, 0, 4, h);
      });
      return new THREE.MeshStandardMaterial({ map, roughness: 0.12, metalness: 0.35, envMapIntensity: 1.3 });
    });
  }

  /** 影だけを受ける地面。背景と境目なくなじむ。 */
  shadowGround(): THREE.ShadowMaterial {
    return this.cached('shadow-ground', () => new THREE.ShadowMaterial({ color: '#3b342c', opacity: 0.2 }));
  }

  dispose() {
    this.materials.forEach((m) => m.dispose());
    this.textures.forEach((t) => t.dispose());
  }
}

/** 直方体。画像が実寸で並ぶよう、面の大きさをUVに反映する。posのyは底面。 */
export function box(
  parent: THREE.Object3D,
  material: THREE.Material,
  [w, h, d]: Vec3,
  [x, y, z]: Vec3,
  radius = 0
): THREE.Mesh {
  let geo: THREE.BufferGeometry;
  if (radius > 0) {
    geo = new RoundedBoxGeometry(w, h, d, 3, Math.min(radius, Math.min(w, h, d) * 0.49));
  } else {
    geo = new THREE.BoxGeometry(w, h, d);
    const uv = geo.getAttribute('uv');
    const faces: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let i = 0; i < uv.count; i += 1) {
      const [u, v] = faces[Math.floor(i / 4)];
      uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v);
    }
  }
  return add(parent, geo, material, [x, y + h / 2, z]);
}

/** 円柱。posのyは底面。 */
export function cylinder(
  parent: THREE.Object3D,
  material: THREE.Material,
  top: number,
  bottom: number,
  h: number,
  [x, y, z]: Vec3
): THREE.Mesh {
  return add(parent, new THREE.CylinderGeometry(top, bottom, h, 28), material, [x, y + h / 2, z]);
}

/** 数ミリの薄い部材。画素より細かい陰影計算でノイズが出るため、その対象から外す。 */
export function thin<T extends THREE.Object3D>(object: T): T {
  object.userData.skipAo = true;
  return object;
}

export function add(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  [x, y, z]: Vec3
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  // ガラスと地面の影板は、日差しを遮らない。
  mesh.castShadow = !material.transparent;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
