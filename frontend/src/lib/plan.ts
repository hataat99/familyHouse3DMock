import type {
  BuildingModel,
  CameraSnapshot,
  Diagnosis,
  FixtureCategory,
  PlanOp,
  Project,
  Revision,
} from '../types/model';

export const FIXTURE_PRESETS: Record<
  FixtureCategory,
  { label: string; width: number; depth: number; height: number; color: string }
> = {
  kitchen: { label: 'キッチン', width: 2550, depth: 650, height: 850, color: '#F8FAFC' },
  counter: { label: 'カウンター', width: 1500, depth: 500, height: 900, color: '#D4B48C' },
  storage: { label: '収納', width: 1200, depth: 450, height: 2000, color: '#E2E8F0' },
  table: { label: 'テーブル', width: 1500, depth: 850, height: 720, color: '#B08968' },
  chair: { label: '椅子', width: 450, depth: 450, height: 820, color: '#8C6A4E' },
  appliance: { label: '家電', width: 650, depth: 650, height: 1800, color: '#CBD5E1' },
  sofa: { label: 'ソファ', width: 1800, depth: 850, height: 750, color: '#A8B5A2' },
  bed: { label: 'ベッド', width: 1000, depth: 2000, height: 450, color: '#D6CFC4' },
  bath: { label: '浴槽', width: 1600, depth: 750, height: 550, color: '#BFDDE8' },
  toilet: { label: 'トイレ', width: 400, depth: 700, height: 800, color: '#F1F5F9' },
  washstand: { label: '洗面台', width: 750, depth: 500, height: 1900, color: '#D5E3EA' },
};

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function newOp(type: PlanOp['type'], values: Partial<PlanOp>): PlanOp {
  return {
    id: newId('op'),
    type,
    targetId: '',
    materialId: '',
    category: '',
    name: '',
    x: 0,
    y: 0,
    width: 0,
    depth: 0,
    height: 0,
    reason: '',
    briefItemIds: [],
    ...values,
  };
}

export const addedFixtureId = (op: PlanOp) => `added-${op.id}`;

/** 現況に変更を順に適用して改修案を作る。現況のデータは変更しない。 */
export function applyOps(existing: BuildingModel, ops: PlanOp[]): BuildingModel {
  const m = structuredClone(existing);
  for (const op of ops) {
    switch (op.type) {
      case 'remove_wall':
        m.walls = m.walls.filter((w) => w.id !== op.targetId);
        m.openings = m.openings.filter((o) => o.wallId !== op.targetId);
        break;
      case 'set_floor':
        for (const r of m.rooms) if (r.id === op.targetId) r.floorMaterialId = op.materialId;
        break;
      case 'remove_fixture':
        m.fixtures = m.fixtures.filter((f) => f.id !== op.targetId);
        break;
      case 'move_fixture':
        for (const f of m.fixtures) {
          if (f.id === op.targetId) {
            f.x = op.x;
            f.y = op.y;
          }
        }
        break;
      case 'add_fixture':
        if (op.category) {
          m.fixtures.push({
            id: addedFixtureId(op),
            name: op.name,
            category: op.category,
            x: op.x,
            y: op.y,
            width: op.width,
            depth: op.depth,
            height: op.height,
            color: FIXTURE_PRESETS[op.category].color,
          });
        }
        break;
    }
  }
  return m;
}

export function describeOp(op: PlanOp, existing: BuildingModel): string {
  const fixture = existing.fixtures.find((f) => f.id === op.targetId)?.name ?? '設備';
  switch (op.type) {
    case 'remove_wall':
      return `${existing.walls.find((w) => w.id === op.targetId)?.label ?? '壁'}を撤去`;
    case 'set_floor': {
      const room = existing.rooms.find((r) => r.id === op.targetId)?.name ?? '部屋';
      const mat = existing.materials.find((x) => x.id === op.materialId)?.name ?? '別の床材';
      return `${room}の床を${mat}に変更`;
    }
    case 'add_fixture':
      return `${op.name}を追加`;
    case 'remove_fixture':
      return `${fixture}を撤去`;
    case 'move_fixture':
      return `${fixture}を移動`;
  }
}

export function findRevision(project: Project, id: string): Revision | null {
  return project.revisions.find((r) => id !== '' && r.id === id) ?? null;
}

/** 最新の改修案と要望に対応する診断だけを返す。古い診断は使わない。 */
export function currentDiagnosis(project: Project): Diagnosis | null {
  const d = [...project.diagnoses]
    .reverse()
    .find((x) => x.revisionId === project.latestProposalRevisionId);
  return d && d.briefVersion === project.brief.version ? d : null;
}

/** 間取りの大きさに合わせた斜め上からの視点。 */
export function overviewCamera(model: BuildingModel): CameraSnapshot {
  const xs = model.floor.outline.map((p) => p[0]);
  const ys = model.floor.outline.map((p) => p[1]);
  const w = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...ys) - Math.min(...ys);
  const cx = (Math.min(...xs) + w / 2) / 1000;
  const cz = -(Math.min(...ys) + h / 2) / 1000;
  const scale = Math.min(2.3, Math.max(0.6, w / 6370, h / 4550));
  return {
    position: [cx + 5.4 * scale, 0.8 + 5.4 * scale, cz + 6.9 * scale],
    target: [cx, 0.8, cz],
    fov: 42,
  };
}
