import { CRITERIA, CRITERION_LABEL, LEVEL_LABEL, POINTS, WEIGHT, type Level, type QualityReview } from "@post-lead/core";

/** Level chip tone: excellent green, middle amber, bad red, not applicable neutral. */
export function levelTone(level: Level) {
  if (level === "na") return "t-closed";
  const p = POINTS[level];
  return p >= 8 ? "t-ok" : p >= 5 ? "t-waiting" : "t-late";
}

export const bandTone = (score: number) => (score >= 9 ? "t-ok" : score >= 7 ? "t-ok" : score >= 5 ? "t-waiting" : "t-late");

const one = (n: number) => n.toFixed(1).replace(".", ",");

/** Everything the review says about one conversation, as Christian's format asks. */
export function ReviewDetail({ review }: { review: QualityReview }) {
  const toFix = CRITERIA.filter((id) => {
    const c = review.criteria[id];
    return c.level !== "excellent" && c.level !== "na" && (c.fix || c.example);
  });
  return (
    <div className="review-detail stack">
      {review.untranscribedAudio && (
        <p className="notice small">Alguns áudios do vendedor não foram transcritos; critérios que dependem deles podem estar abaixo do real.</p>
      )}
      <div className="table-wrap">
        <table className="criteria-table">
          <thead>
            <tr>
              <th>Critério</th>
              <th>Nível</th>
              <th>Por quê</th>
            </tr>
          </thead>
          <tbody>
            {CRITERIA.map((id) => {
              const c = review.criteria[id];
              return (
                <tr key={id} className={c.level === "na" ? "is-na" : ""}>
                  <td>
                    {CRITERION_LABEL[id]}
                    <span className="small"> · peso {WEIGHT[id]}</span>
                  </td>
                  <td>
                    <span className={`badge ${levelTone(c.level)}`}>{LEVEL_LABEL[id][c.level] ?? c.level}</span>
                  </td>
                  <td className="small">
                    {c.reason}
                    {c.quote && <span className="quote-inline">“{c.quote}”</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {(review.strengths.length > 0 || review.improvements.length > 0) && (
        <div className="review-cols">
          {review.strengths.length > 0 && (
            <div>
              <h4>Pontos fortes</h4>
              <ul>
                {review.strengths.map((p, i) => (
                  <li key={i}>
                    {p.text}
                    {p.quote && <span className="quote-inline">“{p.quote}”</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {review.improvements.length > 0 && (
            <div>
              <h4>O que melhorar</h4>
              <ol>
                {review.improvements.map((p, i) => (
                  <li key={i}>
                    {p.text}
                    {p.quote && <span className="quote-inline">“{p.quote}”</span>}
                    {p.rewrite && <span className="rewrite">Poderia ser: “{p.rewrite}”</span>}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}

      {toFix.length > 0 && (
        <div>
          <h4>Como corrigir</h4>
          <ul className="fix-list">
            {toFix.map((id) => {
              const c = review.criteria[id];
              return (
                <li key={id}>
                  <b>{CRITERION_LABEL[id]}.</b> {c.fix}
                  {c.example && <span className="rewrite">Poderia ter sido: “{c.example}”</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {review.tip && (
        <p className="tip">
          <b>Dica principal:</b> {review.tip}
        </p>
      )}
      <p className="small">
        Nota {one(review.score)} ({review.band}) · média ponderada dos critérios que se aplicam · avaliada em{" "}
        {new Date(review.reviewedAt).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}
      </p>
    </div>
  );
}
