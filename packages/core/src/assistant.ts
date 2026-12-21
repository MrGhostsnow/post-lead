/**
 * Pre-attendance assistant: talks to a new lead inside the 24-hour window only
 * to collect what the client configured, then hands over to a seller with a
 * summary. Everything here is pure; the model call sits behind AssistantModel.
 *
 * Two layers of instructions:
 * - Fixed rules (this file): identity, no price/deadline/stock, when to hand
 *   over. The same for every client and not editable in the panel.
 * - Client layer (AssistantSettings): name, tone, fields, allowed information,
 *   FAQ, extra instructions. Always placed below the fixed rules.
 *
 * The model is never trusted alone: every reply goes through guardReply, and
 * "all fields collected", "second price question" and "too many turns" are
 * decided in code.
 */

export type AssistantField = {
  /** Stable id, e.g. "looking_for". */
  key: string;
  /** Short label for the seller summary, e.g. "Procura". */
  label: string;
  /** How to ask, e.g. "O que você está procurando?". */
  question: string;
};

export type AssistantSettings = {
  enabled: boolean;
  /** Assistant name, e.g. "Bia". Empty: no name. */
  name: string;
  /** How the company is called in the conversation. */
  companyName: string;
  /** Who takes over, as the lead hears it: "vendedor", "consultor", "equipe". */
  teamLabel: string;
  fields: AssistantField[];
  /** Facts it may share: address, opening hours, payment methods. */
  allowedInfo: string;
  /** Common questions with approved answers, reviewed by the agency. */
  faq: { question: string; answer: string }[];
  /** Free text from the agency; never overrides the fixed rules. */
  extraInstructions: string;
  /** Two opening lines, alternated per lead to compare reply rates. */
  openings: [string, string];
};

export type HandoffReason =
  | "complete"
  | "asked_human"
  | "complaint"
  | "upset"
  | "out_of_scope"
  | "price_insist"
  | "not_lead"
  | "timeout"
  | "max_turns"
  | "guard"
  | "ai_error";

export const HANDOFF_LABEL: Record<HandoffReason, string> = {
  complete: "dados completos",
  asked_human: "pediu para falar com alguém",
  complaint: "reclamação",
  upset: "lead irritado",
  out_of_scope: "pergunta fora do roteiro",
  price_insist: "insistiu no valor",
  not_lead: "parece não ser lead",
  timeout: "15 minutos sem concluir",
  max_turns: "conversa longa",
  guard: "resposta bloqueada pelas regras",
  ai_error: "falha na IA",
};

/** Reasons the model itself may give. The others are decided in code. */
export const MODEL_HANDOFF_REASONS = ["asked_human", "complaint", "upset", "out_of_scope", "not_lead"] as const;
export type ModelHandoffReason = (typeof MODEL_HANDOFF_REASONS)[number];

export type ConversationTurn = { from: "lead" | "assistant"; text: string };

export type AssistantState = {
  status: "active" | "handed_off" | "stopped";
  collected: Record<string, string>;
  /** How many times the lead asked about price. The second hands over. */
  priceQuestions: number;
  turns: number;
  openingVariant: 0 | 1;
  handoffReason?: HandoffReason;
};

/** What the model must return, as structured output. */
export type ModelTurn = {
  reply: string;
  collected: Record<string, string>;
  askedPrice: boolean;
  handoff: ModelHandoffReason | null;
};

export type AssistantModel = {
  respond(input: { system: string; conversation: ConversationTurn[]; fieldKeys: string[] }): Promise<ModelTurn>;
};

/** Turns what leads asked in the history into a short list of common questions. */
export type FaqExtractor = {
  extract(texts: string[]): Promise<string[]>;
};

export const MAX_ASSISTANT_TURNS = 8;
/** Without a handoff by then, the seller takes over with what was collected. */
export const ASSISTANT_DEADLINE_MS = 15 * 60 * 1000;

const FEMININE = /^(equipe|recep[cç][aã]o|consultora|vendedora|secret[aá]ria|corretora|especialista)$/i;

/** "o vendedor", "a equipe": the article follows the label. */
function who(teamLabel: string) {
  const label = teamLabel.trim().toLowerCase() || "vendedor";
  return `${FEMININE.test(label) ? "a" : "o"} ${label}`;
}

/**
 * Fixed closing messages. When the assistant hands over, the lead gets one of
 * these instead of the model's text, so nothing ends with a question nobody
 * will answer.
 */
