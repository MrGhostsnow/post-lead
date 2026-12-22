import Link from "next/link";
import type { ConversationMessage, LeadRow } from "@/lib/panelData";
import { formatDateTime, formatMoney, formatPhone, SOURCE_LABEL, STAGE_LABEL, TemperatureBadge } from "../../ui";
import { DeleteLead } from "./DeleteLead";

const MEDIA: Record<string, string> = {
  audio: "Áudio",
  voice: "Áudio",
  image: "Foto",
  video: "Vídeo",
  document: "Documento",
  sticker: "Figurinha",
  location: "Localização",
  template: "Modelo",
};
const WHO: Record<ConversationMessage["sender"], string> = { lead: "Lead", business_app: "Equipe", automation: "Automática" };

/** "49 min", "1 h 12", "2 dias": how long someone has waited. */
export function waited(since: Date, now: number): { value: string; unit: string } {
  const minutes = Math.max(0, Math.floor((now - since.getTime()) / 60_000));
  if (minutes < 60) return { value: String(minutes), unit: "min" };
  if (minutes < 24 * 60) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return { value: `${h} h`, unit: m ? String(m).padStart(2, "0") : "" };
  }
  const d = Math.floor(minutes / (24 * 60));
  return { value: String(d), unit: d === 1 ? "dia" : "dias" };
}

function name(lead: LeadRow) {
  return lead.contactName?.trim() || formatPhone(lead.contactPhone);
}

function source(lead: LeadRow) {
  return lead.source === "whatsapp" ? "direto no WhatsApp" : (SOURCE_LABEL[lead.source] ?? lead.source).toLowerCase();
}

function preview(lead: LeadRow) {
  const m = lead.lastMessage;
  if (!m) return "Sem mensagens ainda";
  const kind = MEDIA[m.type];
  const text = m.text?.replace(/\s+/g, " ").trim();
  if (kind) return text ? `${kind}: “${text}”` : kind;
  return text ? `“${text}”` : "(sem texto)";
}

/** A lead who is owed an answer: the wait in large figures, then who and what. */
export function QueueCard({ lead, href, selected, now }: { lead: LeadRow; href: string; selected: boolean; now: number }) {
  const w = waited(lead.waitingSince ?? lead.receivedAt, now);
  return (
    <Link href={href} scroll={false} className={`queue-card t-${lead.temperature}`} aria-current={selected ? "true" : undefined}>
      <span className="queue-wait">
        <b>{w.value}</b>
        <span>{w.unit}</span>
      </span>
      <span className="queue-who">
        <span className="queue-name">{name(lead)}</span>
        <span className="queue-text">{preview(lead)}</span>
        <span className="small">
          {source(lead)}
          {lead.assistantLabel ? ` · ${lead.assistantLabel.toLowerCase()}` : ""}
        </span>
      </span>
    </Link>
  );
}

/** A lead nobody owes an answer to right now: one quiet line. */
export function QueueRow({ lead, href, selected }: { lead: LeadRow; href: string; selected: boolean }) {
  return (
    <Link href={href} scroll={false} className="queue-row" aria-current={selected ? "true" : undefined}>
      <span className="queue-row-status">
        <TemperatureBadge value={lead.temperature} />
      </span>
      <span className="queue-row-main">
        <span className="queue-name">{name(lead)}</span>
        <span className="queue-text">{preview(lead)}</span>
      </span>
      <span className="small nowrap">
        {STAGE_LABEL[lead.stage] ?? lead.stage}
        {lead.saleValueCents ? ` · ${formatMoney(lead.saleValueCents)}` : ""}
      </span>
    </Link>
  );
}

/** "Procura: sofá · Ambiente: sala · Motivo: …" → rows, without the reason. */
function summaryRows(summary: string) {
  return summary
    .split(" · ")
    .map((part) => {
      const at = part.indexOf(":");
      return at > 0 ? { label: part.slice(0, at).trim(), value: part.slice(at + 1).trim() } : { label: "Nota", value: part.trim() };
    })
    .filter((r) => r.value && r.label !== "Motivo");
}

/** The selected lead: status, what the assistant collected, the last messages. */
export function LeadPanel({
  operationId,
  lead,
  conversation,
  now,
}: {
  operationId: string;
  lead: LeadRow;
  conversation: ConversationMessage[];
  now: number;
}) {
  const w = lead.waitingSince ? waited(lead.waitingSince, now) : null;
  const rows = lead.handoffSummary ? summaryRows(lead.handoffSummary) : [];
  const digits = lead.contactPhone.replace(/\D/g, "");

  return (
    <aside className="lead-panel" aria-label={`Lead ${name(lead)}`}>
      <div className="lead-panel-head">
        <p className={`lead-status t-${lead.temperature}`}>
          {w ? `${lead.temperature === "late" ? "Atrasado" : "Aguardando"} · esperando há ${w.value}${w.unit ? ` ${w.unit}` : ""}` : <TemperatureBadge value={lead.temperature} />}
        </p>
        <h2>{name(lead)}</h2>
        <p className="small">
          {formatPhone(lead.contactPhone)} · {source(lead)} · chegou {formatDateTime(lead.receivedAt)}
        </p>
        <p className="small">
          {STAGE_LABEL[lead.stage] ?? lead.stage}
          {lead.ownerName ? ` · responsável ${lead.ownerName}` : ""}
          {lead.campaign ? ` · ${lead.campaign}` : ""}
          {lead.knownContact ? " · já era contato" : ""}
        </p>
      </div>

      {(rows.length > 0 || lead.assistantLabel) && (
        <section className="lead-summary">
          <h3>{lead.assistantActive ? "A IA está conversando" : "A IA coletou"}</h3>
          {rows.length > 0 ? (
            <dl>
              {rows.map((r) => (
                <div key={r.label}>
                  <dt>{r.label}</dt>
                  <dd>{r.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="small">{lead.assistantLabel}</p>
          )}
          {lead.assistantLabel && rows.length > 0 && <p className="small">{lead.assistantLabel}</p>}
        </section>
      )}

      <section className="lead-thread">
        <h3>Últimas mensagens</h3>
        {conversation.length === 0 ? (
          <p className="small">Nenhuma mensagem registrada.</p>
        ) : (
          conversation.map((m) => {
            const kind = MEDIA[m.type];
            return (
              <p key={m.id} className={`lead-msg ${m.sender === "lead" ? "from-lead" : "from-business"}`}>
                {kind && <b>{kind}{m.text ? ": " : ""}</b>}
                {m.text ?? (kind ? "" : "(sem texto)")}
                <span className="lead-msg-meta">{WHO[m.sender]} · {formatDateTime(m.at)}</span>
              </p>
            );
          })
        )}
      </section>

      <div className="lead-actions">
        {digits && (
          <a href={`https://wa.me/${digits}`} target="_blank" rel="noreferrer" className="button">
            Abrir conversa no WhatsApp
          </a>
        )}
        <DeleteLead operationId={operationId} leadId={lead.id} name={name(lead)} />
      </div>
      <p className="small">A resposta sai pelo app WhatsApp Business do cliente. O painel acompanha.</p>
    </aside>
  );
}
