import type { Project, Viewpoint } from '../types/model';

const DEFAULT_PROJECT_ID = 'proj-sample-dk';

export async function fetchProject(projectId = DEFAULT_PROJECT_ID): Promise<Project> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}`);
  if (!res.ok) {
    throw new Error(`プロジェクト取得に失敗しました (HTTP ${res.status})`);
  }
  return (await res.json()) as Project;
}

export async function saveViewpoint(
  projectId: string,
  vp: Omit<Viewpoint, 'id'>
): Promise<Viewpoint> {
  const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/viewpoints`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(vp),
  });
  if (!res.ok) {
    throw new Error(`視点保存に失敗しました (HTTP ${res.status})`);
  }
  return (await res.json()) as Viewpoint;
}
