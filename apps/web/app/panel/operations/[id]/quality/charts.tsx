import { distributionShares, type Distribution, type QualityWeek } from "@post-lead/core";

/**
 * Christian's bands, ordinal: green ramp from good (dark) to bad (light), then
 * the alert hue for terrible and for no answer at all.
 */
const BUCKETS = [
  { key: "good", label: "Bom", color: "#1e6b55", light: false },
  { key: "moderate", label: "Moderado", color: "#5f9a83", light: false },
  { key: "bad", label: "Ruim", color: "#b8d4c7", light: true },
  { key: "terrible", label: "Horrível", color: "#e3a08a", light: true },
  { key: "unanswered", label: "Sem resposta", color: "#c0351d", light: false },
] as const;

export function DistributionLegend() {
  return (
    <ul className="dist-legend" aria-label="Legenda">
      {BUCKETS.map((b) => (
        <li key={b.key}>
          <span className="swatch" style={{ background: b.color }} aria-hidden />
          {b.label}
        </li>
      ))}
    </ul>
  );
}

const fmtMinutes = (m: number | null) => {
  if (m === null) return "–";
  if (m < 1) return "menos de 1 min";
  if (m < 60) return `${Math.round(m)} min`;
  const h = Math.floor(m / 60);
  const rest = Math.round(m % 60);
  return rest ? `${h} h ${rest} min` : `${h} h`;
};
export { fmtMinutes };

/** One stacked bar: share of waits in each bucket, labeled with its percent. */
export function DistributionBar({ title, hint, d }: { title: string; hint: string; d: Distribution }) {
  const s = distributionShares(d);
  const counts = { good: d.good, moderate: d.moderate, bad: d.bad, terrible: d.terrible, unanswered: d.unanswered };
  return (
    <div className="dist">
      <div className="dist-head">
        <h3>{title}</h3>
        <span className="small">
          mediana <b className="num">{fmtMinutes(d.medianMinutes)}</b> · {s.total} {s.total === 1 ? "resposta medida" : "respostas medidas"}
        </span>
      </div>
      {s.total === 0 ? (
        <p className="small dist-empty">Ainda sem respostas de pessoas para medir.</p>
      ) : (
        <div className="dist-bar" role="img" aria-label={BUCKETS.map((b) => `${b.label}: ${s[b.key]}%`).join(", ")}>
          {BUCKETS.filter((b) => counts[b.key] > 0).map((b) => (
            <div key={b.key} className="dist-seg" style={{ flexGrow: counts[b.key], background: b.color }} title={`${b.label}: ${s[b.key]}% (${counts[b.key]})`}>
              {s[b.key] >= 8 && <span className={b.light ? "on-light" : ""}>{s[b.key]}%</span>}
            </div>
          ))}
        </div>
      )}
      <p className="small">{hint}</p>
    </div>
  );
}

const shortDate = (d: Date) => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });

/**
 * Weekly bars for one measure (one axis per chart). Hover shows the value;
 * the latest week is labeled.
 */
export function WeeklyBars({
  title,
  weeks,
  value,
  format,
  max,
}: {
  title: string;
  weeks: QualityWeek[];
  value: (w: QualityWeek) => number | null;
  format: (v: number) => string;
  max?: number;
}) {
  const W = 320;
  const H = 150;
  const top = 18;
  const bottom = 22;
  const plotH = H - top - bottom;
  const values = weeks.map(value);
  const peak = max ?? Math.max(1, ...values.map((v) => v ?? 0));
  const slot = W / weeks.length;
  const barW = Math.min(26, slot - 8);
  const lastIdx = values.map((v, i) => (v === null ? -1 : i)).reduce((a, b) => Math.max(a, b), -1);

  return (
    <figure className="weekly">
      <figcaption>{title}</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}: ${weeks.map((w, i) => `semana de ${shortDate(w.weekStart)} ${values[i] === null ? "sem dados" : format(values[i]!)}`).join("; ")}`}>
        <line x1={0} x2={W} y1={top + plotH} y2={top + plotH} className="axis" />
        {weeks.map((w, i) => {
          const v = values[i] ?? null;
          const x = i * slot + (slot - barW) / 2;
          const h = v === null ? 0 : Math.max(2, (v / peak) * plotH);
          const y = top + plotH - h;
          return (
            <g key={i} className="weekly-bar">
              <title>{`Semana de ${shortDate(w.weekStart)}: ${v === null ? "sem dados" : format(v)} · ${w.leads} ${w.leads === 1 ? "lead" : "leads"}`}</title>
              <rect x={i * slot} y={top - 4} width={slot} height={plotH + 4} className="hit" />
              {v === null ? (
                <text x={x + barW / 2} y={top + plotH - 4} textAnchor="middle" className="nodata">–</text>
              ) : (
                <path d={`M${x},${top + plotH} V${y + 4} Q${x},${y} ${x + 4},${y} H${x + barW - 4} Q${x + barW},${y} ${x + barW},${y + 4} V${top + plotH} Z`} className={i === lastIdx ? "bar current" : "bar"} />
              )}
              {i === lastIdx && v !== null && (
                <text x={x + barW / 2} y={y - 5} textAnchor="middle" className="value">{format(v)}</text>
              )}
              <text x={i * slot + slot / 2} y={H - 6} textAnchor="middle" className="tick">{shortDate(w.weekStart)}</text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}
