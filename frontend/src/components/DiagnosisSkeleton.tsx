function Line({ width }: { width: string }) {
  return <div className="skeleton-line" style={{ width }} />;
}

function Card({ kind }: { kind: 'merit' | 'check' }) {
  return (
    <div className={`finding ${kind} skeleton-card`}>
      <Line width="22%" />
      <Line width="46%" />
      <Line width="92%" />
      <Line width="74%" />
    </div>
  );
}

/** 診断結果と同じ並びの枠。文字は読み上げ用だけに置く。 */
export function DiagnosisSkeleton({ label }: { label?: string }) {
  return (
    <div>
      <span className="sr-only" role="status">{label || '診断しています'}</span>
      <div className="skeleton" aria-hidden="true">
        <div className="accordion"><Line width="30%" /></div>
        <Line width="18%" />
        <Card kind="merit" />
        <Card kind="merit" />
        <div className="accordion demerit"><Line width="24%" /></div>
        <Line width="22%" />
        <Card kind="check" />
      </div>
    </div>
  );
}
