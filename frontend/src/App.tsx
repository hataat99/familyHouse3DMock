import { LoadingFrame } from './components/LoadingFrame';
import { useCallback, useEffect, useState } from 'react';
import { createProject, fetchHealth, fetchPerspectives, fetchProject, fetchProjects } from './lib/api';
import { useTask } from './lib/useTask';
import { BriefStep } from './steps/BriefStep';
import { DiagnosisStep } from './steps/DiagnosisStep';
import { IntakeStep } from './steps/IntakeStep';
import { PlanStep } from './steps/PlanStep';
import { PresentStep } from './steps/PresentStep';
import type { PlanDraft, StepId } from './steps/types';
import type { Perspective, Project, ProjectSummary } from './types/model';

const STEPS: { id: StepId; label: string }[] = [
  { id: 'intake', label: '1. 現況' },
  { id: 'brief', label: '2. 要望と視点' },
  { id: 'plan', label: '3. 改修案' },
  { id: 'diagnosis', label: '4. 診断' },
  { id: 'present', label: '5. 提案' },
];

function canOpen(step: StepId, project: Project): boolean {
  if (step === 'intake') return true;
  if (step === 'diagnosis') return project.latestProposalRevisionId !== '';
  return project.latestExistingRevisionId !== '';
}

export function App() {
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [perspectives, setPerspectives] = useState<Perspective[]>([]);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [project, setProject] = useState<Project | null>(null);
  const [step, setStep] = useState<StepId>('intake');
  const [presenting, setPresenting] = useState(false);
  const [name, setName] = useState('');
  const [draft, setDraftPlan] = useState<PlanDraft | null>(null);
  const task = useTask();
  const { busy, error, run } = task;

  const loadHome = useCallback(
    () =>
      run('読み込んでいます…', async () => {
        const [list, master, health] = await Promise.all([
          fetchProjects(),
          fetchPerspectives(),
          fetchHealth(),
        ]);
        setProjects(list);
        setPerspectives(master);
        setAiEnabled(health.ai);
      }),
    [run]
  );

  useEffect(() => {
    void loadHome();
  }, [loadHome]);

  const projectId = project?.id;
  const reload = useCallback(async () => {
    if (!projectId) return;
    const fresh = await fetchProject(projectId);
    // 待っている間に別の案件や一覧へ移っていたら、画面を戻さない。
    setProject((current) => (current?.id === projectId ? fresh : current));
  }, [projectId]);

  const open = (p: Project) => {
    setDraftPlan(null);
    setProject(p);
    setPresenting(false);
    setStep(p.latestProposalRevisionId ? 'present' : p.latestExistingRevisionId ? 'brief' : 'intake');
  };

  if (!project && busy) return <div className="home"><LoadingFrame label={busy} /></div>;
  if (!project) {
    return (
      <div className="home">
        <h1>リフォーム提案サポート</h1>
        <form
          className="step-card"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            void run('作成しています…', async () => {
              open(await createProject(name.trim()));
              setName('');
            });
          }}
        >
          <h2>新しい提案を始める</h2>
          <div className="row">
            <input
              className="input"
              aria-label="案件名"
              placeholder="案件名（例：A邸 キッチン改修）"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <button className="btn primary" disabled={busy !== '' || !name.trim()}>始める</button>
          </div>
          <p className="hint">お客さんの氏名や住所は入れず、社内で分かる名前を付けてください。</p>
        </form>

        {error && (
          <p className="error-text" role="alert">
            {error} <button className="btn" onClick={() => void loadHome()}>再読み込み</button>
          </p>
        )}
        <h2>保存した案件</h2>
        {projects.map((p) => (
          <button
            key={p.id}
            className="btn project-row"
            disabled={busy !== ''}
            onClick={() =>
              void run('開いています…', async () => {
                open(await fetchProject(p.id));
              })
            }
          >
            <span>{p.name}</span>
            <span className="hint">{new Date(p.updatedAt).toLocaleDateString('ja-JP')}</span>
          </button>
        ))}
      </div>
    );
  }

  const draftPlan = draft && draft.existingId === project.latestExistingRevisionId &&
    draft.briefVersion === project.brief.version ? draft : null;
  const goTo = (id: StepId) => {
    task.clearError();
    setStep(id);
  };
  const props = { project, draftPlan, setDraftPlan, task, perspectives, aiEnabled, reload, goTo };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">FH</span>
          <div className="brand-title">{project.name}</div>
        </div>
        {!presenting && (
          <nav className="toolbar-group" aria-label="工程">
            {STEPS.map((s) => (
              <button
                key={s.id}
                className={`btn ${step === s.id ? 'active' : ''}`}
                aria-current={step === s.id ? 'step' : undefined}
                disabled={!!busy || !canOpen(s.id, project) ||
                  (s.id === 'plan' && !draftPlan && !project.latestProposalRevisionId)}
                onClick={() => goTo(s.id)}
              >
                {s.label}
              </button>
            ))}
            <button
              className="btn"
              disabled={!!busy}
              onClick={() => {
                setProject(null);
                void loadHome();
              }}
            >
              案件一覧
            </button>
          </nav>
        )}
      </header>
      {step === 'intake' && <IntakeStep key={project.id} {...props} />}
      {step === 'brief' && <BriefStep key={project.id} {...props} />}
      {step === 'plan' && <PlanStep key={project.id} {...props} />}
      {step === 'diagnosis' && <DiagnosisStep key={project.id} {...props} />}
      {step === 'present' && (
        <PresentStep
          key={project.id}
          {...props}
          presenting={presenting}
          onPresentingChange={setPresenting}
        />
      )}
    </div>
  );
}
