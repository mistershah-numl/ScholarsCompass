/**
 * A single-series bar chart as plain SVG (server-rendered). One hue (the
 * `--primary` token), thin bars with rounded data-ends anchored to the baseline, a
 * 2px gap between bars, a recessive baseline, a native hover tooltip per bar, and
 * a table view for screen readers and exact values. No legend: the title names
 * the single series.
 */
export type Bar = { label: string; value: number; hint?: string };

export function BarChart({ title, bars, format = (n) => String(n), height = 140, horizontal = false }: { title: string; bars: Bar[]; format?: (n: number) => string; height?: number; horizontal?: boolean }) {
  const max = Math.max(0, ...bars.map((b) => b.value));
  const empty = bars.length === 0 || max === 0;
  return (
    <figure className="grid gap-2">
      <figcaption className="text-sm font-medium">{title}</figcaption>
      {empty ? (
        <p className="text-sm text-muted-foreground">No data in this period.</p>
      ) : horizontal ? (
        <ul className="grid gap-1.5" aria-hidden="true">
          {bars.map((b) => (
            <li key={b.label} className="grid grid-cols-[9rem_1fr_4rem] items-center gap-2 text-xs" title={`${b.label}: ${format(b.value)}`}>
              <span className="truncate text-muted-foreground">{b.label}</span>
              <span className="h-3 rounded-r bg-primary" style={{ width: `${Math.max(1, (b.value / max) * 100)}%` }} />
              <span className="text-right tabular-nums">{format(b.value)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <svg viewBox={`0 0 ${bars.length * 10} ${height}`} preserveAspectRatio="none" className="h-36 w-full" aria-hidden="true">
          {bars.map((b, i) => {
            const h = (b.value / max) * (height - 4);
            const w = 8; // 10 units per slot leaves a 2-unit gap
            const x = i * 10 + 1;
            const y = height - h;
            const r = Math.min(2, h / 2, w / 2);
            return (
              <g key={b.label}>
                {/* Hit target spans the whole slot, bigger than the mark. */}
                <rect x={i * 10} y={0} width={10} height={height} fill="transparent">
                  <title>{`${b.label}: ${format(b.value)}${b.hint ? ` (${b.hint})` : ""}`}</title>
                </rect>
                {h > 0 ? <path d={`M${x},${height} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${height} Z`} className="pointer-events-none fill-primary" /> : null}
              </g>
            );
          })}
          <line x1={0} x2={bars.length * 10} y1={height - 0.5} y2={height - 0.5} className="stroke-border" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        </svg>
      )}
      {!empty && !horizontal ? (
        <div className="flex justify-between text-[11px] text-muted-foreground" aria-hidden="true">
          <span>{bars[0].label}</span>
          <span>max {format(max)}</span>
          <span>{bars[bars.length - 1].label}</span>
        </div>
      ) : null}
      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground">Table view</summary>
        <table className="mt-1 w-full">
          <tbody>
            {bars.map((b) => (
              <tr key={b.label} className="border-t">
                <td className="py-0.5">{b.label}</td>
                <td className="py-0.5 text-right tabular-nums">{format(b.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
