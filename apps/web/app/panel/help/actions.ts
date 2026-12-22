"use server";

import { requireUser } from "@/lib/auth";
import { HELP_GUIDE } from "@/lib/helpGuide";

export type HelpTurn = { role: "user" | "assistant"; text: string };
export type HelpAnswer = { ok: true; text: string } | { ok: false; message: string };

const MAX_TURNS = 20;
const MAX_CHARS = 1500;

const SYSTEM = `Você é o assistente de ajuda do painel Post Lead, usado pela equipe de uma agência que atende clientes pelo WhatsApp.

Responda só com base no guia abaixo. Se a resposta não estiver no guia, diga que não sabe e sugira falar com quem administra o Post Lead. Nunca invente botões, telas ou recursos.

Como responder:
- Português do Brasil, direto, tratando por "você".
- Curto: até cerca de 120 palavras, a não ser que pedirem um passo a passo.
- Para passos, use uma lista numerada simples ("1. ", "2. "). Sem títulos, sem tabelas, sem negrito com asteriscos.
- Cite os nomes dos botões e telas exatamente como estão no guia, entre aspas.
- Você só orienta: não consegue ver os dados dos clientes nem mudar nada na plataforma. Se pedirem isso, explique onde a pessoa faz.

A pessoa está agora na tela: {{PAGE}}

Guia do painel:
${HELP_GUIDE}`;

/** Where the user is, in words the guide uses, so "como faço isso aqui?" has a referent. */
function pageName(path: string): string {
  if (/\/assistant/.test(path)) return "IA de atendimento de um cliente";
  if (/\/quality/.test(path)) return "Qualidade do atendimento de um cliente";
  if (/\/campaigns\/new/.test(path)) return "Nova campanha";
  if (/\/campaigns/.test(path)) return "Campanhas de um cliente";
  if (/\/edit/.test(path)) return "Configurar (editar cliente)";
  if (/\/operations\/new/.test(path)) return "Novo cliente";
  if (/\/operations\//.test(path)) return "página de um cliente";
  if (/\/templates/.test(path)) return "Modelos";
  if (/\/sandbox/.test(path)) return "Sandbox";
  return "Visão geral (todos os clientes)";
}

export async function askHelp(input: { turns: HelpTurn[]; path: string }): Promise<HelpAnswer> {
  await requireUser();
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return { ok: false, message: "A ajuda está indisponível: a chave da IA não está configurada." };

  const turns = input.turns
    .slice(-MAX_TURNS)
    .filter((t) => (t.role === "user" || t.role === "assistant") && typeof t.text === "string" && t.text.trim())
    .map((t) => ({ role: t.role, content: t.text.slice(0, MAX_CHARS) }));
  while (turns[0] && turns[0].role !== "user") turns.shift();
  if (turns.at(-1)?.role !== "user") return { ok: false, message: "Escreva uma pergunta." };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_HELP_MODEL ?? "claude-haiku-5-5",
        max_tokens: 800,
        system: SYSTEM.replace("{{PAGE}}", pageName(String(input.path ?? ""))),
        messages: turns,
      }),
      signal: controller.signal,
    });
    const json = (await response.json().catch(() => null)) as
      | { content?: { type: string; text?: string }[]; error?: { message?: string } }
      | null;
    if (!response.ok) {
      console.error("[help] Claude error", response.status, json?.error?.message);
      return { ok: false, message: "A ajuda não respondeu agora. Tente de novo em instantes." };
    }
    const text = (json?.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("").trim();
    return text ? { ok: true, text } : { ok: false, message: "A ajuda não respondeu agora. Tente de novo em instantes." };
  } catch (error) {
    console.error("[help] request failed", error);
    return { ok: false, message: "A ajuda não respondeu agora. Tente de novo em instantes." };
  } finally {
    clearTimeout(timer);
  }
}
