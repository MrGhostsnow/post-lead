/**
 * AI review of how a business handled one WhatsApp conversation: a 0–10
 * score per criterion, what went well and what to improve. The review is
 * about the business's side; the lead is only context.
 */
import { AssistantApiError } from "./claudeAssistant";

export type ReviewTurn = { from: "lead" | "assistant" | "person"; text: string; at: Date };

export type QualityCriteria = {
  /** Polite, warm, professional tone. */
  cordiality: number;
  /** Answered what the lead actually asked. */
  answeredQuestions: number;
  /** Moved toward a sale: next step, proposal, scheduling, closing. */
  movedToSale: number;
};

export type QualityReview = {
  score: number;
  criteria: QualityCriteria;
  summary: string;
  strengths: string[];
  improvements: string[];
  reviewedAt: string;
  /** Messages in the conversation when it was reviewed; a new review is due when it grows. */
  messageCount: number;
};

export const CRITERIA_LABEL: Record<keyof QualityCriteria, string> = {
  cordiality: "Cordialidade",
  answeredQuestions: "Respondeu o que foi perguntado",
  movedToSale: "Avançou para a venda",
};

export type QualityReviewer = {
  review(input: { businessName: string; turns: ReviewTurn[] }): Promise<Omit<QualityReview, "reviewedAt" | "messageCount">>;
};

/** A conversation is worth reviewing once the business has said something and the lead answered. */
export function reviewable(turns: ReviewTurn[]): boolean {
  return turns.some((t) => t.from !== "lead") && turns.filter((t) => t.from === "lead").length >= 1 && turns.length >= 3;
}

const SYSTEM = `Você avalia a qualidade do atendimento de uma empresa no WhatsApp, para o dono melhorar a equipe.
Leia a conversa entre um cliente (lead) e a empresa. As mensagens da empresa podem vir de uma pessoa ("Atendente") ou de uma assistente virtual ("Assistente").
Avalie só o lado da empresa, de 0 a 10 em cada critério:
- cordialidade: educação, simpatia, tom profissional, sem respostas secas.
- respondeu: respondeu exatamente o que o cliente perguntou, sem enrolar nem ignorar perguntas.
- avancou: conduziu para a venda — próximo passo claro, proposta, agendamento, pedido de dados, tentativa de fechamento.
A nota geral é a sua avaliação do atendimento como um todo (não precisa ser a média).
Seja justo e específico. Pontos de melhoria devem ser ações concretas que a equipe pode aplicar na próxima conversa, citando o momento da conversa.
Não invente fatos que não estão na conversa. Não mencione dados pessoais do cliente (nome completo, telefone, endereço).
Escreva em português do Brasil, frases curtas.`;

const TOOL = "registrar_avaliacao";

const clamp = (n: unknown) => Math.max(0, Math.min(10, Math.round(Number(n) || 0)));
const strings = (v: unknown, max: number) =>
  (Array.isArray(v) ? v : []).filter((s): s is string => typeof s === "string" && s.trim() !== "").slice(0, max);

function label(t: ReviewTurn): string {
  const who = t.from === "lead" ? "Cliente" : t.from === "assistant" ? "Assistente" : "Atendente";
  const hh = t.at.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
  return `[${hh}] ${who}: ${t.text.replace(/\s+/g, " ").trim()}`;
}

/** Turns the model's tool input into a review; malformed input is an error, never a guess. */
export function parseQualityReview(input: unknown): Omit<QualityReview, "reviewedAt" | "messageCount"> {
  const v = input as Record<string, unknown> | undefined;
  if (!v || typeof v.resumo !== "string") throw new AssistantApiError("Quality review returned nothing", 502);
  return {
    score: clamp(v.nota),
    criteria: { cordiality: clamp(v.cordialidade), answeredQuestions: clamp(v.respondeu), movedToSale: clamp(v.avancou) },
    summary: v.resumo.trim(),
    strengths: strings(v.pontos_fortes, 3),
    improvements: strings(v.pontos_de_melhoria, 3),
  };
}

export function createClaudeQualityReviewer(options: { apiKey: string; model: string; fetchImpl?: typeof fetch }): QualityReviewer {
  const doFetch = options.fetchImpl ?? fetch;
  return {
    async review({ businessName, turns }) {
      const transcript = turns.slice(-80).map(label).join("\n");
      const response = await doFetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": options.apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({
          model: options.model,
          max_tokens: 900,
          system: SYSTEM,
          messages: [{ role: "user", content: `Empresa: ${businessName}\n\nConversa:\n${transcript}` }],
          tools: [
            {
              name: TOOL,
              description: "Registra a avaliação do atendimento.",
              input_schema: {
                type: "object",
                properties: {
                  nota: { type: "integer", minimum: 0, maximum: 10 },
                  cordialidade: { type: "integer", minimum: 0, maximum: 10 },
                  respondeu: { type: "integer", minimum: 0, maximum: 10 },
                  avancou: { type: "integer", minimum: 0, maximum: 10 },
                  resumo: { type: "string", description: "Uma ou duas frases sobre o atendimento." },
                  pontos_fortes: { type: "array", items: { type: "string" }, maxItems: 3 },
                  pontos_de_melhoria: { type: "array", items: { type: "string" }, maxItems: 3 },
                },
                required: ["nota", "cordialidade", "respondeu", "avancou", "resumo", "pontos_fortes", "pontos_de_melhoria"],
              },
            },
          ],
          tool_choice: { type: "tool", name: TOOL },
        }),
      });
      const json = (await response.json().catch(() => null)) as
        | { content?: { type: string; name?: string; input?: unknown }[]; error?: { message?: string } }
        | null;
      if (!response.ok) throw new AssistantApiError(json?.error?.message ?? `Claude API error ${response.status}`, response.status);
      return parseQualityReview(json?.content?.find((c) => c.type === "tool_use" && c.name === TOOL)?.input);
    },
  };
}

export function readQualityReview(raw: unknown): QualityReview | null {
  const v = raw as QualityReview | null;
  return v && typeof v.score === "number" && v.criteria ? v : null;
}
