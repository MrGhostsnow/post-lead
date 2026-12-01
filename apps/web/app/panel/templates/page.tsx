import Link from "next/link";
import { TEMPLATE_DEFINITIONS, type TemplateStatus } from "@post-lead/core";
import { requireUser } from "@/lib/auth";
import { templateAccounts, templateManagerFor } from "@/lib/templateAccounts";
import { NewTemplateForm } from "./NewTemplateForm";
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
const STATUS_TONE: Record<string, string> = { APPROVED: "t-ok", PENDING: "t-waiting", REJECTED: "t-late", PAUSED: "t-late", DISABLED: "t-closed" };
const CATEGORY_LABEL: Record<string, string> = { MARKETING: "Marketing", UTILITY: "Utilidade", AUTHENTICATION: "Autenticação" };

const SYSTEM = new Set(TEMPLATE_DEFINITIONS.map((t) => t.name));
const META_SAMPLES = /^(hello_world|jaspers_market_|post_lead_demo_)/;

export default async function TemplatesPage({ searchParams }: { searchParams: Promise<{ conta?: string }> }) {
  const user = await requireUser();
  const { conta } = await searchParams;
  const accounts = await templateAccounts(user.id);

  if (accounts.length === 0) {
    return (
      <main className="page">
        <div className="page-head"><div><h1>Modelos de mensagem</h1></div></div>
        <div className="empty-state">
          <h2>Nenhuma conta de WhatsApp disponível</h2>
          <p className="muted">Conecte o WhatsApp de um cliente pela página dele para criar modelos na conta dele.</p>
        </div>
      </main>
    );
  }

  const selected = accounts.find((a) => a.id === conta) ?? accounts[0]!;
  let templates: TemplateStatus[] = [];
  let loadError: string | null = null;
  try {
    const target = await templateManagerFor(user.id, selected.id);
    templates = target ? await target.manager.list(selected.wabaId) : [];
  } catch (error) {
    loadError = (error as Error).message;
  }

  const custom = templates.filter((t) => !SYSTEM.has(t.name) && !META_SAMPLES.test(t.name)).sort((a, b) => a.name.localeCompare(b.name));
  const system = TEMPLATE_DEFINITIONS.filter((t) => (selected.kind === "agency" ? true : t.audience === "lead"));

  return (
    <main className="page">
      <div className="page-head">
        <div>
          <h1>Modelos de mensagem</h1>
          <p className="muted">
            Fora das 24 horas depois da última mensagem da pessoa, o WhatsApp só deixa enviar textos aprovados pela Meta.
            Escreva aqui, envie para aprovação e acompanhe o status.
          </p>
        </div>
      </div>

      {accounts.length > 1 && (
        <nav className="tabs" aria-label="Conta do WhatsApp">
          {accounts.map((a) => (
            <Link key={a.id} href={`/panel/templates?conta=${a.id}`} className="tab" aria-current={a.id === selected.id ? "page" : undefined}>
              {a.kind === "agency" ? "Agência" : a.label}
            </Link>
          ))}
        </nav>
      )}

      <div className="grid">
        <section className="card">
          <h2>Novo modelo</h2>
          <NewTemplateForm
            key={selected.id}
            accounts={accounts.map(({ id, label, kind }) => ({ id, label, kind }))}
            defaultAccount={selected.id}
          />
        </section>

        <section className="card stack">
          <div className="section-head">
            <h2>Seus modelos · {selected.kind === "agency" ? "Agência" : selected.label}</h2>
            <span className="small">{custom.length} {custom.length === 1 ? "modelo" : "modelos"}</span>
          </div>
          {loadError && <p className="error">Não foi possível ler os modelos na Meta: {loadError}</p>}
          {custom.length === 0 ? (
            <p className="small">Nenhum modelo criado por vocês nesta conta ainda.</p>
          ) : (
            <ul className="template-list">
              {custom.map((t) => (
                <li key={`${t.name}-${t.language}`}>
                  <div>
                    <span className="code">{t.name}</span>
                    {t.body && <p>{t.body}</p>}
                  </div>
                  <div className="template-meta">
                    <span className={`badge ${STATUS_TONE[t.status] ?? "t-closed"}`}>{STATUS_LABEL[t.status] ?? t.status}</span>
                    <span className="small">{CATEGORY_LABEL[t.category ?? ""] ?? t.category}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <details className="card system-templates">
          <summary>
            <h2>Modelos do sistema</h2>
            <span className="small">
              {system.length} usados automaticamente pelo Post Lead ·{" "}
              {system.filter((d) => templates.find((m) => m.name === d.name)?.status === "APPROVED").length} aprovados
            </span>
          </summary>
          <ul className="template-list">
            {system.map((d) => {
              const meta = templates.find((m) => m.name === d.name && m.language === d.language);
              return (
                <li key={d.name}>
                  <div>
                    <span className="code">{d.name}</span>
                    <p>{d.body}</p>
                  </div>
                  <div className="template-meta">
                    <span className={`badge ${meta ? STATUS_TONE[meta.status] ?? "t-closed" : "t-closed"}`}>
                      {meta ? STATUS_LABEL[meta.status] ?? meta.status : "Não criado"}
                    </span>
                    <span className="small">{d.audience === "team" ? "Para a equipe" : "Para o lead"}</span>
                  </div>
                </li>
              );
            })}
          </ul>
          {selected.kind === "agency" && <TemplateButtons />}
        </details>
      </div>
    </main>
  );
}
