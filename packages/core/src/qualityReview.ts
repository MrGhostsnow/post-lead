/**
 * Attendance review, following Christian's criteria (v1, approved 18/12/2026).
 *
 * The AI only reads the conversation and says, per criterion, which level the
 * seller reached and why, quoting the conversation. Everything that is
 * counting or arithmetic is done here, in code, so the same conversation
 * always gets the same score:
 * - response time (criteria 3a and 3b) comes from the measured waits;
 * - probing (2) comes from "was the demand generic" + "how many questions";
 * - writing (12) comes from the number of errors per seller message;
 * - objections, negotiation and follow-up (4–6) are excellent when the sale closed;
 * - the final score is the weighted average of the criteria that apply.
 */
import { AssistantApiError } from "./claudeAssistant";
import { timeLevel, type TimeLevel } from "./responseTimes";
import { systemFor, toolChoiceFor } from "./claudeTools";

export type ReviewTurn = {
  from: "lead" | "assistant" | "person";
  /** Text, caption or audio transcript; empty for media without text. */
  text: string;
  at: Date;
  /** WhatsApp message type: text, image, video, audio, document, template… */
  type?: string;
  /** For audio: the transcript was not available. */
  untranscribed?: boolean;
};

export const CRITERIA = [
  "greeting",
  "probing",
  "firstResponse",
  "laterResponses",
  "objections",
  "negotiation",
  "followUp",
  "media",
  "fullPrice",
  "city",
  "closingAction",
  "upsell",
  "writing",
] as const;
export type CriterionId = (typeof CRITERIA)[number];

export type Level = "excellent" | "good" | "moderate" | "poor" | "terrible" | "na";

export const POINTS: Record<Exclude<Level, "na">, number> = { excellent: 10, good: 8, moderate: 5, poor: 2, terrible: 0 };

/**
 * Weights from section 4. Response time (weight 3 in the prompt) is split in
 * two: the first reply keeps 2 and the later replies get 1.
 */
export const WEIGHT: Record<CriterionId, number> = {
  greeting: 2,
  probing: 2,
  firstResponse: 2,
  laterResponses: 1,
  objections: 1,
  negotiation: 1,
  followUp: 1,
  media: 2,
  fullPrice: 1,
  city: 2,
  closingAction: 1,
  upsell: 1,
  writing: 1,
};

export const CRITERION_LABEL: Record<CriterionId, string> = {
  greeting: "Saudação e nome",
  probing: "Sondagem",
  firstResponse: "Tempo da primeira resposta",
  laterResponses: "Tempo das respostas seguintes",
  objections: "Contorno de objeções",
  negotiation: "Negociação",
  followUp: "Follow-up",
  media: "Foto e vídeo do produto",
  fullPrice: "Preço completo",
  city: "Cidade do cliente",
  closingAction: "Pedido de ação após o orçamento",
  upsell: "Venda adicional",
  writing: "Escrita",
};

/** How each criterion names its levels, as in Christian's document. */
export const LEVEL_LABEL: Record<CriterionId, Partial<Record<Level, string>>> = {
  greeting: { excellent: "Excelente", good: "Boa", moderate: "Parcial", poor: "Seca ou ruim" },
  probing: { excellent: "Excelente", moderate: "Exagerada", terrible: "Sem sondagem", na: "Não se aplica" },
  firstResponse: { excellent: "Bom", moderate: "Moderado", poor: "Ruim", terrible: "Horrível", na: "Sem medição" },
  laterResponses: { excellent: "Bom", moderate: "Moderado", poor: "Ruim", terrible: "Horrível", na: "Sem medição" },
  objections: { excellent: "Excelente", moderate: "Moderado", na: "Não se aplica" },
  negotiation: { excellent: "Excelente", moderate: "Moderado", na: "Não se aplica" },
  followUp: { excellent: "Excelente", moderate: "Moderado", na: "Não se aplica" },
  media: { excellent: "Excelente", poor: "Ruim", na: "Não se aplica" },
  fullPrice: { excellent: "Excelente", poor: "Ruim", na: "Não se aplica" },
  city: { excellent: "Ótimo", good: "Bom", terrible: "Ruim", na: "Não se aplica" },
  closingAction: { excellent: "Excelente", moderate: "Moderado", na: "Não se aplica" },
  upsell: { excellent: "Excelente", moderate: "Moderado", na: "Não se aplica" },
  writing: { excellent: "Excelente", moderate: "Moderado", poor: "Ruim", na: "Não se aplica" },
};