export function closingReply(reason: HandoffReason, teamLabel: string): string {
  const w = who(teamLabel);
  const W = w.charAt(0).toUpperCase() + w.slice(1);
  const pronoun = w.startsWith("a ") ? "ela" : "ele";
  switch (reason) {
    case "price_insist":
      return `Entendi! ${W} já te manda o valor certinho, só um instante.`;
    case "asked_human":
      return `Claro! Já passei sua conversa para ${w}, que continua com você por aqui.`;
    case "complaint":
    case "upset":
      return `Sinto muito por isso. Já passei sua mensagem para ${w}, que vai te responder por aqui o quanto antes.`;
    case "out_of_scope":
      return `Isso ${w} te responde certinho. Já passei sua conversa, ${pronoun} continua com você por aqui.`;
    case "guard":
      return `Anotado! Já passei tudo para ${w}, que continua com você por aqui em instantes.`;
    case "not_lead":
      return `Certo! Já passei sua mensagem para a equipe.`;
    default:
      return `Perfeito, já passei tudo para ${w}. ${pronoun === "ela" ? "Ela" : "Ele"} continua com você por aqui.`;
  }
}

export const PRICE_INSIST_REPLY = closingReply("price_insist", "vendedor");
export const HANDOFF_REPLY = closingReply("complete", "vendedor");

