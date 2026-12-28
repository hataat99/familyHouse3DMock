import type { Perspective, Project } from '../types/model';

export type StepId = 'intake' | 'brief' | 'plan' | 'diagnosis' | 'present';

export interface StepProps {
  project: Project;
  perspectives: Perspective[];
  aiEnabled: boolean;
  /** サーバーから案件を読み直す。 */
  reload: () => Promise<void>;
  goTo: (step: StepId) => void;
}
