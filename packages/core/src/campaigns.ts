/**
 * Campaigns: one approved marketing template sent to many leads of a client.
 * Pure rules only (who may receive it, when it may go out, when to stop);
 * sending and storage live in services.
 *
 * Every campaign message is a paid marketing template, and blocks or "not
 * interested" taps lower the quality of the client's number, the same number
 * that receives new leads. The rules here are deliberately conservative.
 */
import { isWithinBusinessHours, type BusinessHours } from "./cadence";

export type CampaignStage = "new" | "in_progress" | "won" | "lost" | "no_reply";
export type CampaignOrigin = "all" | "ad" | "direct";

export type CampaignAudience = {
  stages: CampaignStage[];
  origin: CampaignOrigin;
  /** Only leads that arrived in the last N days. Null: any time. */
  receivedWithinDays: number | null;
};

export type CampaignLead = {
  stage: CampaignStage;
  source: string;
  whatsappConsent: boolean;
  campaignOptOutAt: Date | null;
  lastCampaignAt: Date | null;
  lastInboundAt: Date | null;
  lastBusinessReplyAt: Date | null;
  receivedAt: Date;
};

export type ExclusionReason =
  | "stage"
  | "origin"
  | "period"
  | "no_consent"
  | "opted_out"
  | "active_conversation"
  | "recent_campaign";

export const EXCLUSION_LABEL: Record<ExclusionReason, string> = {
  stage: "Fora das etapas escolhidas",
  origin: "Fora da origem escolhida",
  period: "Chegaram antes do período",
  no_consent: "Pediram para não receber mensagens",
  opted_out: "Saíram da lista de campanhas",
  active_conversation: "Conversa em andamento",
  recent_campaign: "Receberam campanha recentemente",
};

export const STAGE_LABEL: Record<CampaignStage, string> = {
  new: "Novos",
  in_progress: "Em atendimento",
  won: "Ganhos",
  lost: "Perdidos",
  no_reply: "Sem resposta",
};

export type CampaignRules = {
  /** A lead gets at most one campaign in this many days. */
  frequencyDays: number;
  /** A message from either side this recent means the conversation is still going. */
  activeConversationHours: number;
};

export const DEFAULT_CAMPAIGN_RULES: CampaignRules = { frequencyDays: 7, activeConversationHours: 48 };

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/** Audience filters only (stage, origin, period). */
export function matchesAudience(lead: CampaignLead, audience: CampaignAudience, now: Date): ExclusionReason | null {
  if (!audience.stages.includes(lead.stage)) return "stage";
  const fromAd = lead.source === "whatsapp_ad" || lead.source === "meta_lead_ads";
  if (audience.origin === "ad" && !fromAd) return "origin";
  if (audience.origin === "direct" && fromAd) return "origin";
  if (audience.receivedWithinDays !== null && lead.receivedAt.getTime() < now.getTime() - audience.receivedWithinDays * DAY_MS) {
    return "period";
  }
  return null;
}

/** Protections that apply to every campaign, checked again right before each send. */
export function sendBlocker(lead: CampaignLead, now: Date, rules: CampaignRules = DEFAULT_CAMPAIGN_RULES): ExclusionReason | null {
  if (!lead.whatsappConsent) return "no_consent";
  if (lead.campaignOptOutAt) return "opted_out";
  const activeSince = now.getTime() - rules.activeConversationHours * HOUR_MS;
  if ((lead.lastInboundAt && lead.lastInboundAt.getTime() > activeSince) || (lead.lastBusinessReplyAt && lead.lastBusinessReplyAt.getTime() > activeSince)) {
    return "active_conversation";
  }
  if (lead.lastCampaignAt && lead.lastCampaignAt.getTime() > now.getTime() - rules.frequencyDays * DAY_MS) return "recent_campaign";
  return null;
}

export function exclusionReason(
  lead: CampaignLead,
  audience: CampaignAudience,
  now: Date,
  rules: CampaignRules = DEFAULT_CAMPAIGN_RULES,
): ExclusionReason | null {
  return matchesAudience(lead, audience, now) ?? sendBlocker(lead, now, rules);
}

export function readAudience(raw: unknown): CampaignAudience {
  const r = (raw ?? {}) as Partial<CampaignAudience>;
  const stages = Array.isArray(r.stages) ? r.stages.filter((s): s is CampaignStage => s in STAGE_LABEL) : [];
  const origin: CampaignOrigin = r.origin === "ad" || r.origin === "direct" ? r.origin : "all";
  const days = typeof r.receivedWithinDays === "number" && r.receivedWithinDays > 0 ? Math.round(r.receivedWithinDays) : null;
  return { stages, origin, receivedWithinDays: days };
}

const OPT_OUT_BUTTON = /\b(sair|parar|não quero|nao quero|descadastr|remover|cancelar inscri)/i;