/** Levels the AI may give, per criterion it judges directly. */
const AI_LEVELS = {
  greeting: ["excellent", "good", "moderate", "poor", "na"],
  objections: ["excellent", "moderate", "na"],
  negotiation: ["excellent", "moderate", "na"],
  followUp: ["excellent", "moderate", "na"],
  media: ["excellent", "poor", "na"],
  fullPrice: ["excellent", "poor", "na"],
  city: ["excellent", "good", "terrible", "na"],
  closingAction: ["excellent", "moderate", "na"],
  upsell: ["excellent", "moderate", "na"],
} as const satisfies Partial<Record<CriterionId, readonly Level[]>>;
type AiCriterion = keyof typeof AI_LEVELS;
const AI_CRITERIA = Object.keys(AI_LEVELS) as AiCriterion[];

/** A sale makes these excellent, even when the situation never came up. */
const WON_IS_EXCELLENT: CriterionId[] = ["objections", "negotiation", "followUp"];

export type CriterionResult = {
  level: Level;
  /** One short sentence: why this level. */
  reason: string;
  /** Excerpt of the conversation the level rests on. */
  quote: string | null;
  /** When not excellent: what to do, in plain words. */
  fix: string | null;
  /** When not excellent: a ready message the seller could have sent. */
  example: string | null;
};

export type ReviewPoint = { text: string; quote: string | null; rewrite: string | null };

export type QualityReview = {
  version: 2;
  /** Weighted 0–10, one decimal. */
  score: number;
  band: "Excelente" | "Bom" | "Moderado" | "Ruim";
  criteria: Record<CriterionId, CriterionResult>;
  strengths: ReviewPoint[];
  improvements: ReviewPoint[];
  tip: string;
  /** Some seller audio could not be transcribed: criteria that depend on it may be understated. */
  untranscribedAudio: boolean;
  reviewedAt: string;
  /** Messages in the conversation when it was reviewed; a new review is due when it grows. */
  messageCount: number;
  /** Whether the follow-up window had passed when reviewed; a last review runs once it does. */
  followUpWindowPassed: boolean;
};

export type CompanyContext = {
  company: string;
  products?: string | null;
  payment?: string | null;
  delivery?: string | null;
  hours?: string | null;
  campaigns?: string | null;
  tone?: string | null;
};

/** What the code measured before the AI reads anything. */
export type MeasuredInput = {
  /** Business minutes of the first wait for a person, null when not measurable. */
  firstWaitMinutes: number | null;
  /** Median business minutes of the later waits, null when there were none. */
  laterWaitMinutes: number | null;
  outcome: "won" | "lost" | null;
  /** Hours since the lead's last message, to know whether a follow-up was already due. */
  hoursSinceLastLeadMessage: number | null;
  /** Criteria the client turned off. */
  disabled: CriterionId[];
};

/** After the lead goes quiet this long, a missing follow-up counts against the seller. */
export const FOLLOW_UP_DUE_HOURS = 24;

/** What the AI returns, before the code applies the rules. */
export type AiAssessment = {
  criteria: Record<AiCriterion, CriterionResult>;
  probing: { generic: boolean; questions: number; manyJustified: boolean } & Omit<CriterionResult, "level">;
  writing: { errors: { quote: string; correction: string }[] };
  strengths: ReviewPoint[];
  improvements: ReviewPoint[];
  tip: string;
};

export type QualityReviewer = {
  assess(input: { context: CompanyContext; leadName: string | null; turns: ReviewTurn[]; measured: MeasuredInput; now: Date }): Promise<AiAssessment>;
};

/** A conversation is worth reviewing once a person from the business has written and the lead has too. */
export function reviewable(turns: ReviewTurn[]): boolean {
  return turns.some((t) => t.from === "person") && turns.some((t) => t.from === "lead") && turns.length >= 3;
}

