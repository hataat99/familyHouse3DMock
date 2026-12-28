export function LoadingFrame({ label, compact = false }: { label: string; compact?: boolean }) {
  return (
    <div className="skeleton" role="status">
      <span className="sr-only">{label}</span>
      {Array.from({ length: compact ? 1 : 3 }, (_, i) => (
        <div key={i} className="card skeleton-card" aria-hidden="true">
          <div className="skeleton-line" style={{ width: '32%' }} />
          {!compact && <div className="skeleton-line" style={{ width: '85%' }} />}
          {!compact && <div className="skeleton-line" style={{ width: '62%' }} />}
        </div>
      ))}
    </div>
  );
}
