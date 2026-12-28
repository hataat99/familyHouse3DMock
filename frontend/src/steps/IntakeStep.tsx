import { useState } from 'react';
import { ModelPreview } from '../components/ModelPreview';
import { createLayout, saveBrief, saveRevision } from '../lib/api';
import { findRevision } from '../lib/plan';
import { useTask } from '../lib/useTask';
import type { LayoutDraft } from '../types/model';
import type { StepProps } from './types';

const EXAMPLE =
  '1階の南側にダイニング8畳、その西隣に独立したキッチン6畳。間は壁で仕切られていて扉が1つ。ダイニングの南に掃き出し窓、キッチンの北に小窓。キッチンはI型で、冷蔵庫と食器棚がある。東側に廊下への出入口。';

export function IntakeStep({ project, aiEnabled, reload, goTo }: StepProps) {
  const [description, setDescription] = useState(project.brief.description);
  const [correction, setCorrection] = useState('');
  const [draft, setDraft] = useState<LayoutDraft | null>(null);
  const [draftSeq, setDraftSeq] = useState(0);
  const { busy, error, run } = useTask();

  const saved = findRevision(project, project.latestExistingRevisionId);
  const model = draft?.model ?? saved?.model ?? null;

  const read = (withCorrection: boolean) =>
    run('間取りを作成しています…', async () => {
      const next = await createLayout(
        withCorrection && draft
          ? { description, correction, current: draft.spec }
          : { description }
      );
      setDraft(next);
      setDraftSeq((n) => n + 1);
      setCorrection('');
    });

  const save = () =>
    run('保存しています…', async () => {
      if (!draft) return;
      await saveBrief(project.id, { ...project.brief, description });
      await saveRevision(project.id, {
        baseRevisionId: project.latestExistingRevisionId,
        baseExistingRevisionId: '',
        kind: 'existing',
        label: '現況（概要から作成）',
        summary: '部屋の概要から作成した簡易な現況です。寸法は現地で確認してください。',
        model: draft.model,
      });
      await reload();
      goTo('brief');
    });

  return (
    <div className="step-layout">
      <section className="step-panel">
        <h2>今のお部屋を教えてください</h2>
        <p className="hint">
          部屋の種類、広さ、並び方、窓や設備を文章で入力します。書いていない寸法は一般的な値で補います。お名前や住所は入力しないでください。
        </p>
        <textarea
          className="input"
          rows={8}
          aria-label="部屋の概要"
          placeholder={EXAMPLE}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <div className="row">
          <button
            className="btn primary"
            disabled={busy !== '' || !description.trim()}
            onClick={() => void read(false)}
          >
            概要から間取りを作成
          </button>
          <button className="btn" disabled={busy !== ''} onClick={() => setDescription(EXAMPLE)}>
            入力例を使う
          </button>
        </div>
        {!aiEnabled && (
          <p className="notice">
            Claude APIキーが未設定です。「キッチン6畳、ダイニング8畳」のような部屋名と畳数だけを読み取ります。
          </p>
        )}
        {busy && <p className="hint" role="status">{busy}</p>}
        {error && <p className="error-text" role="alert">{error}</p>}

        {draft && (
          <>
            {draft.assumptions.length > 0 && (
              <div className="card">
                <strong>推定した内容</strong>
                <ul>{draft.assumptions.map((t, i) => <li key={i}>{t}</li>)}</ul>
              </div>
            )}
            {draft.questions.length > 0 && (
              <div className="card">
                <strong>確認したいこと</strong>
                <ul>{draft.questions.map((t, i) => <li key={i}>{t}</li>)}</ul>
              </div>
            )}
            {draft.mode === 'ai' && (
              <>
                <label className="field">
                  違うところを文章で直す
                  <textarea
                    className="input"
                    rows={3}
                    placeholder="例：キッチンの窓は西側。ダイニングをもう少し広く。"
                    value={correction}
                    onChange={(e) => setCorrection(e.target.value)}
                  />
                </label>
                <button
                  className="btn"
                  disabled={busy !== '' || !correction.trim()}
                  onClick={() => void read(true)}
                >
                  修正を反映
                </button>
              </>
            )}
            {project.latestProposalRevisionId && (
              <p className="notice">現況を保存し直すと、改修案は作り直しになります。</p>
            )}
            <button className="btn primary" disabled={busy !== ''} onClick={() => void save()}>
              この現況を保存して次へ
            </button>
          </>
        )}
        {!draft && saved && (
          <button className="btn primary" disabled={busy !== ''} onClick={() => goTo('brief')}>
            保存済みの現況で次へ
          </button>
        )}
      </section>
      <section className="step-main">
        {model ? (
          <ModelPreview model={model} cameraKey={`${saved?.id ?? ''}-${draftSeq}`} />
        ) : (
          <p className="empty">概要を入力すると、ここに間取りが表示されます。</p>
        )}
      </section>
    </div>
  );
}
