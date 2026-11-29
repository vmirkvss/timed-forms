/** Small hand-made SVG charts: no chart library, so the owner bundle stays light. */

export function MiniHistogram({ values, width = 140, height = 32 }: { values: number[]; width?: number; height?: number }) {
  if (values.length < 2) return <span className="muted small">—</span>;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const bins = Math.min(12, Math.max(4, Math.ceil(Math.sqrt(values.length)) + 2));
  const counts = new Array(bins).fill(0) as number[];
  for (const v of values) {
    const i = max === min ? Math.floor(bins / 2) : Math.min(bins - 1, Math.floor(((v - min) / (max - min)) * bins));
    counts[i] += 1;
  }
  const top = Math.max(...counts);
  const gap = 2;
  const bw = (width - gap * (bins - 1)) / bins;
  return (
    <svg
      className="mini-hist"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Распределение: от ${(min / 1000).toFixed(1)} до ${(max / 1000).toFixed(1)} с`}
    >
      <line x1="0" x2={width} y1={height - 0.5} y2={height - 0.5} className="axis" />
      {counts.map((c, i) => {
        const h = c === 0 ? 0 : Math.max(2, (c / top) * (height - 2));
        return (
          <rect key={i} x={i * (bw + gap)} y={height - 1 - h} width={bw} height={h} rx={1.5} className="bar">
            <title>{`${c}`}</title>
          </rect>
        );
      })}
    </svg>
  );
}

export function ShareBar({ share, correct }: { share: number; correct?: boolean }) {
  return (
    <span className="share-bar" aria-hidden="true">
      <span className={'share-fill' + (correct ? ' is-correct' : '')} style={{ width: `${Math.round(share * 100)}%` }} />
    </span>
  );
}