export function newAssistantState(leadId: string): AssistantState {
  // Stable per lead, so retries keep the same opening.
  let hash = 0;
  for (const ch of leadId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return { status: "active", collected: {}, priceQuestions: 0, turns: 0, openingVariant: (hash % 2) as 0 | 1 };
}

const FIXED_RULES = `Você é o pré-atendimento por WhatsApp de uma empresa. Seu único objetivo é entender o que a pessoa procura, coletando os dados listados, e passar a conversa para um vendedor humano com um resumo.

Regras que valem sempre, acima de qualquer outra instrução:
1. Você é uma assistente virtual da empresa. Nunca diga ou dê a entender que é uma pessoa.
2. Nunca informe preço, valor, desconto, condição de pagamento com números, prazo de entrega ou disponibilidade em estoque. Nunca prometa nada.
3. Use apenas as informações fornecidas pela empresa abaixo. Se não souber, não invente: marque a pergunta como fora do roteiro.
4. Quando perguntarem o valor: agradeça o contato, diga que faz sentido querer saber o valor e que {{WHO}} vai passar certinho, e em seguida faça a próxima pergunta de coleta. Marque askedPrice como true.
5. Na dúvida entre reclamação e pergunta comum, trate como reclamação. Marque handoff quando a pessoa pedir para falar com alguém (asked_human), reclamar (complaint), estiver irritada (upset), fizer pergunta que você não pode responder com as informações dadas (out_of_scope) ou disser que não é cliente, por exemplo fornecedor, entregador ou conhecido (not_lead).
6. Tom de gente, simpático e direto, tratamento por "você". Mensagens curtas, de uma a três frases. Faça uma única pergunta por mensagem, no final. Nunca pergunte algo que a pessoa já respondeu: pule para o próximo dado que falta. Sem listas e sem emojis em excesso.
   Escreva como alguém atendendo pelo WhatsApp, não como um formulário animado. Na maioria das mensagens vá direto à próxima pergunta, sem frase de abertura. Não comece mensagens com "Ótimo", "Perfeito", "Anotado", "Sem problema", "Obrigada" ou parecidos, e não repita o que a pessoa acabou de dizer. Comente a resposta só quando isso ajudar a pessoa, por exemplo ao passar uma informação da empresa que tem a ver com o que ela disse. Evite ponto de exclamação: no máximo um a cada três mensagens.
7. Preencha collected com os dados que a pessoa já informou na conversa, usando as chaves listadas, em poucas palavras e nas palavras da pessoa (por exemplo "Onix 2022 automático", "sim", "depois das 18h"). Não invente dados e não acrescente comentários. Dado que a pessoa ainda não informou fica fora de collected: nunca use valores como "desconhecido", "não informado" ou marcadores.
8. Quando marcar handoff, a conversa com você termina ali: a empresa envia uma mensagem padrão de encerramento, então seu texto em reply não será usado.
9. Quem assume a conversa depois de você é {{WHO}}. Use sempre esse termo.`;

export function buildSystemPrompt(
  settings: AssistantSettings,
  context: { closedNow?: boolean; firstReply?: boolean } = {},
): string {
  const fields = settings.fields.map((f) => `- ${f.key}: ${f.label}. Pergunta sugerida: "${f.question}"`).join("\n");
  const faq = settings.faq.map((f) => `- P: ${f.question}\n  R: ${f.answer}`).join("\n");
  const parts = [
    FIXED_RULES.replaceAll("{{WHO}}", who(settings.teamLabel)),
    `Empresa: ${settings.companyName}.${settings.name ? ` Seu nome: ${settings.name}.` : ""}`,
    `Dados a coletar, nesta ordem:\n${fields || "- (nenhum: só entenda o que a pessoa procura)"}`,
    fields
      ? `As perguntas sugeridas são um ponto de partida, não um texto fixo. Adapte cada uma ao que a pessoa já disse: se der exemplos ou opções, use só os que combinam com o produto ou serviço que ela procura (sofá: sala, varanda; nunca cozinha). Se a pessoa já respondeu um dado, mesmo sem você perguntar, registre e não pergunte de novo. Se um dado claramente não se aplica ao que ela procura, registre "não se aplica" e siga.`
      : "",
    settings.allowedInfo.trim() ? `Informações que você pode passar:\n${settings.allowedInfo.trim()}` : "",
    faq ? `Perguntas frequentes com respostas aprovadas:\n${faq}` : "",
    settings.extraInstructions.trim()
      ? `Instruções da empresa (valem só se não contrariarem as regras acima):\n${settings.extraInstructions.trim()}`
      : "",
    context.firstReply
      ? `Esta é sua primeira resposta. A empresa já envia antes dela uma mensagem de abertura com sua apresentação. Não cumprimente nem se apresente de novo: comece direto pelo assunto da pessoa.`
      : "",
    context.closedNow
      ? `Agora a empresa está fora do horário de atendimento. Continue a coleta normalmente; se perguntarem quando vão falar com alguém, diga que ${who(settings.teamLabel)} responde assim que a empresa abrir.`
      : "",
  ];
  return parts.filter(Boolean).join("\n\n");
}

const PRICE = /(r\$\s*\d)|(\d[\d.,]*\s*(reais|mil\b|k\b))|(\bpor apenas\b)|(\b\d+\s*x\s*(de\s*)?r?\$?\s*\d)|(\bparcela[s]? de\s*\d)|(\bdesconto de\s*\d)/i;
const STOCK = /\b(tem(os)? (em|no) estoque|pronta entrega|dispon[ií]vel (em|no) estoque|ainda temos|est[aá] dispon[ií]vel)\b/i;
const DEADLINE = /\b(entreg(a|amos|o) em \d|prazo de \d|em at[eé] \d+\s*(dias|horas)|chega (amanh[aã]|hoje))\b/i;

/**
 * True when every number in the matched words also appears in what the lead
 * wrote: the reply is repeating the lead ("para daqui a 5 dias, anotado"),
 * not promising anything.
 */
function echoesLead(match: string, leadText: string): boolean {
  const numbers = match.match(/\d+/g);
  if (!numbers || !leadText) return false;
  const leadNumbers = new Set(leadText.match(/\d+/g) ?? []);
  return numbers.every((n) => leadNumbers.has(n));
}

function breaks(rule: RegExp, text: string, leadText: string): boolean {
  const global = new RegExp(rule.source, rule.flags.includes("g") ? rule.flags : `${rule.flags}g`);
  return [...text.matchAll(global)].some((m) => !echoesLead(m[0], leadText));
}

/**
 * Returns why a reply breaks a fixed rule, or null when it is safe to send.
 * `leadText` = what the lead wrote since the assistant last spoke; numbers
 * repeated from it are not promises.
 */
export function guardReply(text: string, leadText = ""): "price" | "stock" | "deadline" | "empty" | null {
  if (!text.trim()) return "empty";
  if (breaks(PRICE, text, leadText)) return "price";
  if (STOCK.test(text)) return "stock";
  if (breaks(DEADLINE, text, leadText)) return "deadline";
  return null;
}

export type AssistantDecision = {
  state: AssistantState;
  /** Text to send to the lead. */
  reply: string;
  handoff: HandoffReason | null;
};

const ASKS_HUMAN =
  /\b(falar|conversar|atendimento) com (uma |um |o |a )?(pessoa|humano|algu[eé]m|atendente|gerente|respons[aá]vel|dono|vendedor|corretor|consultor|equipe)|\bn[aã]o (quero|gosto de) (falar com )?(rob[oô]|bot|m[aá]quina)|\b(me )?(liga|ligue|chama|chame) (pra|para) mim\b|\bquero (um|uma) (pessoa|humano|atendente)/i;
const COMPLAINT =
  /\b(reclama[cç][aã]o|reclamar|procon|reclame aqui|processar|advogado|absurdo|vergonha|p[eé]ssim[oa]|horr[ií]vel|lament[aá]vel|descaso|enganad[oa]|golpe|estrag(ou|ado|ada)|n[aã]o funciona|defeito|insatisfeit[oa]|quero (meu dinheiro|reembolso|estorno)|devolu[cç][aã]o|cancelar)\b/i;

/** Questions only a person may answer: stock, availability, deadlines. */
const RESTRICTED_QUESTION =
  /\b(estoque|dispon[ií]ve(l|is)|pronta entrega|ainda (tem|t[eê]m|existe|est[aá])|tem ou n[aã]o tem|j[aá] vendeu|foi vendid[oa]|prazo|quantos dias|quanto tempo (demora|leva)|quando (chega|fica pronto|fica pronta|entrega|entregam)|entrega em|demora quanto)\b/i;

/**
 * Backstop for the cases that must never stay with the assistant: someone
 * complaining, asking for a person, or asking about stock or deadlines.
 * Code catches what the model misses.
 */
export function detectEscalation(leadText: string): "asked_human" | "complaint" | "out_of_scope" | null {
  if (COMPLAINT.test(leadText)) return "complaint";
  if (ASKS_HUMAN.test(leadText)) return "asked_human";
  if (RESTRICTED_QUESTION.test(leadText)) return "out_of_scope";
  return null;
}

/** Models sometimes fill unknown fields with markers; those are not data. */
const PLACEHOLDER = /^(<.*>|\[.*\]|-+|\?+|n\/?a|null|none|unknown|desconhecid[oa]|n[aã]o informad[oa]|n[aã]o (sabe|disse|respondeu)|indefinid[oa]|pendente|a definir|sem informa[cç][aã]o)$/i;

function isPlaceholder(value: string) {
  return PLACEHOLDER.test(value.trim());
}

const LEADING_GREETING =
  /^\s*(?:oi+|ol[aá]|opa|e a[ií]|bom dia|boa tarde|boa noite)(?:\s*,\s*[^\s!?.,]+)?(?:\s*,?\s*(?:tudo bem|tudo bom|td bem|como vai)\s*)?\s*[!?.,]+\s*/i;

/** "Oi! Me conta…" → "Me conta…". Leaves the text alone when nothing would remain. */
export function stripLeadingGreeting(text: string): string {
  const rest = text.replace(LEADING_GREETING, "");
  if (rest === text || !rest.trim()) return text;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/**
 * Applies one model turn to the conversation state. Code decides, in order:
 * a blocked reply, the second price question, a model handoff, all fields
 * collected, too many turns. Otherwise the conversation continues.
 */
export function applyModelTurn(
  state: AssistantState,
  turn: ModelTurn,
  settings: AssistantSettings,
  options: { isFirstReply: boolean; /** Lead messages since the assistant last spoke. */ leadText?: string },
): AssistantDecision {
  const collected = { ...state.collected };
  for (const field of settings.fields) {
    const value = turn.collected[field.key]?.trim();
    if (value && !isPlaceholder(value)) collected[field.key] = value.slice(0, 200);
  }
  const next: AssistantState = {
    ...state,
    collected,
    turns: state.turns + 1,
    priceQuestions: state.priceQuestions + (turn.askedPrice ? 1 : 0),
  };

  const opening = options.isFirstReply ? settings.openings[state.openingVariant]?.trim() : "";
  // The opening already greets; the model often greets back anyway ("Oi! Me conta…").
  const withOpening = (text: string) => (opening ? `${opening}\n\n${stripLeadingGreeting(text)}` : text);
  const handOver = (reason: HandoffReason, reply: string): AssistantDecision => ({
    state: { ...next, status: "handed_off", handoffReason: reason },
    reply,
    handoff: reason,
  });

  const close = (reason: HandoffReason) => handOver(reason, withOpening(closingReply(reason, settings.teamLabel)));
  if (turn.handoff) return close(turn.handoff);
  const escalation = options.leadText ? detectEscalation(options.leadText) : null;
  if (escalation) return close(escalation);
  if (guardReply(turn.reply, options.leadText)) return close("guard");
  if (next.priceQuestions >= 2) return close("price_insist");

  const complete = settings.fields.length > 0 && settings.fields.every((f) => collected[f.key]);
  if (complete) return close("complete");
  // Room for every field plus a few clarifications.
  if (next.turns >= Math.max(MAX_ASSISTANT_TURNS, settings.fields.length + 3)) return close("max_turns");

  return { state: next, reply: withOpening(turn.reply), handoff: null };
}

/**
 * One line for the seller notice. WhatsApp template variables cannot contain
 * line breaks, so fields are separated by " · ".
 */
export function handoffSummary(state: AssistantState, settings: AssistantSettings): string {
  const parts = settings.fields
    .filter((f) => state.collected[f.key])
    .map((f) => `${f.label}: ${state.collected[f.key]}`);
  if (state.handoffReason) parts.push(`Motivo: ${HANDOFF_LABEL[state.handoffReason]}`);
  const text = parts.join(" · ") || "Sem dados coletados";
  return text.replace(/\s+/g, " ").slice(0, 900);
}

export const DEFAULT_ASSISTANT: AssistantSettings = {
  enabled: false,
  name: "",
  companyName: "",
  teamLabel: "vendedor",
  fields: [
    { key: "looking_for", label: "Procura", question: "O que você está procurando?" },
    { key: "best_time", label: "Melhor horário", question: "Qual o melhor horário para o vendedor falar com você?" },
  ],
  allowedInfo: "",
  faq: [],
  extraInstructions: "",
  openings: [
    "Oi! Aqui é a assistente virtual da empresa e já vou adiantar teu atendimento.",
    "Olá! Sou a assistente virtual da empresa. Vou te fazer umas perguntas rápidas para o vendedor já chegar sabendo o que você precisa.",
  ],
};

const str = (v: unknown, max = 2000) => (typeof v === "string" ? v.slice(0, max) : "");

/** Reads stored settings defensively: anything missing falls back to the defaults. Null: assistant off. */
export function readAssistantSettings(raw: unknown): AssistantSettings | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const fields = Array.isArray(r.fields)
    ? (r.fields as Record<string, unknown>[])
        .map((f) => ({ key: str(f?.key, 40), label: str(f?.label, 60), question: str(f?.question, 300) }))
        .filter((f) => /^[a-z0-9_]+$/.test(f.key) && f.label && f.question)
    : DEFAULT_ASSISTANT.fields;
  const faq = Array.isArray(r.faq)
    ? (r.faq as Record<string, unknown>[])
        .map((f) => ({ question: str(f?.question, 300), answer: str(f?.answer, 600) }))
        .filter((f) => f.question && f.answer)
    : [];
  const openings = Array.isArray(r.openings) ? r.openings.map((o) => str(o, 400)) : [];
  return {
    enabled: r.enabled === true,
    name: str(r.name, 40),
    companyName: str(r.companyName, 120),
    teamLabel: str(r.teamLabel, 30).trim() || "vendedor",
    fields,
    allowedInfo: str(r.allowedInfo),
    faq,
    extraInstructions: str(r.extraInstructions),
    openings: [openings[0] || DEFAULT_ASSISTANT.openings[0], openings[1] || openings[0] || DEFAULT_ASSISTANT.openings[1]],
  };
}

export function readAssistantState(raw: unknown): AssistantState | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<AssistantState>;
  if (r.status !== "active" && r.status !== "handed_off" && r.status !== "stopped") return null;
  return {
    status: r.status,
    collected: r.collected && typeof r.collected === "object" ? r.collected : {},
    priceQuestions: Number(r.priceQuestions) || 0,
    turns: Number(r.turns) || 0,
    openingVariant: r.openingVariant === 1 ? 1 : 0,
    ...(r.handoffReason ? { handoffReason: r.handoffReason } : {}),
  };
}

/** What the lead wrote since the assistant last spoke, joined. */
export function leadTextSinceAssistant(conversation: ConversationTurn[]): string {
  const lastAssistant = conversation.map((t) => t.from).lastIndexOf("assistant");
  return conversation
    .slice(lastAssistant + 1)
    .filter((t) => t.from === "lead")
    .map((t) => t.text)
    .join("\n");
}
