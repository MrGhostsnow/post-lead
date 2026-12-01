"use server";

import {
  createTemplateManager,
  demoTemplateDefinition,
  syncTemplates,
  templateProblems,
  TEMPLATE_DEFINITIONS,
  type TemplateDefinition,
} from "@post-lead/core";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { templateManagerFor } from "@/lib/templateAccounts";
import { toTemplateName } from "@/lib/templateName";

export type TemplateActionState =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "done"; message: string };

function toolAccount() {
  const accessToken = process.env.META_ACCESS_TOKEN;
  const wabaId = process.env.TOOL_WABA_ID;
  if (!accessToken || !wabaId) return null;
  return { wabaId, manager: createTemplateManager({ accessToken, apiVersion: process.env.GRAPH_API_VERSION ?? "v25.0" }) };
}

/** Creates every template the tool needs that the agency account does not have yet. */
export async function createMissingTemplates(): Promise<TemplateActionState> {
  await requireUser();
  const account = toolAccount();
  if (!account) return { status: "error", message: "Conta do WhatsApp da agência não configurada." };

  const results = await syncTemplates(account.manager, account.wabaId, ["team", "lead"]);
  revalidatePath("/panel/templates");
  const created = results.filter((r) => r.result === "created").length;
  const failed = results.filter((r) => r.result === "failed");
  if (failed.length) return { status: "error", message: `Falharam: ${failed.map((f) => `${f.name} (${f.error})`).join("; ")}` };
  return { status: "done", message: created ? `${created} modelo(s) enviado(s) para aprovação.` : "Todos os modelos já existem." };
}

/** Creates a throwaway template with a unique name, to show the flow end to end. */
export async function createDemoTemplate(): Promise<TemplateActionState> {
  await requireUser();
  const account = toolAccount();
  if (!account) return { status: "error", message: "Conta do WhatsApp da agência não configurada." };

  const demo = demoTemplateDefinition();
  try {
    const created = await account.manager.create(account.wabaId, demo);
    revalidatePath("/panel/templates");
    return { status: "done", message: `Modelo ${demo.name} criado na Meta (status ${created.status}).` };
  } catch (error) {
    return { status: "error", message: (error as Error).message };
  }
}

const PROBLEM_PT: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/body starts with a variable/, () => "O texto não pode começar com uma variável. Comece com uma palavra, por exemplo “Oi, {{1}}”."],
  [/body ends with a variable/, () => "O texto não pode terminar com uma variável. Termine com uma palavra ou pontuação."],
  [/variables must be/, () => "As variáveis precisam estar em ordem: {{1}}, {{2}}, {{3}}…"],
  [/(\d+) variables but (\d+) examples/, (m) => `O texto tem ${m[1]} variável(is), mas você deu ${m[2]} exemplo(s). Dê um exemplo para cada.`],
  [/button "(.+)" is over 25/, (m) => `O botão “${m[1]}” passa de 25 caracteres.`],
  [/name must be/, () => "Dê um nome ao modelo."],
];

const lines = (v: FormDataEntryValue | null) =>
  String(v ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

/** Validates a template written in the panel and submits it to Meta on the chosen account. */
export async function createCustomTemplate(_prev: TemplateActionState, formData: FormData): Promise<TemplateActionState> {
  const user = await requireUser();
  const accountId = String(formData.get("account") ?? "");
  const target = await templateManagerFor(user.id, accountId);
  if (!target) return { status: "error", message: "Escolha uma conta de WhatsApp da lista." };

  const name = toTemplateName(String(formData.get("name") ?? ""));
  const body = String(formData.get("body") ?? "").trim();
  const category = String(formData.get("category")) === "UTILITY" ? "UTILITY" : "MARKETING";
  const examples = lines(formData.get("examples"));
  const buttons = lines(formData.get("buttons"));

  if (!name) return { status: "error", message: "Dê um nome ao modelo." };
  if (body.length < 10) return { status: "error", message: "Escreva o texto da mensagem." };
  if (body.length > 1024) return { status: "error", message: "O texto passa de 1.024 caracteres." };
  if (buttons.length > 3) return { status: "error", message: "No máximo 3 botões." };
  if (TEMPLATE_DEFINITIONS.some((t) => t.name === name)) {
    return { status: "error", message: "Esse nome é de um modelo do sistema. Escolha outro." };
  }

  const definition: TemplateDefinition = {
    name,
    audience: target.account.kind === "agency" ? "team" : "lead",
    category,
    language: "pt_BR",
    body,
    examples,
    ...(buttons.length ? { buttons } : {}),
  };

  const problems = templateProblems(definition);
  if (problems.length) {
    const first = problems[0]!;
    for (const [re, msg] of PROBLEM_PT) {
      const m = first.match(re);
      if (m) return { status: "error", message: msg(m) };
    }
    return { status: "error", message: first };
  }

  try {
    const existing = await target.manager.list(target.account.wabaId);
    if (existing.some((t) => t.name === name)) {
      return { status: "error", message: `Já existe um modelo “${name}” nesta conta. Use outro nome.` };
    }
    const created = await target.manager.create(target.account.wabaId, definition);
    revalidatePath("/panel/templates");
    return {
      status: "done",
      message: `Modelo “${name}” enviado para a Meta em ${target.account.label}. Status: ${created.status === "APPROVED" ? "aprovado" : "em análise"}.`,
    };
  } catch (error) {
    return { status: "error", message: `A Meta recusou: ${(error as Error).message}` };
  }
}
