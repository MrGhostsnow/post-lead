import Link from "next/link";
import { notFound } from "next/navigation";
import { CRITERIA_LABEL } from "@post-lead/core";
import { requireOperation, requireUser } from "@/lib/auth";
import { operationQuality } from "@/lib/qualityData";
import { formatDateTime } from "../../../ui";
import { DistributionBar, DistributionLegend, fmtMinutes, WeeklyBars } from "./charts";
import { ReviewButton } from "./ReviewButton";

export const dynamic = "force-dynamic";
export const metadata = { title: "Qualidade do atendimento · Post Lead" };

const DAY_LABEL: Record<string, string> = { mon: "seg", tue: "ter", wed: "qua", thu: "qui", fri: "sex", sat: "sáb", sun: "dom" };

function hoursText(hours: { days: Partial<Record<string, [string, string]>> } | null) {
  if (!hours || Object.keys(hours.days).length === 0) return "o tempo corrido, 24 horas por dia (o cliente não tem horário de atendimento cadastrado)";
  const parts = Object.entries(hours.days).map(([d, r]) => `${DAY_LABEL[d] ?? d} ${r![0]}–${r![1]}`);
  return `só o tempo dentro do horário de atendimento (${parts.join(", ")})`;
}

const scoreTone = (s: number) => (s >= 8 ? "t-ok" : s >= 6 ? "t-waiting" : "t-late");