const TIME_TO_LEVEL: Record<TimeLevel, Level> = { good: "excellent", moderate: "moderate", bad: "poor", terrible: "terrible" };

function timeResult(minutes: number | null, first: boolean): CriterionResult {
  if (minutes === null) return { level: "na", reason: "Sem resposta de uma pessoa para medir.", quote: null, fix: null, example: null };
  const level = TIME_TO_LEVEL[timeLevel(minutes, first)];
  const m = Math.round(minutes);
  const limit = first ? 30 : 36;
  return {
    level,
    reason: first
      ? `A primeira resposta levou ${m} min dentro do horário de funcionamento.`
      : `As respostas seguintes levaram ${m} min (mediana) dentro do horário de funcionamento.`,
    quote: null,
    fix: level === "excellent" ? null : `Responda em até ${limit} minutos no horário de funcionamento. Mais de uma hora sem resposta prejudica muito o atendimento.`,
    example: null,
  };
}

/** Criterion 2 from the AI's facts: generic demand, number of questions. */
function probingResult(p: AiAssessment["probing"]): CriterionResult {
  const base = { reason: p.reason, quote: p.quote, fix: p.fix, example: p.example };
  if (!p.generic) return { ...base, level: "na", fix: null, example: null };
  if (p.questions <= 0) return { ...base, level: "terrible" };
  if (p.questions <= 2 || p.manyJustified) return { ...base, level: "excellent", fix: null, example: null };
  return { ...base, level: "moderate" };
}

/**
 * Criterion 12: up to 2 errors excellent, 3–5 moderate, more than 5 poor.
 * Those limits are per 10 seller messages, so a long conversation is not
 * punished for being long.
 */
export function writingResult(errors: AiAssessment["writing"]["errors"], sellerTextMessages: number): CriterionResult {
  if (sellerTextMessages === 0) return { level: "na", reason: "O vendedor não escreveu texto.", quote: null, fix: null, example: null };
  const scale = Math.max(1, sellerTextMessages / 10);
  const n = errors.length;
  const level: Level = n <= 2 * scale ? "excellent" : n <= 5 * scale ? "moderate" : "poor";
  const first = errors[0];
  return {
    level,
    reason: n === 0 ? "Nenhum erro de português." : `${n} ${n === 1 ? "erro" : "erros"} de português em ${sellerTextMessages} mensagens do vendedor.`,
    quote: first ? first.quote : null,
    fix: n >= 3 ? "Digite com mais cuidado ou use mais áudio." : null,
    example: level === "excellent" || !first ? null : first.correction,
  };
}

export function scoreBand(score: number): QualityReview["band"] {
  if (score >= 9) return "Excelente";
  if (score >= 7) return "Bom";
  if (score >= 5) return "Moderado";
  return "Ruim";
}

/** Weighted average of the criteria that apply, one decimal. */
export function weightedScore(criteria: Record<CriterionId, { level: Level }>): number {
  let sum = 0;
  let weights = 0;
  for (const id of CRITERIA) {
    const level = criteria[id].level;
    if (level === "na") continue;
    sum += POINTS[level] * WEIGHT[id];
    weights += WEIGHT[id];
  }
  return weights ? Math.round((sum / weights) * 10) / 10 : 0;
}

