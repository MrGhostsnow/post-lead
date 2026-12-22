import Link from "next/link";
import { AutoRefresh } from "../../AutoRefresh";
import { notFound } from "next/navigation";
import { readAssistantSettings } from "@post-lead/core";
import { headers } from "next/headers";
import { requireOperation, requireUser } from "@/lib/auth";
import { clientLinkToken } from "@/lib/clientLink";
import { LeadPanel, QueueCard, QueueRow } from "./Queue";
import { activationSummary, lastSevenDays, leadConversation, operationLeads, operationPeople, weeklyReports } from "@/lib/panelData";
import { formatDateTime, formatMoney, formatPhone } from "../../ui";
import { ClientLinkControl } from "./Controls";
import { ConnectWhatsApp } from "./ConnectWhatsApp";

export const dynamic = "force-dynamic";

const pct = (n: number | null) => (n === null ? "–" : `${n}%`);

export default async function OperationPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ lead?: string }>;
}) {
  const { id } = await params;
  const { lead: leadParam } = await searchParams;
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

  // The queue: who is owed an answer, longest wait first; then the assistant's; then the rest.
  const owed = leads.filter((l) => l.waitingSince).sort((a, b) => a.waitingSince!.getTime() - b.waitingSince!.getTime());
  const withAi = leads.filter((l) => !l.waitingSince && l.assistantActive && l.temperature !== "closed");
  const ongoing = leads.filter((l) => !l.waitingSince && !l.assistantActive && l.temperature !== "closed");
  const closed = leads.filter((l) => l.temperature === "closed").slice(0, 10);
  const selected = leads.find((l) => l.id === leadParam) ?? owed[0] ?? leads[0] ?? null;
  const conversation = selected ? await leadConversation(operation.id, selected.id) : [];
  const now = Date.now();
  const leadHref = (leadId: string) => `/panel/operations/${operation.id}?lead=${leadId}`;

  return (
    <main className="page">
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
          <Link href={`/panel/operations/${operation.id}/edit`} className="button secondary">Configurar</Link>
        </div>
      </div>

      <AutoRefresh />
      <div className="strip">
        <div><b>{week.leadsReceived}</b><span>leads em 7 dias</span></div>
        <div><b>{pct(week.contactedWithinMinuteRate)}</b><span>respondidos em até 1 min</span></div>
        <div>
          <b>{week.medianBusinessResponseMinutes === null ? "–" : `${Math.round(week.medianBusinessResponseMinutes)} min`}</b>
          <span>tempo de resposta da equipe</span>
        </div>
        <div><b>{week.repliedWithoutBusinessAnswer}</b><span>ficaram sem resposta</span></div>
        <div className={late ? "is-late" : undefined}><b>{late}</b><span>atrasados agora</span></div>
        <div>
          <b>{week.stages.won}</b>
          <span>vendas em 7 dias{week.wonValueCents > 0 && <> · {formatMoney(week.wonValueCents)}</>}</span>
        </div>
      </div>

      <div className="queue-layout">
        <section className="queue" aria-label="Leads">
          {leads.length === 0 ? (
            <div className="empty-state">
              <p className="muted">
                {operation.phoneNumberId
                  ? "Nenhum lead ainda. Assim que alguém escrever para o WhatsApp do cliente, ele aparece aqui."
                  : "Conecte o WhatsApp do cliente, mais abaixo nesta página, para começar a receber os leads."}
              </p>
            </div>
          ) : (
            <>
              <div className="queue-head">
                <h2>Precisam de resposta agora</h2>
                <span className="small">{owed.length ? "quem espera há mais tempo primeiro" : ""}</span>
              </div>
              {owed.length === 0 ? (
                <p className="queue-empty">Ninguém esperando resposta agora.</p>
              ) : (
                <div className="queue-cards">
                  {owed.map((l) => (
                    <QueueCard key={l.id} lead={l} href={leadHref(l.id)} selected={selected?.id === l.id} now={now} />
                  ))}
                </div>
              )}

              {withAi.length > 0 && (
                <>
                  <h2>Com a IA agora</h2>
                  <div className="queue-rows">
                    {withAi.map((l) => <QueueRow key={l.id} lead={l} href={leadHref(l.id)} selected={selected?.id === l.id} />)}
                  </div>
                </>
              )}

              {ongoing.length > 0 && (
                <>
                  <h2>Em atendimento</h2>
                  <div className="queue-rows">
                    {ongoing.map((l) => <QueueRow key={l.id} lead={l} href={leadHref(l.id)} selected={selected?.id === l.id} />)}
                  </div>
                </>
              )}

              {closed.length > 0 && (
                <>
                  <h2>Encerrados</h2>
                  <div className="queue-rows">
                    {closed.map((l) => <QueueRow key={l.id} lead={l} href={leadHref(l.id)} selected={selected?.id === l.id} />)}
                  </div>
                </>
              )}
            </>
          )}
        </section>

        {selected && (
          <LeadPanel operationId={operation.id} lead={selected} conversation={conversation} now={now} />
        )}
      </div>

      <h2 className="section-title">Cliente e conta</h2>
      <div className="info-grid">
        <section className="card stack">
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

        <section className="card">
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

        <section className="card">
            <h2>Link de acompanhamento</h2>
            <ClientLinkControl operationId={operation.id} url={clientUrl} />
        </section>

        <section className="card">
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
                    {activation.before.medianResponseMinutes === null ? "–" : `resposta em ${Math.round(activation.before.medianResponseMinutes)} min`}
                    {activation.before.unansweredRate !== null && ` · ${activation.before.unansweredRate}% sem resposta`}
                  </span>
                </li>
              )}
              <li><span>Contatos que não viram lead</span><span className="small">{activation.knownContacts}</span></li>
              <li><span>Marcados como “Não é lead”</span><span className="small">{activation.ignored}</span></li>
            </ul>
        </section>

        <section className="card">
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
      </div>
    </main>
  );
}