/** Index of the template's "leave the list" quick-reply button, or -1. */
export function optOutButtonIndex(buttons: string[]): number {
  return buttons.findIndex((b) => OPT_OUT_BUTTON.test(b));
}

/** A campaign template must give the lead a way out: a button, or "responda SAIR" in the text. */
export function templateOffersOptOut(body: string, buttons: string[]): boolean {
  return optOutButtonIndex(buttons) >= 0 || /\b(SAIR|PARAR)\b/.test(body);
}

/** Words that, sent alone, take the lead off every automatic message. */
export function isOptOutText(text: string | null | undefined): boolean {
  const t = (text ?? "").trim().toUpperCase().replace(/[.!]/g, "");
  return t === "SAIR" || t === "PARAR";
}

/** Quick-reply payloads on campaign messages: "cmp:out:<recipientId>" or "cmp:btn:<recipientId>". */
export function campaignButtonPayload(kind: "out" | "btn", recipientId: string) {
  return `cmp:${kind}:${recipientId}`;
}

export function parseCampaignPayload(payload: string | null | undefined): { kind: "out" | "btn"; recipientId: string } | null {
  const m = /^cmp:(out|btn):([0-9a-f-]{36})$/.exec(payload ?? "");
  return m ? { kind: m[1] as "out" | "btn", recipientId: m[2]! } : null;
}

/** Without business hours, campaigns go out only from 8h to 20h, every day. */
export function campaignWindow(hours: BusinessHours | null | undefined): BusinessHours {
  if (hours && Object.keys(hours.days).length > 0) return hours;
  const range: [string, string] = ["08:00", "20:00"];
  return {
    timezone: hours?.timezone ?? "America/Sao_Paulo",
    days: { mon: range, tue: range, wed: range, thu: range, fri: range, sat: range, sun: range },
  };
}

/** Replies should reach someone who can answer them: send only inside the window. */
export function canSendCampaignNow(now: Date, hours: BusinessHours | null | undefined): boolean {
  return isWithinBusinessHours(now, campaignWindow(hours));
}

/** Meta's rate for a delivered marketing message in Brazil (rate card of 1 Oct 2026), in reais. */
export const MARKETING_PRICE_BRL = 0.3217;

export function estimatedCostBRL(recipients: number): number {
  return Math.round(recipients * MARKETING_PRICE_BRL * 100) / 100;
}

/**
 * What to do when Meta refuses or fails a campaign message, by error code.
 * - retry_later: throughput limits; keep the message queued.
 * - pause: the template or the number has a problem; stop the whole campaign.
 * - opted_out: the person stopped marketing messages from this business.
 * - skip: this person only (per-user marketing limit, not on WhatsApp, …).
 */
export type SendErrorAction = "retry_later" | "pause" | "opted_out" | "skip";

export function classifySendError(code: number | null | undefined): SendErrorAction {
  switch (code) {
    case 130429: // throughput reached
    case 131056: // too many messages to the same person
    case 131016: // service unavailable
      return "retry_later";
    case 131048: // spam rate limit: the number is being reported
    case 131031: // account locked
    case 132000: // parameter count mismatch
    case 132001: // template does not exist
    case 132007: // template content policy
    case 132015: // template paused
    case 132016: // template disabled
    case 368: // temporarily blocked for policy
      return "pause";
    case 131050: // user stopped receiving marketing messages
      return "opted_out";
    default:
      return "skip";
  }
}

export const PAUSE_ERROR_LABEL: Record<number, string> = {
  131048: "A Meta limitou o número por denúncias de spam",
  131031: "A conta do WhatsApp do cliente foi bloqueada",
  132000: "O modelo não bate com os dados enviados",
  132001: "O modelo não existe ou não foi aprovado nesta conta",
  132007: "O modelo foi recusado por política da Meta",
  132015: "A Meta pausou o modelo por baixa qualidade",
  132016: "A Meta desativou o modelo",
  368: "A conta foi bloqueada temporariamente pela Meta",
};

export type CampaignHealth = { sent: number; optedOut: number; failed: number };

/** Below this many sends, a couple of opt-outs say nothing yet. */
const MIN_SAMPLE = 40;

/**
 * Stops a campaign whose audience is reacting badly, before Meta lowers the
 * number's quality. Returns the reason to show, or null to keep going.
 */
export function shouldPauseCampaign(h: CampaignHealth): string | null {
  if (h.sent < MIN_SAMPLE) return null;
  if (h.optedOut / h.sent > 0.05) return "Mais de 5% dos leads pediram para sair da lista. Revise a mensagem e o público antes de continuar.";
  if (h.failed / h.sent > 0.3) return "Mais de 30% das mensagens não foram entregues. Revise o público antes de continuar.";
  return null;
}
