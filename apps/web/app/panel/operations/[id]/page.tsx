import Link from "next/link";
import { AutoRefresh } from "../../AutoRefresh";
import { DeleteLead } from "./DeleteLead";
import { notFound } from "next/navigation";
import { readAssistantSettings } from "@post-lead/core";
import { headers } from "next/headers";
import { requireOperation, requireUser } from "@/lib/auth";
import { clientLinkToken } from "@/lib/clientLink";
import { LastMessageCell } from "./LastMessageCell";
import { LeadSummary } from "./LeadSummary";
import { activationSummary, lastSevenDays, operationLeads, operationPeople, weeklyReports } from "@/lib/panelData";
import { formatDateTime, formatMoney, formatPhone, SOURCE_LABEL, STAGE_LABEL, TemperatureBadge } from "../../ui";
import { ClientLinkControl } from "./Controls";
import { ConnectWhatsApp } from "./ConnectWhatsApp";

export const dynamic = "force-dynamic";

const pct = (n: number | null) => (n === null ? "–" : `${n}%`);

export default async function OperationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const operation = await requireOperation(user.id, id);
  if (!operation) notFound();

  const [leads, team, week, reports, activation] = await Promise.all([
    operationLeads(operation),
    operationPeople(operation.id),
    lastSevenDays(operation.id),
    weeklyReports(operation.id),
    activationSummary(operation.id),
  ]);

  const origin = (await headers()).get("origin") ?? process.env.APP_URL ?? "";
  const clientUrl = `${origin}/c/${clientLinkToken(operation.id, operation.clientLinkVersion)}`;
  const late = leads.filter((l) => l.temperature === "late").length;

  return (
    <main className="page">
      <Link href="/panel" className="crumb">← Todos os clientes</Link>
      <div className="page-head">
        <div>
          <h1>{operation.name}</h1>
          <p className="muted">
            {operation.mode === "team" ? "Equipe de vendedores" : "Atendido pelo dono"} · responder em até {operation.firstResponseMinutes} min ·{" "}
            {operation.phoneNumberId ? "WhatsApp conectado" : "WhatsApp não conectado"}
          </p>
        </div>
        <div className="actions">
          <Link href={`/panel/operations/${operation.id}/assistant`} className="button secondary">
            IA de atendimento · {readAssistantSettings(operation.assistant)?.enabled ? "ligada" : "desligada"}
          </Link>
          <Link href={`/panel/operations/${operation.id}/campaigns`} className="button secondary">Campanhas</Link>
          <Link href={`/panel/operations/${operation.id}/quality`} className="button secondary">Qualidade do atendimento</Link>
          <Link href={`/panel/operations/${operation.id}/edit`} className="button secondary">Editar cliente</Link>
        </div>
      </div>

      <AutoRefresh />
      <div className="strip">
        <div><b>{week.leadsReceived}</b><span>leads em 7 dias</span></div>
        <div><b>{pct(week.contactedWithinMinuteRate)}</b><span>respondidos em até 1 min</span></div>
        <div>
          <b>{week.medianBusinessResponseMinutes === null ? "–" : `${week.medianBusinessResponseMinutes} min`}</b>
          <span>tempo de resposta da equipe</span>
        </div>
        <div><b>{week.repliedWithoutBusinessAnswer}</b><span>ficaram sem resposta</span></div>
        <div className={late ? "is-late" : undefined}><b>{late}</b><span>atrasados agora</span></div>
        <div>
          <b>{week.stages.won}</b>
          <span>vendas em 7 dias{week.wonValueCents > 0 && <> · {formatMoney(week.wonValueCents)}</>}</span>
        </div>
      </div>

      <div className="grid grid-2">
        <section className="card">
          <h2>Leads</h2>
          {leads.length === 0 ? (
            <div className="empty-state">
              <p className="muted">
                {operation.phoneNumberId
                  ? "Nenhum lead ainda. Assim que alguém escrever para o WhatsApp do cliente, ele aparece aqui."
                  : "Conecte o WhatsApp do cliente ao lado para começar a receber os leads."}
              </p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="leads">
                <thead>
                  <tr><th>Lead</th><th>Situação</th><th>Etapa</th><th>Última mensagem</th><th>Responsável</th></tr>
                </thead>
                <tbody>
                  {leads.map((lead) => (
                    <tr key={lead.id} className={`t-${lead.temperature}`}>
                      <td>
                        <span className="lead-name nowrap">{lead.contactName ?? "Sem nome"}</span>
                        <span className="meta num nowrap">{formatPhone(lead.contactPhone)}</span>
                        <span className="meta">
                          {lead.source === "whatsapp" ? "Direto no WhatsApp" : SOURCE_LABEL[lead.source] ?? lead.source}
                          {lead.campaign && ` · ${lead.campaign}`}
                          {lead.knownContact && " · já era contato"}
                        </span>
                        <span className="meta num nowrap">chegou {formatDateTime(lead.receivedAt)}</span>
                        {lead.handoffSummary ? (
                          <span className="meta">
                            <LeadSummary name={lead.contactName ?? formatPhone(lead.contactPhone)} label={lead.assistantLabel} summary={lead.handoffSummary} />
                          </span>
                        ) : (
                          lead.assistantLabel && <span className="meta">{lead.assistantLabel}</span>
                        )}
                      </td>
                      <td><TemperatureBadge value={lead.temperature} /></td>
                      <td>
                        {STAGE_LABEL[lead.stage] ?? lead.stage}
                        {lead.saleValueCents ? <span className="meta num nowrap">{formatMoney(lead.saleValueCents)}</span> : null}
                      </td>
                      <td className="last-message">
                        <LastMessageCell message={lead.lastMessage} />
                      </td>
                      <td>
                        {lead.ownerName ?? <span className="small">–</span>}
                        <span className="meta"><DeleteLead operationId={operation.id} leadId={lead.id} name={lead.contactName ?? "este lead"} /></span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <aside className="panel">
          <section className="stack">
            <h2>WhatsApp do cliente</h2>
            <ul className="list">
              <li>
                <span>Número</span>
                <span className="small">
                  {operation.displayPhone ?? operation.phoneNumberId ?? "não conectado"}
                  {operation.coexistence ? " · no app WhatsApp Business" : ""}
                </span>
              </li>
              {operation.whatsappConnectedAt && (
                <li>
                  <span>Conectado em</span>
                  <span className="small">{formatDateTime(operation.whatsappConnectedAt)}</span>
                </li>
              )}
              {operation.coexistence && (
                <li>
                  <span>Contatos e histórico</span>
                  <span className="small">{operation.historySyncRequestedAt ? "pedidos à Meta" : "não pedidos"}</span>
                </li>
              )}
            </ul>
            {process.env.NEXT_PUBLIC_META_APP_ID && process.env.NEXT_PUBLIC_META_ES_CONFIG_ID ? (
              <ConnectWhatsApp
                operationId={operation.id}
                appId={process.env.NEXT_PUBLIC_META_APP_ID}
                configId={process.env.NEXT_PUBLIC_META_ES_CONFIG_ID}
                apiVersion={process.env.GRAPH_API_VERSION ?? "v25.0"}
                connected={Boolean(operation.whatsappConnectedAt)}
              />
            ) : (
              <p className="small">A conexão pelo painel ainda não está configurada neste ambiente.</p>
            )}
          </section>

          <section>
            <h2>{operation.mode === "solo" ? "Quem recebe os avisos" : "Equipe"}</h2>
            <ul className="list">
              {team.map((p) => (
                <li key={p.id}>
                  <span>{p.name}{!p.active && <span className="small"> (inativo)</span>}</span>
                  <span className="small">{operation.mode === "solo" ? "Dono" : p.role === "manager" ? "Gestor" : "Vendedor"} · <span className="num">{formatPhone(p.whatsappNumber)}</span></span>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h2>Link de acompanhamento</h2>
            <ClientLinkControl operationId={operation.id} url={clientUrl} />
          </section>

          <section>
            <h2>Antes e depois</h2>
            <ul className="list">
              <li>
                <span>Histórico de 180 dias</span>
                <span className="small">
                  {activation.historyDeclined
                    ? "não compartilhado"
                    : activation.historyMessages
                      ? `${activation.historyMessages} mensagens${activation.historySince ? ` desde ${formatDateTime(activation.historySince).slice(0, 5)}` : ""}`
                      : "ainda não recebido"}
                </span>
              </li>
              {activation.before && (
                <li>
                  <span>Antes da ferramenta</span>
                  <span className="small">
                    {activation.before.medianResponseMinutes === null ? "–" : `resposta em ${activation.before.medianResponseMinutes} min`}
                    {activation.before.unansweredRate !== null && ` · ${activation.before.unansweredRate}% sem resposta`}
                  </span>
                </li>
              )}
              <li><span>Contatos que não viram lead</span><span className="small">{activation.knownContacts}</span></li>
              <li><span>Marcados como “Não é lead”</span><span className="small">{activation.ignored}</span></li>
            </ul>
          </section>

          <section>
            <h2>Relatórios semanais</h2>
            {reports.length === 0 ? (
              <p className="small">O primeiro sai na próxima segunda às 8h.</p>
            ) : (
              <ul className="list">
                {reports.map((r) => (
                  <li key={r.createdAt.toISOString()}>
                    <span>{formatDateTime(r.createdAt)}</span>
                    <span className="small">
                      {r.report ? `${r.report.leadsReceived} leads · ${r.report.stages.won} ganhos` : "–"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </main>
  );
}
