import Link from "next/link";
import { notFound } from "next/navigation";
import { canSendCampaignNow, EXCLUSION_LABEL, estimatedCostBRL, type ExclusionReason } from "@post-lead/core";
import { and, campaigns, eq } from "@post-lead/db";
import { campaignRecipientList, campaignReports } from "@post-lead/services";
import { requireOperation, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/server";
import { AutoRefresh } from "../../../../AutoRefresh";
import { formatDateTime } from "../../../../ui";
import { CampaignControls } from "../Controls";
import { CampaignStatusBadge, pct, RECIPIENT_LABEL } from "../shared";

export const dynamic = "force-dynamic";
export const metadata = { title: "Campanha · Post Lead" };

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

function skipLabel(reason: string | null) {
  if (reason === "cancelled") return "Campanha encerrada";
  return (reason && EXCLUSION_LABEL[reason as ExclusionReason]) || "";
}

export default async function CampaignPage({ params }: { params: Promise<{ id: string; campaignId: string }> }) {
  const { id, campaignId } = await params;
  const user = await requireUser();
  const operation = await requireOperation(user.id, id);
  if (!operation) notFound();

  const db = getDb();
  const [campaign] = await db.select().from(campaigns).where(and(eq(campaigns.id, campaignId), eq(campaigns.operationId, operation.id)));
  if (!campaign) notFound();
  const [reports, recipients] = await Promise.all([campaignReports(db, [campaign.id]), campaignRecipientList(db, campaign.id)]);
  const r = reports.get(campaign.id) ?? { recipients: 0, pending: 0, sent: 0, delivered: 0, read: 0, replied: 0, optedOut: 0, failed: 0, skipped: 0, won: 0 };
  const waitingForHours = campaign.status === "sending" && r.pending > 0 && !canSendCampaignNow(new Date(), operation.businessHours);

  const funnel = [
    { label: "Enviadas", value: r.sent, of: r.recipients },
    { label: "Entregues", value: r.delivered, of: r.sent },
    { label: "Lidas", value: r.read, of: r.sent },
    { label: "Responderam", value: r.replied, of: r.sent },
    { label: "Vendas depois", value: r.won, of: r.sent },
  ];

  return (
    <main className="page">
      <Link href={`/panel/operations/${operation.id}/campaigns`} className="crumb">← Campanhas de {operation.name}</Link>
      <div className="page-head">
        <div>
          <h1>{campaign.name}</h1>
          <p className="muted">
            <CampaignStatusBadge status={campaign.status} /> · criada {formatDateTime(campaign.createdAt)}
            {campaign.createdBy ? ` por ${campaign.createdBy}` : ""} · até {campaign.dailyLimit} por dia
          </p>
        </div>
        <CampaignControls operationId={operation.id} campaignId={campaign.id} status={campaign.status} />
      </div>
      {campaign.status === "sending" && <AutoRefresh />}

      {campaign.status === "paused" && campaign.pausedReason && <p className="error-box">{campaign.pausedReason}</p>}
      {waitingForHours && <p className="notice">Fora do horário de envio. A campanha continua sozinha quando o horário abrir.</p>}

      <div className="grid">
        <section className="card stack">
          <div className="stats">
            {funnel.map((f) => (
              <div className="stat" key={f.label}>
                <b>{f.value}</b>
                <span>
                  {f.label}
                  {f.label !== "Enviadas" ? ` · ${pct(f.value, f.of)}` : ` de ${f.of}`}
                </span>
              </div>
            ))}
          </div>
          <p className="small">
            {r.pending > 0 ? `${r.pending} na fila. ` : ""}
            {r.optedOut} {r.optedOut === 1 ? "saiu" : "saíram"} da lista ({pct(r.optedOut, r.sent)}) · {r.failed} não{" "}
            {r.failed === 1 ? "entregue" : "entregues"} · {r.skipped} não {r.skipped === 1 ? "enviada" : "enviadas"}. Custo estimado até
            agora: {brl.format(estimatedCostBRL(r.delivered))}.
          </p>
          <details>
            <summary className="small">Mensagem enviada</summary>
            <p className="quote">{campaign.templateBody.replaceAll("{{1}}", "[nome]")}</p>
            {campaign.buttons.length > 0 && <p className="small">Botões: {campaign.buttons.join(" · ")}</p>}
          </details>
        </section>

        <section className="card stack">
          <h2>Leads</h2>
          <p className="small">Quem respondeu aparece primeiro. A resposta entra no atendimento normal, com aviso ao responsável.</p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Lead</th>
                  <th>Situação</th>
                  <th>Enviada</th>
                  <th>Respondeu</th>
                </tr>
              </thead>
              <tbody>
                {recipients.map((x) => (
                  <tr key={x.id}>
                    <td>
                      <b>{x.name ?? "Sem nome"}</b>
                      <div className="small num">{x.phone}</div>
                    </td>
                    <td>
                      {x.optedOutAt ? <span className="badge t-late">Saiu da lista</span> : RECIPIENT_LABEL[x.status] ?? x.status}
                      {x.status === "skipped" && <div className="small">{skipLabel(x.skipReason)}</div>}
                      {x.status === "failed" && x.error && <div className="small">{x.error}</div>}
                    </td>
                    <td className="num">{x.sentAt ? formatDateTime(x.sentAt) : "–"}</td>
                    <td className="num">{x.repliedAt ? formatDateTime(x.repliedAt) : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {r.recipients > recipients.length && <p className="small">Mostrando {recipients.length} de {r.recipients}.</p>}
        </section>
      </div>
    </main>
  );
}
