import { useEffect, useState } from 'react';
import { createDiagnosis, reviewDiagnosis } from '../lib/api';
import { currentDiagnosis } from '../lib/plan';
import { useTask } from '../lib/useTask';
import type { Finding } from '../types/model';
import type { StepProps } from './types';

const GROUPS: { kind: Finding['kind']; title: string }[] = [
  { kind: 'merit', title: 'メリット' },
  { kind: 'demerit', title: 'デメリット' },
  { kind: 'check', title: '確認が必要なこと' },
];

const CONFIDENCE = { high: '高', medium: '中', low: '低' } as const;

export function DiagnosisStep({ project, perspectives, aiEnabled, reload, goTo }: StepProps) {
  const diagnosis = currentDiagnosis(project);
  const [findings, setFindings] = useState<Finding[]>(diagnosis?.findings ?? []);
  const { busy, error, run } = useTask();

  useEffect(() => {
    setFindings(diagnosis?.findings ?? []);
  }, [diagnosis]);

  if (!project.latestProposalRevisionId) {
    return <p className="empty">先に改修案を保存してください。</p>;
  }

  const stale = !diagnosis && project.diagnoses.length > 0;
  const patch = (id: string, values: Partial<Finding>) =>
    setFindings((list) => list.map((f) => (f.id === id ? { ...f, ...values } : f)));
  const missingReason = findings.some(
    (f) => !f.visible && f.kind !== 'merit' && !f.staffNote.trim()
  );

  const evidence = (id: string) => {
    const fact = diagnosis?.facts.find((f) => f.id === id);
    if (fact) return `${fact.label}：${fact.value}`;
    const item = project.brief.items.find((it) => it.id === id);
    if (item) return `要望・提案：${item.text}`;
    for (const { model: m } of [...project.revisions].reverse()) {
      const hit =
        m.walls.find((x) => x.id === id)?.label ??
        m.openings.find((x) => x.id === id)?.label ??
        m.rooms.find((x) => x.id === id)?.name ??
        m.fixtures.find((x) => x.id === id)?.name;
      if (hit) return hit;
    }
    return '対象エリア';
  };

  return (
    <div className="step-scroll">
      <h2>改修案を診断する</h2>
      <p className="hint">
        改修しない場合と比べて評価します。要望と会社の提案は区別せず、同じ基準で診断します。
      </p>
      <div className="row">
        <button
          className={`btn ${diagnosis ? '' : 'primary'}`}
          disabled={busy !== ''}
          onClick={() =>
            void run('診断しています…', async () => {
              await createDiagnosis(project.id);
              await reload();
            })
          }
        >
          {diagnosis ? '診断し直す' : aiEnabled ? 'AIで診断する' : '一般的な確認項目を表示'}
        </button>
        {diagnosis && (
          <span className={`badge ${diagnosis.reviewed ? 'badge-ok' : 'badge-warn'}`}>
            {diagnosis.reviewed ? '担当者確認済み' : '未確認（お客さんの画面には出ません）'}
          </span>
        )}
      </div>
      {stale && <p className="notice">改修案か要望が変わったため、再診断が必要です。</p>}
      {!aiEnabled && (
        <p className="notice">Claude APIキーが未設定です。この住宅に固有のAI診断は行いません。</p>
      )}
      {busy && <p className="hint" role="status">{busy}</p>}
      {error && <p className="error-text" role="alert">{error}</p>}

      {diagnosis && (
        <>
          <details className="accordion">
            <summary>計算した変更点（{diagnosis.facts.length}件）</summary>
            <ul>
              {diagnosis.facts.map((f) => (
                <li key={f.id}>{f.label}：{f.value}</li>
              ))}
            </ul>
          </details>
          {GROUPS.map(({ kind, title }) => {
            const list = findings.filter((f) => f.kind === kind);
            const cards = list.map((f) => (
              <div key={f.id} className={`finding ${f.kind}`}>
                <span className="finding-tag">
                  {perspectives.find((p) => p.id === f.perspectiveId)?.label ?? 'その他'}・確信度
                  {CONFIDENCE[f.confidence]}
                </span>
                <strong>{f.title}</strong>
                <p>{f.detail}</p>
                {f.countermeasure && <p>対策・確認方法：{f.countermeasure}</p>}
                {f.premise && <p className="hint">前提：{f.premise}</p>}
                <p className="hint">根拠：{f.evidence.map(evidence).join(' / ')}</p>
                <label>
                  <input
                    type="checkbox"
                    checked={f.visible}
                    onChange={(e) => patch(f.id, { visible: e.target.checked })}
                  />{' '}
                  お客さんに見せる
                </label>
                {!f.visible && (
                  <input
                    className="input"
                    aria-label="非表示の理由"
                    placeholder={kind === 'merit' ? '非表示の理由（任意）' : '非表示の理由（必須・社内用）'}
                    value={f.staffNote}
                    onChange={(e) => patch(f.id, { staffNote: e.target.value })}
                  />
                )}
              </div>
            ));
            const body = list.length > 0 ? cards : <p className="hint">該当する項目はありません。</p>;
            return kind === 'demerit' ? (
              <details key={kind} className="accordion demerit">
                <summary>{title}（{list.length}件）</summary>
                {body}
              </details>
            ) : (
              <section key={kind}>
                <h3>{title}（{list.length}件）</h3>
                {body}
              </section>
            );
          })}
          <p className="hint">{diagnosis.scope}</p>
          {missingReason && (
            <p className="notice">デメリットか要確認事項を非表示にする場合は、理由を入力してください。</p>
          )}
          <button
            className="btn primary"
            disabled={busy !== '' || missingReason}
            onClick={() =>
              void run('保存しています…', async () => {
                await reviewDiagnosis(project.id, diagnosis.id, findings);
                await reload();
                goTo('present');
              })
            }
          >
            内容を確認して提案画面へ
          </button>
        </>
      )}
    </div>
  );
}
