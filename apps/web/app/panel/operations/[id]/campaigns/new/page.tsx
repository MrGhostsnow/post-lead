import Link from "next/link";
import { notFound } from "next/navigation";
import {
  DEFAULT_CAMPAIGN_RULES,
  EXCLUSION_LABEL,
  estimatedCostBRL,
  readAudience,
  STAGE_LABEL,
  type CampaignStage,
  type ExclusionReason,
} from "@post-lead/core";
import { previewAudience } from "@post-lead/services";
import { requireOperation, requireUser } from "@/lib/auth";
import { campaignTemplates } from "@/lib/campaignTemplates";
import { getDb } from "@/lib/server";
import { ConfirmCampaign } from "./ConfirmCampaign";

export const dynamic = "force-dynamic";
export const metadata = { title: "Nova campanha · Post Lead" };

type Search = { name?: string; template?: string; stages?: string | string[]; origin?: string; days?: string; dailyLimit?: string };

const STAGES: CampaignStage[] = ["no_reply", "lost", "in_progress", "won", "new"];
const DAYS = [
  { value: "30", label: "Últimos 30 dias" },
  { value: "90", label: "Últimos 90 dias" },
  { value: "180", label: "Últimos 6 meses" },
  { value: "365", label: "Último ano" },
  { value: "", label: "Qualquer data" },
];
const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export default async function NewCampaignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const [{ id }, search] = await Promise.all([params, searchParams]);
  const user = await requireUser();
  const operation = await requireOperation(user.id, id);
  if (!operation) notFound();

  const touched = search.stages !== undefined || search.template !== undefined;
  const stages = touched ? [search.stages ?? []].flat() : ["no_reply", "lost"];
  const days = search.days ?? "90";
  const audience = readAudience({ stages, origin: search.origin ?? "all", receivedWithinDays: Number(days) || null });
  const dailyLimit = search.dailyLimit ?? "250";
  const name = search.name ?? "";

  const [{ templates, statusKnown }, { preview }] = await Promise.all([
    campaignTemplates(operation),
    previewAudience(getDb(), operation.id, audience),
  ]);
  const usable = templates.filter((t) => !t.problem);
  const template = templates.find((t) => t.name === search.template) ?? usable[0] ?? null;
  const excluded = Object.entries(preview.excluded) as [ExclusionReason, number][];
  const limit = Math.max(1, Number(dailyLimit) || 250);
  const daysToSend = Math.ceil(preview.eligible / limit);

  return (
    <main className="page">
      <Link href={`/panel/operations/${operation.id}/campaigns`} className="crumb">← Campanhas de {operation.name}</Link>
      <div className="page-head">
        <div>
          <h1>Nova campanha</h1>
          <p className="muted">
            Uma mensagem aprovada pela Meta enviada aos leads que já conversaram com {operation.name}. Quem responder volta para o
            atendimento normal, com aviso para o responsável.
          </p>
        </div>
      </div>

      {!operation.phoneNumberId && <p className="notice">Conecte o WhatsApp deste cliente antes de criar campanhas.</p>}

      <div className="campaign-layout">
        <form method="get" className="card stack">
          <h2>1. Mensagem e público</h2>
          <label className="field">
            <span>Nome da campanha</span>
            <input name="name" defaultValue={name} placeholder="Oferta de dezembro" maxLength={80} />
            <small>Só para vocês identificarem no painel.</small>
          </label>

          <fieldset className="field">
            <span>Modelo de mensagem</span>
            {templates.length === 0 ? (
              <p className="small">
                Nenhum modelo de marketing na biblioteca. Crie um em <Link href="/panel/templates">Modelos de mensagem</Link> com um botão
                como “Não quero receber”.
              </p>
            ) : (
              <div className="template-choices">
                {templates.map((t) => (
                  <label key={t.name} className={`template-choice${t.problem ? " is-disabled" : ""}`}>
                    <input type="radio" name="template" value={t.name} defaultChecked={t.name === template?.name} disabled={Boolean(t.problem)} />
                    <span>
                      <span className="code">{t.name}</span>
                      <span className="template-choice-body">{t.body.replaceAll("{{1}}", t.example ?? "Maria")}</span>
                      {t.buttons.length > 0 && <span className="small">Botões: {t.buttons.join(" · ")}</span>}
                      {t.problem && <span className="error small">{t.problem}</span>}
                    </span>
                  </label>
                ))}
              </div>
            )}
            {!statusKnown && <small>Não foi possível conferir a aprovação dos modelos na conta do cliente agora.</small>}
          </fieldset>

          <fieldset className="field">
            <span>Etapas do lead</span>
            <div className="checks">
              {STAGES.map((s) => (
                <label key={s}>
                  <input type="checkbox" name="stages" value={s} defaultChecked={stages.includes(s)} /> {STAGE_LABEL[s]}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="row">
            <label className="field">
              <span>Origem</span>
              <select name="origin" defaultValue={audience.origin}>
                <option value="all">Todas</option>
                <option value="ad">Só de anúncio</option>
                <option value="direct">Só sem anúncio</option>
              </select>
            </label>
            <label className="field">
              <span>Chegaram</span>
              <select name="days" defaultValue={days}>
                {DAYS.map((d) => (
                  <option key={d.value} value={d.value}>{d.label}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Máximo por dia</span>
              <input name="dailyLimit" type="number" min={1} max={10000} defaultValue={dailyLimit} />
            </label>
          </div>
          <small className="small">
            O máximo por dia vale para todas as campanhas do cliente. Contas novas na Meta começam com limite baixo; 250 por dia é um
            começo seguro.
          </small>
          <div>
            <button className="button secondary" type="submit">Atualizar público</button>
          </div>
        </form>

        <section className="card stack campaign-summary">
          <h2>2. Conferir e enviar</h2>
          <div className="stats">
            <div className="stat"><b>{preview.eligible}</b><span>leads recebem</span></div>
            <div className="stat"><b>{brl.format(estimatedCostBRL(preview.eligible))}</b><span>custo estimado na Meta</span></div>
            <div className="stat"><b>{preview.eligible ? `${daysToSend} ${daysToSend === 1 ? "dia" : "dias"}` : "–"}</b><span>para enviar tudo</span></div>
          </div>

          {excluded.length > 0 && (
            <div>
              <h3>Ficam de fora</h3>
              <ul className="plain-list small">
                {excluded.map(([reason, n]) => (
                  <li key={reason}>
                    <span>{EXCLUSION_LABEL[reason]}</span> <b className="num">{n}</b>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <ul className="plain-list small rules">
            <li>Cobrança da Meta por mensagem entregue (R$ 0,32 cada, tabela de outubro/2026), no cartão da conta do cliente.</li>
            <li>Envio só dentro do horário de atendimento (sem horário cadastrado: 8h às 20h).</li>
            <li>Cada lead recebe no máximo uma campanha a cada {DEFAULT_CAMPAIGN_RULES.frequencyDays} dias.</li>
            <li>Quem tocar em sair, responder SAIR ou PARAR não recebe mais campanhas.</li>
            <li>A campanha pausa sozinha se mais de 5% saírem da lista ou se a Meta recusar o modelo.</li>
          </ul>

          {template && operation.phoneNumberId ? (
            <ConfirmCampaign
              operationId={operation.id}
              hidden={{ name, template: template.name, origin: audience.origin, days, dailyLimit, stages: audience.stages }}
              templateName={template.name}
              eligible={preview.eligible}
              cost={brl.format(estimatedCostBRL(preview.eligible))}
              changed={template.name !== search.template && touched}
            />
          ) : (
            <p className="small">Escolha um modelo aprovado para continuar.</p>
          )}
        </section>
      </div>
    </main>
  );
}
