export type Point2D = [number, number];

export type DimensionSource = 'measured' | 'drawing' | 'assumed';

export interface Floor {
  id: string;
  name: string;
  elevation: number;
  ceilingHeight: number;
  outline: Point2D[];
}

export interface Room {
  id: string;
  name: string;
  polygon: Point2D[];
  floorMaterialId: string;
  wallMaterialId: string;
  dimensionSource?: DimensionSource;
  confirmed?: boolean;
}

export interface Wall {
  id: string;
  label: string;
  start: Point2D;
  end: Point2D;
  thickness: number;
  height: number;
  exterior: boolean;
  dimensionSource?: DimensionSource;
  confirmed?: boolean;
  note?: string;
}

export interface Opening {
  id: string;
  label: string;
  wallId: string;
  type: 'window' | 'door';
  offset: number;
  width: number;
  height: number;
  sillHeight: number;
}

export type FixtureCategory =
  | 'kitchen'
  | 'counter'
  | 'table'
  | 'chair'
  | 'appliance'
  | 'storage'
  | 'sofa'
  | 'bed'
  | 'bath'
  | 'toilet'
  | 'washstand';

export interface Fixture {
  id: string;
  name: string;
  category: FixtureCategory;
  x: number;
  y: number;
  width: number;
  depth: number;
  height: number;
  color: string;
}

export interface Material {
  id: string;
  name: string;
  category: 'floor' | 'wall';
  color: string;
  pattern: 'solid' | 'wood' | 'tile';
}

/** 屋根・太陽光の案件で使う家全体の外観。ある場合は間取りを使わない。 */
export interface Exterior {
  stories: number;
  roofType: 'gable' | 'hip' | 'shed' | 'flat';
  roofFacing: 'south' | 'east' | 'west';
  solar: boolean;
}

export interface BuildingModel {
  schemaVersion: string;
  unit: 'mm';
  floor: Floor;
  rooms: Room[];
  walls: Wall[];
  openings: Opening[];
  fixtures: Fixture[];
  materials: Material[];
  exterior?: Exterior;
}

export interface Revision {
  id: string;
  projectId: string;
  parentRevisionId: string;
  baseExistingRevisionId: string;
  kind: 'existing' | 'proposal';
  label: string;
  summary: string;
  createdBy: string;
  createdAt: string;
  model: BuildingModel;
  ops?: PlanOp[];
}

export interface PlanOp {
  id: string;
  type: 'remove_wall' | 'set_floor' | 'add_fixture' | 'remove_fixture' | 'move_fixture' | 'add_solar' | 'remove_solar';
  targetId: string;
  materialId: string;
  category: FixtureCategory | '';
  name: string;
  x: number;
  y: number;
  width: number;
  depth: number;
  height: number;
  reason: string;
  briefItemIds: string[];
}

export interface BriefItem {
  id: string;
  origin: 'customer' | 'company';
  perspectiveId: string;
  text: string;
  priority: 'must' | 'want';
}

export type Decision = 'adopted' | 'excluded' | 'later';

export interface Brief {
  version: number;
  description: string;
  items: BriefItem[];
  decisions: Record<string, Decision>;
}

export interface Perspective {
  id: string;
  label: string;
  question: string;
}

export type AssistMode = 'ai' | 'rules';

export interface Suggestion {
  perspectiveId: string;
  reason: string;
  question: string;
  idea: string;
}

export interface LayoutDraft {
  mode: AssistMode;
  /** AIへ修正を頼むときにそのまま送り返す中間データ。画面では解釈しない。 */
  spec: unknown;
  model: BuildingModel;
  assumptions: string[];
  questions: string[];
}

export interface Fact {
  id: string;
  label: string;
  value: string;
  targetIds: string[];
}

export interface Finding {
  id: string;
  kind: 'merit' | 'demerit' | 'check';
  perspectiveId: string;
  title: string;
  detail: string;
  premise: string;
  countermeasure: string;
  confidence: 'high' | 'medium' | 'low';
  evidence: string[];
  visible: boolean;
  staffNote: string;
}

export interface Diagnosis {
  id: string;
  revisionId: string;
  briefVersion: number;
  mode: AssistMode;
  createdAt: string;
  scope: string;
  facts: Fact[];
  findings: Finding[];
  reviewed: boolean;
}

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: string;
  latestExistingRevisionId: string;
  latestProposalRevisionId: string;
  revisionCount: number;
}

export interface Viewpoint {
  id: string;
  name: string;
  cameraPosition: [number, number, number];
  target: [number, number, number];
  fov: number;
  lowWallMode: boolean;
}

export interface Project {
  id: string;
  name: string;
  updatedAt: string;
  latestExistingRevisionId: string;
  latestProposalRevisionId: string;
  revisions: Revision[];
  viewpoints: Viewpoint[];
  brief: Brief;
  diagnoses: Diagnosis[];
}

export interface CameraSnapshot {
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
}

export type Selection =
  | { kind: 'wall'; id: string }
  | { kind: 'opening'; id: string }
  | { kind: 'room'; id: string }
  | { kind: 'fixture'; id: string }
  | null;