export default async function QualityPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const operation = await requireOperation(user.id, id);
  if (!operation) notFound();

  const q = await operationQuality(operation);
  const pct5 = (d: (typeof q.weeks)[number]["first"]) => {
    const total = d.answered + d.unanswered;
    return total ? Math.round((d.within5 / total) * 100) : null;
  };

  return (
    <main className="page">
      <Link href={`/panel/operations/${operation.id}`} className="crumb">← {operation.name}</Link>
      <div className="page-head">
        <div>
          <h1>Qualidade do atendimento</h1>
          <p className="muted">
            Quanto tempo as pessoas levam para responder os leads e como a IA avalia as conversas. Os tempos contam {hoursText(q.hours)}.
          </p>
        </div>
      </div>

      <div className="grid">
        <section className="card stack">
          <div className="section-head">
            <h2>Tempo de resposta · últimas 4 semanas</h2>
            <DistributionLegend />
          </div>
          <DistributionBar
            title="Primeira resposta de uma pessoa"
            hint="Do momento em que o lead escreve (ou em que a IA passa o lead) até a primeira mensagem de alguém da equipe."
            d={q.first}
          />
          <DistributionBar
            title="Ao longo de toda a conversa"
            hint="Cada vez que o lead escreve e espera uma resposta, não só a primeira. Esperas abertas há mais de 1 h contam como sem resposta."
            d={q.all}
          />
          <p className="small">
            Só contam respostas enviadas por pessoas no WhatsApp Business do cliente. Respostas automáticas e da IA não entram nesse tempo.
          </p>
        </section>

        <section className="card stack">
          <h2>Evolução semanal</h2>
          <div className="weekly-grid">
            <WeeklyBars title="Primeira resposta (mediana)" weeks={q.weeks} value={(w) => w.first.medianMinutes} format={(v) => fmtMinutes(v)} />
            <WeeklyBars title="Respondidos em até 5 min" weeks={q.weeks} value={(w) => pct5(w.first)} format={(v) => `${v}%`} max={100} />
            <WeeklyBars title="Nota da IA (0 a 10)" weeks={q.weeks} value={(w) => w.avgScore} format={(v) => v.toFixed(1).replace(".", ",")} max={10} />
          </div>
          <details className="table-view">
            <summary className="small">Ver em tabela</summary>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Semana de</th><th>Leads</th><th>1ª resposta (mediana)</th><th>Em até 5 min</th><th>Sem resposta</th><th>Ao longo da conversa</th><th>Nota da IA</th></tr>
                </thead>
                <tbody>
                  {[...q.weeks].reverse().map((w) => (
                    <tr key={w.weekStart.toISOString()}>
                      <td className="num">{w.weekStart.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</td>
                      <td className="num">{w.leads}</td>
                      <td className="num">{fmtMinutes(w.first.medianMinutes)}</td>
                      <td className="num">{pct5(w.first) === null ? "–" : `${pct5(w.first)}%`}</td>
                      <td className="num">{w.first.unanswered}</td>
                      <td className="num">{fmtMinutes(w.all.medianMinutes)}</td>
                      <td className="num">{w.avgScore === null ? "–" : `${w.avgScore.toFixed(1).replace(".", ",")} (${w.reviewed})`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </section>

        <section className="card stack">
          <div className="section-head">
            <h2>Avaliação da IA · últimas 4 semanas</h2>
            <span className="small">{q.reviews.count} {q.reviews.count === 1 ? "conversa avaliada" : "conversas avaliadas"}</span>
          </div>
          {q.reviews.count === 0 ? (
            <p className="small">
              Nenhuma conversa avaliada ainda. A IA avalia sozinha cada conversa depois de 6 horas sem mensagens novas, ou você pode
              pedir abaixo.
            </p>
          ) : (
            <div className="scores">
              <div className="score-main">
                <b className="num">{q.reviews.score!.toFixed(1).replace(".", ",")}</b>
                <span className="small">nota geral, de 0 a 10</span>
              </div>
              <ul className="criteria">
                {(["cordiality", "answeredQuestions", "movedToSale"] as const).map((k) => {
                  const v = q.reviews[k]!;
                  return (
                    <li key={k}>
                      <span>{CRITERIA_LABEL[k]}</span>
                      <span className="criteria-bar" aria-hidden>
                        <span style={{ width: `${v * 10}%` }} />
                      </span>
                      <b className="num">{v.toFixed(1).replace(".", ",")}</b>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {q.reviews.improvements.length > 0 && (
            <div>
              <h3>Pontos de melhoria mais recentes</h3>
              <ul className="improvements">
                {q.reviews.improvements.map((p, i) => (
                  <li key={i}>
                    {p.text} <span className="small">· conversa com {p.lead}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section className="card stack">
          <h2>Conversas avaliadas</h2>
          {q.reviewed.length === 0 ? (
            <p className="small">Nenhuma ainda.</p>
          ) : (
            <ul className="review-list">
              {q.reviewed.map((r) => (
                <li key={r.id}>
                  <div className="review-head">
                    <span className={`badge ${scoreTone(r.review.score)}`}>{r.review.score}/10</span>
                    <b>{r.name}</b>
                    <span className="small">
                      {r.ownerName ? `${r.ownerName} · ` : ""}chegou {formatDateTime(r.receivedAt)}
                    </span>
                    <ReviewButton operationId={operation.id} leadId={r.id} again />
                  </div>
                  <p>{r.review.summary}</p>
                  <div className="review-cols">
                    {r.review.strengths.length > 0 && (
                      <div>
                        <span className="small">Pontos fortes</span>
                        <ul>{r.review.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul>
                      </div>
                    )}
                    {r.review.improvements.length > 0 && (
                      <div>
                        <span className="small">Para melhorar</span>
                        <ul>{r.review.improvements.map((s, i) => <li key={i}>{s}</li>)}</ul>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {q.reviewable.length > 0 && (
            <>
              <h3>Aguardando avaliação</h3>
              <ul className="template-list">
                {q.reviewable.map((l) => (
                  <li key={l.id}>
                    <div>
                      <b>{l.name}</b>
                      <span className="meta">{l.ownerName ? `${l.ownerName} · ` : ""}chegou {formatDateTime(l.receivedAt)}</span>
                    </div>
                    <div className="template-meta">
                      <ReviewButton operationId={operation.id} leadId={l.id} />
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