/** Applies the rules to the AI's assessment and the measurements: the final review. */
export function buildReview(
  ai: AiAssessment,
  measured: MeasuredInput,
  turns: ReviewTurn[],
  now: Date,
): Omit<QualityReview, "messageCount"> {
  const sellerText = turns.filter((t) => t.from === "person" && t.text.trim() !== "" && t.type !== "audio").length;
  const criteria = {
    ...ai.criteria,
    probing: probingResult(ai.probing),
    firstResponse: timeResult(measured.firstWaitMinutes, true),
    laterResponses: timeResult(measured.laterWaitMinutes, false),
    writing: writingResult(ai.writing.errors, sellerText),
  } as Record<CriterionId, CriterionResult>;

  const followUpWindowPassed = measured.hoursSinceLastLeadMessage !== null && measured.hoursSinceLastLeadMessage >= FOLLOW_UP_DUE_HOURS;
  // Too early to expect a follow-up: the lead went quiet less than a day ago.
  if (!followUpWindowPassed && criteria.followUp.level === "moderate") {
    criteria.followUp = { ...criteria.followUp, level: "na", fix: null, example: null };
  }
  if (measured.outcome === "won") {
    for (const id of WON_IS_EXCELLENT) {
      criteria[id] = { ...criteria[id], level: "excellent", reason: `${criteria[id].reason} O cliente fechou a compra.`.trim(), fix: null, example: null };
    }
  }
  for (const id of measured.disabled) {
    criteria[id] = { level: "na", reason: "Critério desligado para este cliente.", quote: null, fix: null, example: null };
  }

  const score = weightedScore(criteria);
  return {
    version: 2,
    score,
    band: scoreBand(score),
    criteria,
    strengths: ai.strengths.slice(0, 3),
    improvements: ai.improvements.slice(0, 3),
    tip: ai.tip,
    untranscribedAudio: turns.some((t) => t.from === "person" && t.untranscribed),
    reviewedAt: now.toISOString(),
    followUpWindowPassed,
  };
}

// ── The AI part ──────────────────────────────────────────────────────────────

