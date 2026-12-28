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

export interface Fixture {
  id: string;
  name: string;
  category: 'kitchen' | 'counter' | 'table' | 'chair' | 'appliance' | 'storage';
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

export interface BuildingModel {
  schemaVersion: string;
  unit: 'mm';
  floor: Floor;
  rooms: Room[];
  walls: Wall[];
  openings: Opening[];
  fixtures: Fixture[];
  materials: Material[];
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
