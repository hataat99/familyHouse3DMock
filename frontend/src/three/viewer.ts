import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import type { CameraSnapshot, Selection } from '../types/model';
import { Kit, type Content, type Cutaway } from './kit';

interface Tween {
  start: number;
  from: { position: THREE.Vector3; target: THREE.Vector3; fov: number };
  to: { position: THREE.Vector3; target: THREE.Vector3; fov: number };
}

const TWEEN_MS = 700;
/** 空と地面の境目。霧の色とそろえて、遠くをなじませる。 */
const HORIZON = '#e9ebe8';

/** 上から下へ色が変わる全方位の背景。 */
function gradientSky(stops: [number, string][]): THREE.DataTexture {
  // 8bitの画像では縞が出るため、小数のまま持つ。
  const [w, h] = [1024, 512];
  const data = new Uint16Array(w * h * 4);
  const colors = stops.map(([at, color]) => ({ at, color: new THREE.Color(color) }));
  const mixed = new THREE.Color();
  for (let row = 0; row < h; row += 1) {
    const at = 1 - row / (h - 1);
    const next = Math.max(1, colors.findIndex((c) => c.at >= at));
    const [a, b] = [colors[next - 1], colors[next]];
    mixed.lerpColors(a.color, b.color, THREE.MathUtils.clamp((at - a.at) / (b.at - a.at), 0, 1));
    const pixel = [mixed.r, mixed.g, mixed.b, 1].map((v) => THREE.DataUtils.toHalfFloat(v));
    for (let x = 0; x < w; x += 1) data.set(pixel, (row * w + x) * 4);
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.needsUpdate = true;
  return tex;
}

/** 描画、光、影、カメラ操作をまとめる。Reactには依存しない。 */
export class Viewer {
  readonly kit: Kit;
  onSelect: (selection: Selection) => void = () => undefined;
  /** 端末の負荷などで描画が途切れ、復帰したとき。画面を作り直す必要がある。 */
  onRestored: () => void = () => undefined;
  onCameraChange: (snapshot: CameraSnapshot) => void = () => undefined;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(42, 1, 0.15, 220);
  private readonly controls: OrbitControls;
  private readonly composer: EffectComposer;
  private readonly ao: GTAOPass;
  private readonly sun = new THREE.DirectionalLight('#fff3df', 2.6);
  private readonly sky = new THREE.HemisphereLight('#ffffff', '#d9c4a6', 0.5);
  /** 影の側にも面の向きによる明暗を付ける、影を落とさない光。 */
  private readonly fill = new THREE.DirectionalLight('#e9f0fa', 0.6);
  private readonly backgrounds: Record<Content['setting'], THREE.Texture>;
  private readonly environments: Record<Content['setting'], THREE.WebGLRenderTarget>;
  private readonly outline = new THREE.Box3Helper(new THREE.Box3(), '#1d7fe0');
  private readonly observer: ResizeObserver;

  private content: Content | null = null;
  private selection: Selection = null;
  private hiddenWalls: Cutaway[] = [];
  private thinParts: THREE.Object3D[] = [];
  private tween: Tween | null = null;
  private placed = false;
  private fov = 42;
  private raf = 0;
  private dirty = true;
  private lastMove = 0;
  private readonly lastPosition = new THREE.Vector3();
  private lastFrame = 0;
  private frameTime = 16;
  /** 動かしている間だけ陰影の計算を省く。描画が重い端末で有効になる。 */
  private light = false;
  private refine = false;
  private down: [number, number] = [0, 0];

  constructor(private readonly host: HTMLElement) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.toneMapping = THREE.NeutralToneMapping;
    host.appendChild(renderer.domElement);
    this.renderer = renderer;
    this.kit = new Kit(Math.min(8, renderer.capabilities.getMaxAnisotropy()));

    this.backgrounds = {
      studio: gradientSky([[0, '#f6f4f0'], [0.5, '#f0ede7'], [1, '#e6e1d8']]),
      outdoor: gradientSky([[0, '#86aed0'], [0.3, '#b7d0e2'], [0.46, '#dfe9ec'], [0.5, HORIZON], [1, HORIZON]]),
    };
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    this.environments = {
      studio: pmrem.fromScene(room, 0.04),
      outdoor: pmrem.fromEquirectangular(this.backgrounds.outdoor),
    };
    room.dispose();
    pmrem.dispose();

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(3072, 3072);
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.normalBias = 0.025;
    this.sun.shadow.radius = 4;
    this.outline.visible = false;
    this.scene.add(this.sun, this.sun.target, this.fill, this.fill.target, this.sky, this.outline);

    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.addEventListener('change', this.moved);
    this.controls.addEventListener('start', this.stopTween);
    this.controls.addEventListener('end', this.emitCamera);

    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.ao = new GTAOPass(this.scene, this.camera, 1, 1);
    this.ao.blendIntensity = 0.9;
    this.ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
    // 切り取った壁は影だけを落とす。すき間の陰影計算からも外す。
    const hideForAo = this.ao.overrideVisibility.bind(this.ao);
    this.ao.overrideVisibility = () => {
      hideForAo();
      for (const wall of this.hiddenWalls) wall.full.visible = false;
      for (const o of this.thinParts) o.visible = false;
    };
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(this.ao);
    this.composer.addPass(new OutputPass());

    renderer.domElement.addEventListener('pointerdown', this.pointerDown);
    renderer.domElement.addEventListener('pointerup', this.pointerUp);
    renderer.domElement.addEventListener('webglcontextrestored', this.restored);
    this.observer = new ResizeObserver(this.resize);
    this.observer.observe(host);
    this.resize();
    this.raf = requestAnimationFrame(this.tick);
  }

  setContent(content: Content) {
    this.clearContent();
    this.content = content;
    content.group.traverse((o) => {
      if (o.userData.skipAo) this.thinParts.push(o);
    });
    this.scene.add(content.group);

    const outdoor = content.setting === 'outdoor';
    this.scene.background = this.backgrounds[content.setting];
    this.scene.environment = this.environments[content.setting].texture;
    this.scene.environmentIntensity = outdoor ? 0.7 : 0.55;
    this.scene.fog = outdoor ? new THREE.Fog(HORIZON, 34, 78) : null;
    this.sun.intensity = outdoor ? 3 : 1.85;
    this.sky.intensity = outdoor ? 0.45 : 0.7;
    this.fill.intensity = outdoor ? 0.25 : 0.55;
    this.ao.updateGtaoMaterial({
      radius: outdoor ? 0.9 : 0.45, distanceExponent: 1.4, thickness: outdoor ? 0.6 : 0.3, scale: 1.25, samples: 24,
    });

    // 日差しは南西の上から。窓の光が床に落ち、面ごとの明暗で奥行きが出る。
    const direction = outdoor ? new THREE.Vector3(-0.42, 0.72, 0.62) : new THREE.Vector3(-0.45, 1.05, 0.62);
    this.sun.position.copy(content.center).addScaledVector(direction.normalize(), content.radius * 3);
    this.sun.target.position.copy(content.center);
    this.fill.position.copy(content.center).add(new THREE.Vector3(0.75, 0.55, 0.5).multiplyScalar(content.radius));
    this.fill.target.position.copy(content.center);
    const shadow = this.sun.shadow.camera;
    shadow.left = shadow.bottom = -content.radius;
    shadow.right = shadow.top = content.radius;
    shadow.near = content.radius;
    shadow.far = content.radius * 5;
    shadow.updateProjectionMatrix();
    this.controls.minDistance = outdoor ? 6 : 1.5;
    this.controls.maxDistance = outdoor ? 36 : 30;

    this.renderer.shadowMap.needsUpdate = true;
    this.updateOutline();
    this.dirty = true;
  }

  setSelection(selection: Selection) {
    this.selection = selection;
    this.updateOutline();
    this.dirty = true;
  }

  setCamera(snapshot: CameraSnapshot) {
    const to = {
      position: new THREE.Vector3(...snapshot.position),
      target: new THREE.Vector3(...snapshot.target),
      fov: snapshot.fov,
    };
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!this.placed || still) {
      this.placed = true;
      this.tween = null;
      this.applyCamera(to.position, to.target, to.fov);
      return;
    }
    this.tween = {
      start: performance.now(),
      from: { position: this.camera.position.clone(), target: this.controls.target.clone(), fov: this.fov },
      to,
    };
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.observer.disconnect();
    this.renderer.domElement.removeEventListener('pointerdown', this.pointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.pointerUp);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.restored);
    this.controls.dispose();
    this.clearContent();
    this.outline.geometry.dispose();
    (this.outline.material as THREE.Material).dispose();
    this.kit.dispose();
    Object.values(this.backgrounds).forEach((t) => t.dispose());
    Object.values(this.environments).forEach((t) => t.dispose());
    this.composer.passes.forEach((p) => p.dispose());
    this.composer.dispose();
    this.sun.shadow.map?.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private clearContent() {
    if (!this.content) return;
    this.scene.remove(this.content.group);
    this.content.group.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) o.dispose();
      if (o instanceof THREE.Mesh) (o.geometry as THREE.BufferGeometry).dispose();
    });
    this.content = null;
    this.hiddenWalls = [];
    this.thinParts = [];
  }

  private applyCamera(position: THREE.Vector3, target: THREE.Vector3, fov: number) {
    this.camera.position.copy(position);
    this.fov = fov;
    this.fitLens();
    this.controls.target.copy(target);
    this.controls.update();
    this.dirty = true;
  }

  /** 縦長の画面でも左右が切れないよう、画角を広げる。保存する視点の値は変えない。 */
  private fitLens() {
    const half = Math.tan(THREE.MathUtils.degToRad(this.fov / 2));
    const widen = Math.max(1, 1.3 / this.camera.aspect);
    this.camera.fov = Math.min(75, THREE.MathUtils.radToDeg(2 * Math.atan(half * widen)));
    this.camera.updateProjectionMatrix();
  }

  private readonly moved = () => {
    // 慣性の終わりぎわのわずかな動きは、止まったものとして陰影を戻す。
    const distance = this.camera.position.distanceTo(this.controls.target);
    if (this.camera.position.distanceTo(this.lastPosition) > distance * 0.002) this.lastMove = performance.now();
    this.lastPosition.copy(this.camera.position);
    this.dirty = true;
  };

  private readonly stopTween = () => {
    this.tween = null;
  };

  private readonly emitCamera = () => {
    const round = (v: THREE.Vector3): [number, number, number] => [
      Number(v.x.toFixed(2)), Number(v.y.toFixed(2)), Number(v.z.toFixed(2)),
    ];
    this.onCameraChange({
      position: round(this.camera.position),
      target: round(this.controls.target),
      fov: Math.round(this.fov),
    });
  };

  private readonly resize = () => {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.camera.aspect = w / h;
    this.fitLens();
    // 高精細な大画面でも重くならないよう、描く画素の総数を抑える。
    const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.max(1, Math.sqrt(3_600_000 / (w * h))));
    this.renderer.setPixelRatio(ratio);
    this.composer.setPixelRatio(ratio);
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.dirty = true;
  };

  private readonly restored = () => this.onRestored();

  private readonly pointerDown = (e: PointerEvent) => {
    this.down = [e.clientX, e.clientY];
  };

  private readonly pointerUp = (e: PointerEvent) => {
    if (!this.content || Math.hypot(e.clientX - this.down[0], e.clientY - this.down[1]) > 6) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(pointer, this.camera);
    const cut = new Set<THREE.Object3D>(this.hiddenWalls.map((w) => w.full));
    for (const hit of ray.intersectObject(this.content.group, true)) {
      let selection: Selection = null;
      let shown = true;
      for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) {
        if (!o.visible || cut.has(o)) shown = false;
        selection ??= (o.userData.selection as Selection | undefined) ?? null;
      }
      if (shown && selection) {
        this.onSelect(selection);
        return;
      }
    }
    this.onSelect(null);
  };

  private updateOutline() {
    const bounds = new THREE.Box3();
    const wanted = this.selection;
    if (wanted && this.content) {
      this.content.group.updateMatrixWorld(true);
      this.content.group.traverse((o) => {
        const s = o.userData.selection as Selection | undefined;
        if (s && s.kind === wanted.kind && s.id === wanted.id) bounds.expandByObject(o);
      });
    }
    this.outline.visible = !bounds.isEmpty();
    if (this.outline.visible) this.outline.box.copy(bounds).expandByScalar(0.015);
  }

  /** カメラの手前にある外周壁を低く切る。影は元の高さのまま落とす。 */
  private updateCutaways() {
    if (!this.content) return;
    const toCamera = new THREE.Vector3();
    this.hiddenWalls = this.content.cutaways.filter((wall) => {
      const cut = toCamera.copy(this.camera.position).sub(wall.middle).dot(wall.outward) > 0.1;
      if (wall.stub.visible !== cut) {
        wall.stub.visible = cut;
        for (const o of wall.attached) o.visible = !cut;
        wall.full.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const mesh = o as THREE.Mesh;
          mesh.userData.shownMaterial ??= mesh.material;
          mesh.material = cut ? this.ghost(mesh) : (mesh.userData.shownMaterial as THREE.Material);
        });
      }
      return cut;
    });
  }

  private readonly ghostMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

  private ghost(_mesh: THREE.Mesh): THREE.Material {
    return this.ghostMaterial;
  }

  private readonly tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick);
    if (this.tween) {
      const { start, from, to } = this.tween;
      const t = Math.min(1, Math.max(0, (now - start) / TWEEN_MS));
      const eased = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      if (t === 1) this.tween = null;
      this.applyCamera(
        from.position.clone().lerp(to.position, eased),
        from.target.clone().lerp(to.target, eased),
        from.fov + (to.fov - from.fov) * eased
      );
    }
    this.controls.update();

    const moving = now - this.lastMove < 140;
    if (moving && this.lastFrame > 0) {
      this.frameTime += (Math.min(200, now - this.lastFrame) - this.frameTime) * 0.12;
      if (this.frameTime > 42) this.light = true;
    }
    this.lastFrame = moving ? now : 0;

    if (!this.content || (!this.dirty && !(this.refine && !moving))) return;
    this.dirty = false;
    this.updateCutaways();
    if (this.light && moving) {
      this.renderer.render(this.scene, this.camera);
      this.refine = true;
    } else {
      this.composer.render();
      this.refine = false;
    }
  };
}
