import type {
  AssistMode,
  Brief,
  BuildingModel,
  Diagnosis,
  Finding,
  LayoutDraft,
  Perspective,
  PlanOp,
  Project,
  ProjectSummary,
  Revision,
  Suggestion,
  Viewpoint,
} from '../types/model';

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error('サーバーに接続できません。バックエンドが起動しているか確認してください');
  }
  const data = (await res.json().catch(() => null)) as
    | (T & { error?: string; errors?: { message: string }[] })
    | null;
  if (!res.ok || data === null) {
    throw new Error(
      data?.error ??
        data?.errors?.[0]?.message ??
        `処理に失敗しました (HTTP ${res.status})。バックエンドが起動しているか確認してください`
    );
  }
  return data;
}

const project = (id: string) => `/projects/${encodeURIComponent(id)}`;

export const fetchHealth = () => request<{ ai: boolean }>('GET', '/health');

export const fetchPerspectives = async () =>
  (await request<{ perspectives: Perspective[] }>('GET', '/perspectives')).perspectives;

export const fetchProjects = async () =>
  (await request<{ projects: ProjectSummary[] }>('GET', '/projects')).projects;

export const createProject = (name: string) => request<Project>('POST', '/projects', { name });

export const fetchProject = (id: string) => request<Project>('GET', project(id));

export const saveBrief = (id: string, brief: Brief) =>
  request<Brief>('PUT', `${project(id)}/brief`, brief);

export const createLayout = (input: { description: string; correction?: string; current?: unknown }) =>
  request<LayoutDraft>('POST', '/layout', input);

export const fetchSuggestions = (id: string) =>
  request<{ mode: AssistMode; items: Suggestion[] }>('POST', `${project(id)}/suggestions`);

export const createPlan = (id: string) =>
  request<{ mode: AssistMode; ops: PlanOp[]; notes: string[] }>('POST', `${project(id)}/plan`);

export const createDiagnosis = (id: string) =>
  request<Diagnosis>('POST', `${project(id)}/diagnoses`);

export const reviewDiagnosis = (id: string, diagnosisId: string, findings: Finding[]) =>
  request<Diagnosis>('PUT', `${project(id)}/diagnoses/${encodeURIComponent(diagnosisId)}/review`, {
    findings,
  });

export const saveRevision = (
  id: string,
  input: {
    baseRevisionId: string;
    baseExistingRevisionId: string;
    kind: Revision['kind'];
    label: string;
    summary: string;
    model: BuildingModel;
    ops?: PlanOp[];
  }
) => request<Revision>('POST', `${project(id)}/revisions`, input);

export const saveViewpoint = (id: string, vp: Omit<Viewpoint, 'id'>) =>
  request<Viewpoint>('POST', `${project(id)}/viewpoints`, vp);
