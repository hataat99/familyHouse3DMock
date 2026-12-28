import type { Perspective, Project } from '../types/model';

export type StepId = 'intake' | 'brief' | 'plan' | 'diagnosis' | 'present';

export type PlanDraft = Awaited<ReturnType<typeof import('../lib/api').createPlan>> & {
  existingId: string;
  briefVersion: number;
};

export interface StepProps {
  project: Project;
  draftPlan: PlanDraft | null;
  setDraftPlan: (draft: PlanDraft | null) => void;
  task: ReturnType<typeof import('../lib/useTask').useTask>;
  perspectives: Perspective[];
  aiEnabled: boolean;
  /** サーバーから案件を読み直す。 */
  reload: () => Promise<void>;
  goTo: (step: StepId) => void;
}
