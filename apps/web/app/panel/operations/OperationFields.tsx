import { FollowUpsField, type TemplateOption } from "./FollowUpsField";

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
        <div className="row">
          <label className="field">
            <span>Nome</span>
            <input name="name" required placeholder="Clínica Sorriso" defaultValue={val("name")} />
          </label>
          <label className="field">
            <span>Quem atende</span>
            <select name="mode" defaultValue={val("mode")}>
              <option value="team">Equipe de vendedores</option>
              <option value="solo">O próprio dono</option>
            </select>
          </label>
        </div>
        <label className="field">
          <span>Pessoas que recebem avisos</span>
          <textarea name="people" required placeholder={"Bia; 77 99999-0001; vendedor\nCarlos; 77 99999-0002; gestor"} defaultValue={val("people")} />
          <small>
            Uma por linha: nome; WhatsApp; vendedor ou gestor.
            {editing && " Quem sair da lista para de receber avisos, e os leads abertos dessa pessoa passam para o próximo do rodízio."}
          </small>
        </label>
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
    </>
  );
}
