import type { Diagnosis, Finding, Perspective } from '../types/model';

interface Props {
  diagnosis: Diagnosis;
  perspectives: Perspective[];
}

function FindingCard({ finding, perspectives }: { finding: Finding; perspectives: Perspective[] }) {
  return (
    <div className={`finding ${finding.kind}`}>
      <span className="finding-tag">
        {perspectives.find((p) => p.id === finding.perspectiveId)?.label ?? 'その他'}
      </span>
      <strong>{finding.title}</strong>
      <p>{finding.detail}</p>
      {finding.countermeasure && <p>対策・確認方法：{finding.countermeasure}</p>}
      {finding.premise && <p className="hint">前提：{finding.premise}</p>}
    </div>
  );
}

/** 顧客向けの診断表示。デメリットと要確認事項は、件数付きのアコーディオンにする。 */
export function FindingList({ diagnosis, perspectives }: Props) {
  const of = (kind: Finding['kind']) =>
    diagnosis.findings.filter((f) => f.kind === kind && f.visible);
  const merits = of('merit');
  const cards = (list: Finding[]) =>
    list.length > 0 ? (
      list.map((f) => <FindingCard key={f.id} finding={f} perspectives={perspectives} />)
    ) : (
      <p className="hint">確認した範囲では、該当する項目はありません。</p>
    );

  return (
    <div className="finding-list">
      <h3>メリット（{merits.length}件）</h3>
      {cards(merits)}
      <details className="accordion demerit">
        <summary>デメリット（{of('demerit').length}件）</summary>
        {cards(of('demerit'))}
      </details>
      <details className="accordion">
        <summary>確認が必要なこと（{of('check').length}件）</summary>
        {cards(of('check'))}
      </details>
      <p className="hint">{diagnosis.scope}</p>
      <p className="hint">
        {diagnosis.mode === 'ai'
          ? 'AIによる参考診断です。最終判断は現地調査と担当者の確認に基づきます。'
          : 'AIを使わない一般的な確認項目です。'}
      </p>
    </div>
  );
}