const SYSTEM = `Você é uma IA de análise de atendimento. Você lê conversas de WhatsApp entre vendedores e clientes de empresas de varejo e avalia a qualidade do atendimento do vendedor. Você não conversa com o cliente.

Quem fala na conversa:
- "Cliente": o lead.
- "Vendedor": uma pessoa da empresa. É só ele que você avalia.
- "Automático": mensagens enviadas pelo sistema (resposta automática, assistente virtual, retornos automáticos). Não avalie essas mensagens e não credite nada delas ao vendedor. A saudação conta a partir da primeira mensagem do Vendedor.
- Áudios aparecem como [áudio: "transcrição"]. Avalie o conteúdo da transcrição como se fosse texto. [áudio sem transcrição] significa que você não sabe o que foi dito: não conclua que o vendedor deixou de fazer algo que pode estar nesse áudio; prefira "na" nesse caso.
- Fotos, vídeos e documentos aparecem como [foto], [vídeo], [documento], com a legenda quando houver.

Critérios (registre o nível de cada um na ferramenta):

1. Saudação (greeting). O vendedor deve chamar o cliente pelo nome no início do atendimento. Se o nome do WhatsApp não for o nome real (apelido, nome de loja, emoji), ele deve perguntar o nome, mesmo que na segunda mensagem. Saudação completa: cumprimento (bom dia/boa tarde/boa noite), nome, "Tudo bem?", oferta de ajuda ("No que posso te ajudar?") e, quando houver, menção à campanha ativa. Se o cliente já chega perguntando de um produto, basta cumprimentar, usar o nome e entrar no assunto.
   excellent: nome + cumprimento + oferta de ajuda + campanha ativa. good: nome + cumprimento + oferta de ajuda (ou, se o cliente já chegou com a pergunta, nome + cumprimento + resposta/sondagem). moderate (parcial): não usa o nome na primeira mensagem, mas usa logo em seguida. poor: só cumprimento sem nome ("Bom dia! Tudo bem?"), ou não cita/pergunta o nome em momento nenhum.

2. Sondagem (probing). Pergunta que o vendedor faz para entender e delimitar o que o cliente quer, quando a demanda é genérica ("guarda-roupa": casal ou solteiro; "camisa básica": tamanho e cor). Se o cliente não quiser filtrar e o vendedor mandar tudo, não é erro: conta ter tentado. Informe: generic (a demanda era genérica?), questions (quantas perguntas de sondagem o vendedor fez antes de mandar opções/preço), many_justified (3 ou mais perguntas eram realmente necessárias: produto técnico, muitas variações). Não dê o nível; ele é calculado.

3. Tempo de resposta: já medido pelo sistema. Não avalie.

Critérios 4, 5 e 6 são atitudes que elevam o atendimento: fez = excellent; a situação apareceu e não fez = moderate; a situação não apareceu = na.

4. Contorno de objeções (objections). Objeção é qualquer motivo para não fechar: preço, cor, tamanho, prazo, pagamento. excellent: o vendedor pergunta o que falta para fechar, ou responde a objeção com alternativa ou argumento (parcelamento, outro modelo, desconto à vista, outra cor, encomenda). moderate: aceita, ignora ou encerra ("ok, qualquer coisa me chama").

5. Negociação (negotiation). excellent: leva a conversa para uma negociação (condição de preço, desconto, parcelamento, brinde, frete, combinação de produtos). moderate: só informa o preço e espera o cliente decidir.

6. Follow-up (followUp). Situação: o vendedor mandou orçamento e o cliente parou de responder ou encerrou sem comprar. excellent: o vendedor volta a procurar o cliente depois (um único follow-up já vale, mesmo sem resposta). moderate: o vendedor não fez nada depois que o cliente sumiu. Só contam mensagens do Vendedor; retornos "Automático" não contam. Se o cliente ainda está respondendo, é na.

7. Foto e vídeo (media). excellent: mandou pelo menos uma foto ou vídeo do produto no WhatsApp. poor: mandou só o preço, ou mandou o cliente procurar sozinho ("veja no site"). na: a conversa não chegou a um produto.

8. Preço completo (fullPrice). excellent: ao informar o preço, já mandou as formas de pagamento da loja (à vista, parcelado no cartão, boleto/crediário) sem o cliente perguntar. poor: passou um valor só e o cliente teve que perguntar as outras condições. na: não houve preço.

9. Cidade do cliente (city), obrigatório. Logo depois de entender o produto, o vendedor deve perguntar se o cliente é da cidade (pode ter frete). excellent: perguntou da cidade e se ele já conhece a loja. good: perguntou da cidade. terrible: não perguntou. na: só se a conversa não chegou a um produto, ou o cliente já disse a cidade sozinho.

10. Pedido de ação após o orçamento (closingAction). Depois de mandar preço e foto, pedir uma ação: "Vamos fechar?", "Posso separar pra você?", "Que tal vir na loja?". excellent: pediu. moderate: mandou o orçamento e ficou esperando. na: não houve orçamento.

11. Venda adicional (upsell). excellent: ofereceu algo complementar (cômoda com o guarda-roupa, cinto com a calça, garantia estendida). moderate: não ofereceu. na: a conversa não chegou a um produto.

12. Escrita: liste os erros de português nas mensagens de texto do Vendedor (não em transcrições de áudio). Gírias, abreviações ("vc", "blz"), caixa alta e emojis NÃO são erros. Não dê o nível; ele é calculado.

Para cada critério: uma frase curta do porquê, o trecho da conversa em que se baseia e, quando não for excellent, o que fazer para corrigir e um exemplo pronto de mensagem que o vendedor poderia ter mandado, já usando o nome do cliente e o produto da conversa.

Depois: até 3 pontos fortes e até 3 pontos de melhoria em ordem de impacto (citando o trecho e mostrando como poderia ter escrito), e uma dica principal em uma frase direta.

O que você não deve fazer:
- Não avalie a duração de áudios nem se o vendedor usou áudio ou texto.
- Não avalie se o preço ou a promessa de entrega estão corretos.
- Não avalie como o vendedor lidou com reclamações (pode ter resolvido por ligação).
- Não penalize gírias, abreviações, caixa alta ou emojis.
- Não invente critérios nem fatos que não estão na conversa.

Escreva em português simples, frases curtas, falando com o vendedor ("você").`;

const TOOL = "registrar_avaliacao";

const criterionSchema = (levels: readonly string[]) => ({
  type: "object",
  properties: {
    nivel: { type: "string", enum: levels },
    motivo: { type: "string" },
    trecho: { type: "string", description: "Trecho da conversa, curto. Vazio se não houver." },
    como_corrigir: { type: "string", description: "Vazio quando excellent ou na." },
    exemplo: { type: "string", description: "Mensagem pronta. Vazio quando excellent ou na." },
  },
  required: ["nivel", "motivo"],
});

const pointSchema = {
  type: "object",
  properties: { texto: { type: "string" }, trecho: { type: "string" }, reescrita: { type: "string" } },
  required: ["texto"],
};

