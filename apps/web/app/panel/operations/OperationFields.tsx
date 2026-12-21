// Subpath: this file renders inside client forms; the package root pulls in node:crypto.
import { CRITERION_LABEL, OPTIONAL_CRITERIA } from "@post-lead/core/qualityReview";
import { FollowUpsField, type TemplateOption } from "./FollowUpsField";
import { TeamFields } from "./TeamFields";

/** Fields shared by the new-client and edit-client forms. */
export function OperationFields({
  val,
  editing = false,
  templates,
}: {
  val: (name: string) => string;
  editing?: boolean;
  templates: TemplateOption[];
}) {
  return (
    <>
      <fieldset>
        <legend>Cliente</legend>
        <label className="field">
          <span>Nome</span>
          <input name="name" required placeholder="Clínica Sorriso" defaultValue={val("name")} />
        </label>
        <TeamFields initialMode={val("mode")} initialPeople={val("people")} editing={editing} />
      </fieldset>

      {editing ? (
        <details className="advanced">
          <summary>Conexão do WhatsApp (avançado)</summary>
          <label className="field">
            <span>Código do número na Meta</span>
            <input name="phoneNumberId" defaultValue={val("phoneNumberId")} />
            <small>
              Identificação interna que a Meta dá ao número do cliente. É preenchida sozinha quando o cliente conecta pelo
              botão “Conectar WhatsApp”. Só mexa aqui se o suporte pedir.
            </small>
          </label>
        </details>
      ) : (
        <input type="hidden" name="phoneNumberId" value="" />
      )}

      <fieldset>
        <legend>Atendimento automático</legend>
        <label className="field">
          <span>Primeira resposta ao lead</span>
          <textarea name="firstReplyMessage" required defaultValue={val("firstReplyMessage")} />
          <small>Sai em segundos, como texto livre. Mantenha neutra: um número que não é lead pode recebê-la antes de alguém tocar em “Não é lead”.</small>
        </label>
        <div className="row">
          <label className="field">
            <span>Prazo para responder (X, minutos)</span>
            <input name="firstResponseMinutes" type="number" min={1} defaultValue={val("firstResponseMinutes")} required />
          </label>
          <label className="field">
            <span>Conversa parada (Y, dias)</span>
            <input name="staleDays" type="number" min={1} defaultValue={val("staleDays")} required />
          </label>
        </div>
        <FollowUpsField initial={val("followUps")} options={templates} />
        <label className="field">
          <span>Retomada da conversa parada</span>
          <select name="reengagementTemplate" defaultValue={val("reengagementTemplate")}>
            <option value="">Não enviar: só perguntar ao vendedor se ganhou ou perdeu</option>
            {templates.map((t) => (
              <option key={t.name} value={t.name}>{t.label}</option>
            ))}
            {val("reengagementTemplate") && !templates.some((t) => t.name === val("reengagementTemplate")) && (
              <option value={val("reengagementTemplate")}>{val("reengagementTemplate")}</option>
            )}
          </select>
          <small>Depois de Y dias parado, o vendedor é avisado com um botão Cancelar; sem cancelamento em 2 horas, esta mensagem vai para o lead. No máximo duas vezes por lead.</small>
        </label>
        <label className="field">
          <span>Mensagem fora do horário</span>
          <textarea name="outOfHoursMessage" defaultValue={val("outOfHoursMessage")} />
        </label>
        <div className="row">
          <label className="field"><span>Seg a sex, abre</span><input name="weekdayStart" type="time" defaultValue={val("weekdayStart")} /></label>
          <label className="field"><span>Seg a sex, fecha</span><input name="weekdayEnd" type="time" defaultValue={val("weekdayEnd")} /></label>
          <label className="field"><span>Sábado, abre</span><input name="saturdayStart" type="time" defaultValue={val("saturdayStart")} /></label>
          <label className="field"><span>Sábado, fecha</span><input name="saturdayEnd" type="time" defaultValue={val("saturdayEnd")} /></label>
        </div>
      </fieldset>
      <fieldset>
        <legend>Avaliação do atendimento</legend>
        <p className="small">
          A IA lê as conversas da equipe e avalia o atendimento. Estas informações ajudam a avaliar certo: por exemplo, se o vendedor
          passou todas as formas de pagamento ou citou a campanha do momento.
        </p>
        <label className="field">
          <span>O que vende</span>
          <textarea name="reviewProducts" rows={2} placeholder="Móveis planejados e colchões" defaultValue={val("reviewProducts")} />
        </label>
        <label className="field">
          <span>Formas de pagamento e crediário</span>
          <textarea name="reviewPayment" rows={2} placeholder="À vista no Pix com 5% de desconto, cartão em até 10x, crediário próprio" defaultValue={val("reviewPayment")} />
        </label>
        <label className="field">
          <span>Entrega e montagem</span>
          <textarea name="reviewDelivery" rows={2} placeholder="Entrega grátis na cidade, montagem inclusa" defaultValue={val("reviewDelivery")} />
        </label>
        <label className="field">
          <span>Campanhas ativas</span>
          <textarea name="reviewCampaigns" rows={2} placeholder="Oferta de fim de ano até 31/12" defaultValue={val("reviewCampaigns")} />
          <small>A saudação ideal cita a campanha do momento. Deixe vazio quando não houver.</small>
        </label>
        <label className="field">
          <span>Tom de voz</span>
          <input name="reviewTone" placeholder="Próximo e simpático, tratando por você" defaultValue={val("reviewTone")} />
        </label>
        <div className="field">
          <span>Critérios avaliados</span>
          <div className="checks">
            {OPTIONAL_CRITERIA.map((id) => (
              <label key={id}>
                <input type="checkbox" name={`reviewOn_${id}`} defaultChecked={val(`reviewOn_${id}`) === "on"} /> {CRITERION_LABEL[id]}
              </label>
            ))}
          </div>
          <small>Desligue o que não faz sentido para este negócio, como “cidade do cliente” numa loja só online. Saudação, sondagem, tempo de resposta e escrita valem sempre.</small>
        </div>
      </fieldset>
    </>
  );
}
