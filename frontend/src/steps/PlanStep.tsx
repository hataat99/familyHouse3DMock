import { useMemo, useState } from 'react';
import { Choice, SOLAR_OPTIONS } from '../components/ExteriorForm';
import { ModelPreview } from '../components/ModelPreview';
import { LoadingFrame } from '../components/LoadingFrame';
import { saveRevision } from '../lib/api';
import { applyOps, describeExterior, describeOp, findRevision, newOp, solarLabel } from '../lib/plan';
import type { StepProps } from './types';

export function PlanStep({ project, draftPlan, setDraftPlan, task, reload, goTo }: StepProps) {
  const existing = findRevision(project, project.latestExistingRevisionId);
  const proposal = findRevision(project, project.latestProposalRevisionId);
  const [ops, setOps] = useState((draftPlan ?? proposal)?.ops ?? []);
  const notes = draftPlan?.notes ?? [];
  const { busy, error, run } = task;
  const model = useMemo(
    () => existing ? applyOps(existing.model, ops) : null,
    [existing, ops]
  );
  if (!existing || !model) return <p className="empty">先に現況を保存してください。</p>;
  if (busy) return <div className="step-scroll"><LoadingFrame label={busy} /></div>;

  const save = () =>
    run('保存しています…', async () => {
      const unchanged = proposal && JSON.stringify(proposal.ops ?? []) === JSON.stringify(ops);
      if (!unchanged) {
        await saveRevision(project.id, {
          baseRevisionId: project.latestProposalRevisionId,
          baseExistingRevisionId: existing.id,
          kind: 'proposal',
          label: model.exterior ? `改修案（${solarLabel(model.exterior.solar)}）` : '改修案',
          summary: ops.map((op) => describeOp(op, existing.model)).join('、'),
          model,
          ops,
        });
        await reload();
      }
      setDraftPlan(null);
      goTo('diagnosis');
    });

  const before = existing.model.exterior;
  const after = model.exterior;
  const legacy = !draftPlan && proposal && !proposal.ops?.length;

  return (
    <div className="step-layout">
      <section className="step-panel">
        <h2>改修案を確認する</h2>
        <button className="btn" onClick={() => goTo('brief')}>要望と視点に戻る</button>
        {before && after && (
          <>
            <Choice
              label="改修後の太陽光設備"
              options={SOLAR_OPTIONS}
              value={after.solar}
              onChange={(solar) =>
                setOps(solar === before.solar ? [] : [newOp(solar ? 'add_solar' : 'remove_solar', {})])
              }
            />
            <p className="hint">{describeExterior(before)}／現況は{solarLabel(before.solar)}です。</p>
            {!ops.length && <p className="notice">現況と同じ状態です。変更後の状態を選んでください。</p>}
          </>
        )}
        {!before && !legacy && !ops.length && (
          <p className="notice">変更内容がありません。工程2で要望や提案を確認し、改修案を作成してください。</p>
        )}
        {notes.length > 0 && (
          <div className="card">
            <strong>補足</strong>
            <ul>{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
          </div>
        )}

        {!before && <h3>変更内容（{ops.length}件）</h3>}
        {!before && ops.map((op) => {
          const related = project.brief.items.filter((it) => op.briefItemIds?.includes(it.id));
          return (
            <div key={op.id} className="card">
              <div className="row spread">
                <strong>{describeOp(op, existing.model)}</strong>
                <button
                  className="btn"
                  onClick={() => setOps((list) => list.filter((x) => x.id !== op.id))}
                >
                  取り消す
                </button>
              </div>
              {op.reason && <p className="hint">{op.reason}</p>}
              {related.length > 0 && (
                <p className="hint">関連：{related.map((it) => it.text).join('、')}</p>
              )}
            </div>
          );
        })}

        {error && <p className="error-text" role="alert">{error}</p>}
        {legacy ? (
          <>
            <p className="notice">
              保存済みの図面を表示しています。
            </p>
            <button className="btn primary" onClick={() => goTo('diagnosis')}>
              保存済みの案で診断へ
            </button>
          </>
        ) : (
          <button
            className="btn primary"
            disabled={busy !== '' || ops.length === 0}
            onClick={() => void save()}
          >
            保存して診断へ
          </button>
        )}
      </section>
      <section className="step-main">
        <ModelPreview
          model={legacy && proposal ? proposal.model : model}
          cameraKey={existing.id}
          selection={null}
          onSelect={() => undefined}
        />
      </section>
    </div>
  );
}