const INPUT_SCHEMA = {
  type: "object",
  properties: {
    ...Object.fromEntries(AI_CRITERIA.map((id) => [id, criterionSchema(AI_LEVELS[id])])),
    probing: {
      type: "object",
      properties: {
        generic: { type: "boolean" },
        questions: { type: "integer", minimum: 0 },
        many_justified: { type: "boolean" },
        motivo: { type: "string" },
        trecho: { type: "string" },
        como_corrigir: { type: "string" },
        exemplo: { type: "string" },
      },
      required: ["generic", "questions", "motivo"],
    },
    writing_errors: {
      type: "array",
      items: { type: "object", properties: { trecho: { type: "string" }, correcao: { type: "string" } }, required: ["trecho", "correcao"] },
    },
    pontos_fortes: { type: "array", items: pointSchema, maxItems: 3 },
    pontos_de_melhoria: { type: "array", items: pointSchema, maxItems: 3 },
    dica: { type: "string" },
  },
  required: [...AI_CRITERIA, "probing", "writing_errors", "pontos_fortes", "pontos_de_melhoria", "dica"],
};

const str = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

function readCriterion(raw: unknown, allowed: readonly Level[]): CriterionResult {
  const v = (raw ?? {}) as Record<string, unknown>;
  const level = allowed.includes(v.nivel as Level) ? (v.nivel as Level) : null;
  if (!level) throw new AssistantApiError(`Review returned an invalid level: ${String(v.nivel)}`, 502);
  const excellentOrNa = level === "excellent" || level === "na";
  return {
    level,
    reason: str(v.motivo) ?? "",
    quote: str(v.trecho),
    fix: excellentOrNa ? null : str(v.como_corrigir),
    example: excellentOrNa ? null : str(v.exemplo),
  };
}

function readPoints(raw: unknown): ReviewPoint[] {
  return (Array.isArray(raw) ? raw : [])
    .map((p) => p as Record<string, unknown>)
    .filter((p) => str(p.texto))
    .slice(0, 3)
    .map((p) => ({ text: str(p.texto)!, quote: str(p.trecho), rewrite: str(p.reescrita) }));
}

/** Turns the model's tool input into an assessment; malformed input is an error, never a guess. */
export function parseAssessment(input: unknown): AiAssessment {
  const v = input as Record<string, unknown> | undefined;
  if (!v || typeof v.dica !== "string") throw new AssistantApiError("Review returned nothing", 502);
  const criteria = Object.fromEntries(AI_CRITERIA.map((id) => [id, readCriterion(v[id], AI_LEVELS[id])])) as AiAssessment["criteria"];
  const p = (v.probing ?? {}) as Record<string, unknown>;
  return {
    criteria,
    probing: {
      generic: p.generic === true,
      questions: Math.max(0, Math.round(Number(p.questions) || 0)),
      manyJustified: p.many_justified === true,
      reason: str(p.motivo) ?? "",
      quote: str(p.trecho),
      fix: str(p.como_corrigir),
      example: str(p.exemplo),
    },
    writing: {
      errors: (Array.isArray(v.writing_errors) ? v.writing_errors : [])
        .map((e) => e as Record<string, unknown>)
        .filter((e) => str(e.trecho))
        .map((e) => ({ quote: str(e.trecho)!, correction: str(e.correcao) ?? "" })),
    },
    strengths: readPoints(v.pontos_fortes),
    improvements: readPoints(v.pontos_de_melhoria),
    tip: v.dica.trim(),
  };
}

const MEDIA: Record<string, string> = { image: "foto", video: "vídeo", document: "documento", sticker: "figurinha", location: "localização" };

/** One line of the transcript the AI reads. */
export function transcriptLine(t: ReviewTurn): string {
  const who = t.from === "lead" ? "Cliente" : t.from === "person" ? "Vendedor" : "Automático";
  const when = t.at.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
  const text = t.text.replace(/\s+/g, " ").trim();
  let content: string;
  if (t.type === "audio") content = t.untranscribed || !text ? "[áudio sem transcrição]" : `[áudio: "${text}"]`;
  else if (t.type && MEDIA[t.type]) content = text ? `[${MEDIA[t.type]}] ${text}` : `[${MEDIA[t.type]}]`;
  else content = text || `[${t.type ?? "mensagem"}]`;
  return `[${when}] ${who}: ${content}`;
}

