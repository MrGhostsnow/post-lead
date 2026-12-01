import { createTemplateManager, TEMPLATE_DEFINITIONS, type TemplateStatus } from "@post-lead/core";
import { agencyIdsFor, requireUser } from "@/lib/auth";
import { clientTemplateStatuses, connectedClients, libraryFor } from "@/lib/templateAccounts";
import { NewTemplateForm } from "./NewTemplateForm";
import { SyncClientsButton, TemplateButtons } from "./TemplateButtons";

export const dynamic = "force-dynamic";
export const metadata = { title: "Modelos de mensagem · Post Lead" };

const STATUS_LABEL: Record<string, string> = {
  APPROVED: "Aprovado",
  PENDING: "Em análise",
  REJECTED: "Rejeitado",
  PAUSED: "Pausado",
  DISABLED: "Desativado",
  IN_APPEAL: "Em recurso",
};
const STATUS_TONE: Record<string, string> = { APPROVED: "t-ok", PENDING: "t-waiting", REJECTED: "t-late", PAUSED: "t-late", DISABLED: "t-closed" };

function StatusBadge({ status }: { status?: string }) {
  if (!status) return <span className="badge t-closed">Não enviado</span>;
  return <span className={`badge ${STATUS_TONE[status] ?? "t-closed"}`}>{STATUS_LABEL[status] ?? status}</span>;
}

export default async function TemplatesPage() {
  const user = await requireUser();
  const agencies = await agencyIdsFor(user.id);
  const [library, clients] = await Promise.all([libraryFor(agencies), connectedClients(agencies)]);
  const statuses = await clientTemplateStatuses(clients);

  // The agency's own account holds the system templates sent to the team.
  let agencyTemplates: TemplateStatus[] = [];
  if (process.env.META_ACCESS_TOKEN && process.env.TOOL_WABA_ID) {
    try {
      const manager = createTemplateManager({ accessToken: process.env.META_ACCESS_TOKEN, apiVersion: process.env.GRAPH_API_VERSION ?? "v25.0" });
      agencyTemplates = await manager.list(process.env.TOOL_WABA_ID);
    } catch {
      agencyTemplates = [];
    }
  }
  const systemLead = TEMPLATE_DEFINITIONS.filter((t) => t.audience === "lead");
  const systemTeam = TEMPLATE_DEFINITIONS.filter((t) => t.audience === "team");

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1>Modelos de mensagem</h1>
          <p className="muted">
            Mensagens que os clientes podem mandar para os leads depois de 24 horas sem conversa, como retornos e ofertas.
            Vocês escrevem aqui uma vez; o Post Lead envia para aprovação na conta de cada cliente, e no cadastro do cliente
            vocês escolhem quais usar.
          </p>
        </div>
      </div>

      <div className="grid">
        <section className="card">
          <h2>Novo modelo</h2>
          <NewTemplateForm clientCount={clients.length} />
        </section>

        <section className="card stack">
          <div className="section-head">
            <h2>Modelos da agência</h2>
            {clients.length > 0 && <SyncClientsButton />}
          </div>
          {library.length === 0 ? (
            <p className="small">Nenhum modelo criado ainda. Os retornos padrão do sistema (abaixo) já estão disponíveis para todos os clientes.</p>
          ) : (
            <ul className="template-list">
              {library.map((t) => (
                <li key={t.id}>
                  <div>
                    <span className="code">{t.name}</span>
                    <p>{t.body.replaceAll("{{1}}", t.example ?? "Maria")}</p>
                    {t.buttons.length > 0 && <span className="small">Botões: {t.buttons.join(" · ")}</span>}
                  </div>
                  <div className="client-status">
                    {statuses.length === 0 ? (
                      <span className="small">Vai para os clientes ao conectar</span>
                    ) : (
                      statuses.map((c) => (
                        <div key={c.operationId}>
                          <span className="small">{c.name}</span>
                          {c.error ? <span className="badge t-closed">Sem leitura</span> : <StatusBadge status={c.templates.find((m) => m.name === t.name)?.status} />}
                        </div>
                      ))
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <details className="card system-templates">
          <summary>
            <h2>Modelos do sistema</h2>
            <span className="small">Usados automaticamente pelo Post Lead; vocês não precisam mexer</span>
          </summary>

          <h3 className="sub">Para os leads · na conta de cada cliente</h3>
          <ul className="template-list">
            {systemLead.map((d) => (
              <li key={d.name}>
                <div>
                  <span className="code">{d.name}</span>
                  <p>{d.body}</p>
                </div>
                <div className="client-status">
                  {statuses.map((c) => (
                    <div key={c.operationId}>
                      <span className="small">{c.name}</span>
                      <StatusBadge status={c.templates.find((m) => m.name === d.name)?.status} />
                    </div>
                  ))}
                </div>
              </li>
            ))}
          </ul>

          <h3 className="sub">Para o dono e a equipe · na conta da agência</h3>
          <ul className="template-list">
            {systemTeam.map((d) => (
              <li key={d.name}>
                <div>
                  <span className="code">{d.name}</span>
                  <p>{d.body}</p>
                </div>
                <div className="client-status">
                  <StatusBadge status={agencyTemplates.find((m) => m.name === d.name)?.status} />
                </div>
              </li>
            ))}
          </ul>
          <TemplateButtons />
        </details>
      </div>
    </main>
  );
}
