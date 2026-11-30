import { createTemplateManager, TEMPLATE_DEFINITIONS, type TemplateStatus } from "@post-lead/core";
import { requireUser } from "@/lib/auth";
import { formatDateTime } from "../ui";
import { TemplateButtons } from "./TemplateButtons";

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

const AUDIENCE_LABEL = { team: "Equipe", lead: "Lead" } as const;

export default async function TemplatesPage() {
  await requireUser();
  const accessToken = process.env.META_ACCESS_TOKEN;
  const wabaId = process.env.TOOL_WABA_ID;

  let onMeta: TemplateStatus[] = [];
  let loadError: string | null = null;
  if (accessToken && wabaId) {
    try {
      const manager = createTemplateManager({ accessToken, apiVersion: process.env.GRAPH_API_VERSION ?? "v25.0" });
      onMeta = await manager.list(wabaId);
    } catch (error) {
      loadError = (error as Error).message;
    }
  }

  const known = new Set(TEMPLATE_DEFINITIONS.map((t) => t.name));
  const demos = onMeta.filter((t) => t.name.startsWith("post_lead_demo_")).sort((a, b) => b.name.localeCompare(a.name));

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1>Modelos de mensagem</h1>
          <p className="muted">
            Mensagens que a ferramenta envia fora da janela de 24 horas. São criadas na conta do WhatsApp pela API da
            Meta e só podem ser usadas depois de aprovadas.
          </p>
        </div>
      </div>

      {!accessToken || !wabaId ? (
        <section className="card">
          <p className="empty">Conta do WhatsApp da ferramenta não configurada (META_ACCESS_TOKEN e TOOL_WABA_ID).</p>
        </section>
      ) : (
        <div className="grid">
          <section className="card stack">
            <p className="small">
              Conta do WhatsApp Business <span className="code">{wabaId}</span> · atualizado {formatDateTime(new Date())}
            </p>
            <TemplateButtons />
            {loadError && <p className="error">Não foi possível ler os modelos: {loadError}</p>}
          </section>

          <section className="card stack">
            <h2>Modelos da ferramenta</h2>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Nome</th>
                    <th>Para</th>
                    <th>Texto</th>
                    <th>Status na Meta</th>
                  </tr>
                </thead>
                <tbody>
                  {TEMPLATE_DEFINITIONS.map((t) => {
                    const meta = onMeta.find((m) => m.name === t.name && m.language === t.language);
                    return (
                      <tr key={t.name}>
                        <td className="code">{t.name}</td>
                        <td>{AUDIENCE_LABEL[t.audience]}</td>
                        <td>{t.body}</td>
                        <td>{meta ? STATUS_LABEL[meta.status] ?? meta.status : "Não criado"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {demos.length > 0 && (
            <section className="card stack">
              <h2>Modelos de demonstração</h2>
              <ul className="list">
                {demos.map((t) => (
                  <li key={t.name}>
                    <span className="code">{t.name}</span>
                    <span>{STATUS_LABEL[t.status] ?? t.status}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {onMeta.some((t) => !known.has(t.name) && !t.name.startsWith("post_lead_demo_")) && (
            <p className="small">
              A conta também tem outros modelos que não são da ferramenta (por exemplo, os de exemplo da Meta).
            </p>
          )}
        </div>
      )}
    </main>
  );
}