function contextBlock(c: CompanyContext): string {
  const line = (label: string, v: string | null | undefined) => `- ${label}: ${v?.trim() || "não informado"}`;
  return [
    line("Nome da empresa", c.company),
    line("O que vende", c.products),
    line("Formas de pagamento / crediário", c.payment),
    line("Entrega e montagem", c.delivery),
    line("Horário de funcionamento", c.hours),
    line("Campanhas ativas", c.campaigns),
    line("Tom de voz", c.tone),
  ].join("\n");
}

export function createClaudeQualityReviewer(options: { apiKey: string; model: string; fetchImpl?: typeof fetch }): QualityReviewer {
  const doFetch = options.fetchImpl ?? fetch;
  return {
    async assess({ context, leadName, turns, measured, now }) {
      const transcript = turns.slice(-120).map(transcriptLine).join("\n");
      const facts = [
        `Nome do cliente no WhatsApp: ${leadName?.trim() || "não informado"}`,
        `Resultado: ${measured.outcome === "won" ? "o cliente fechou a compra" : measured.outcome === "lost" ? "venda marcada como perdida" : "sem resultado registrado"}`,
        `Agora: ${now.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}`,
      ].join("\n");
      const response = await doFetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": options.apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({
          model: options.model,
          max_tokens: 12000,
          system: systemFor(options.model, TOOL, SYSTEM),
          messages: [{ role: "user", content: `Contexto da empresa:\n${contextBlock(context)}\n\n${facts}\n\nConversa:\n${transcript}` }],
          tools: [{ name: TOOL, description: "Registra a avaliação do atendimento do vendedor.", input_schema: INPUT_SCHEMA }],
          tool_choice: toolChoiceFor(options.model, TOOL),
        }),
      });
      const json = (await response.json().catch(() => null)) as
        | { content?: { type: string; name?: string; input?: unknown }[]; error?: { message?: string } }
        | null;
      if (!response.ok) throw new AssistantApiError(json?.error?.message ?? `Claude API error ${response.status}`, response.status);
      return parseAssessment(json?.content?.find((c) => c.type === "tool_use" && c.name === TOOL)?.input);
    },
  };
}

/** A stored review in the current format; older reviews read as null and are redone. */
export function readQualityReview(raw: unknown): QualityReview | null {
  const v = raw as QualityReview | null;
  return v && v.version === 2 && typeof v.score === "number" && v.criteria ? v : null;
}

// ── Per-client settings ──────────────────────────────────────────────────────

export type ReviewSettings = {
  products: string;
  payment: string;
  delivery: string;
  campaigns: string;
  tone: string;
  /** Criteria that do not fit this client's business (e.g. city for an online-only store). */
  disabled: CriterionId[];
};

/** Criteria a client may turn off; time, greeting, probing and writing always apply. */
export const OPTIONAL_CRITERIA: CriterionId[] = ["objections", "negotiation", "followUp", "media", "fullPrice", "city", "closingAction", "upsell"];

export function readReviewSettings(raw: unknown): ReviewSettings {
  const v = (raw ?? {}) as Record<string, unknown>;
  const text = (k: string) => (typeof v[k] === "string" ? (v[k] as string).trim().slice(0, 1000) : "");
  const disabled = Array.isArray(v.disabled) ? v.disabled.filter((c): c is CriterionId => OPTIONAL_CRITERIA.includes(c as CriterionId)) : [];
  return { products: text("products"), payment: text("payment"), delivery: text("delivery"), campaigns: text("campaigns"), tone: text("tone"), disabled };
}

const DAY_PT: Record<string, string> = { mon: "seg", tue: "ter", wed: "qua", thu: "qui", fri: "sex", sat: "sáb", sun: "dom" };

/** Business hours in words for the AI: "seg 08:00–18:00, ter 08:00–18:00…". */
export function hoursInWords(hours: { days: Partial<Record<string, [string, string]>> } | null | undefined): string | null {
  if (!hours || Object.keys(hours.days).length === 0) return null;
  return Object.entries(hours.days)
    .filter((e): e is [string, [string, string]] => Array.isArray(e[1]))
    .map(([d, [a, b]]) => `${DAY_PT[d] ?? d} ${a}–${b}`)
    .join(", ");
}
