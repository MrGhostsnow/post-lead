"use server";

import {
  createTemplateManager,
  demoTemplateDefinition,
  libraryTemplateDefinition,
  syncTemplates,
  templateProblems,
  TEMPLATE_DEFINITIONS,
} from "@post-lead/core";
import { and, eq, templateLibrary } from "@post-lead/db";
import { revalidatePath } from "next/cache";
import { agencyIdsFor, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/server";
import { connectedClients, syncClient } from "@/lib/templateAccounts";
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

/** Creates every system template the agency account does not have yet. */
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

const lines = (v: FormDataEntryValue | null) =>
  String(v ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

/** Summary of submitting to each connected client, in plain words. */
function syncSummary(results: { client: string; ok: boolean; detail?: string }[]) {
  if (results.length === 0) return "Nenhum cliente conectado ainda: ele vai para cada cliente quando o WhatsApp dele for conectado.";
  const failed = results.filter((r) => !r.ok);
  const okCount = results.length - failed.length;
  const head = `Enviado para aprovação em ${okCount} de ${results.length} ${results.length === 1 ? "cliente" : "clientes"}.`;
  return failed.length ? `${head} Falhou em: ${failed.map((f) => `${f.client} (${f.detail})`).join("; ")}.` : head;
}

/**
 * Saves a lead template to the agency's library and submits it to every
 * connected client. {{1}} is always the lead's first name.
 */
export async function createLibraryTemplate(_prev: TemplateActionState, formData: FormData): Promise<TemplateActionState> {
  const user = await requireUser();
  const agencyId = (await agencyIdsFor(user.id))[0];
  if (!agencyId) return { status: "error", message: "Você não faz parte de nenhuma agência." };

  const name = toTemplateName(String(formData.get("name") ?? ""));
  const body = String(formData.get("body") ?? "").trim();
  const category = String(formData.get("category")) === "UTILITY" ? "UTILITY" : "MARKETING";
  const example = String(formData.get("example") ?? "").trim() || null;
  const buttons = lines(formData.get("buttons"));

  if (!name) return { status: "error", message: "Dê um nome ao modelo." };
  if (body.length < 10) return { status: "error", message: "Escreva o texto da mensagem." };
  if (body.length > 1024) return { status: "error", message: "O texto passa de 1.024 caracteres." };
  const vars = [...body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => m[1]);
  if (vars.length !== 1 || vars[0] !== "1") {
    return { status: "error", message: "Use o nome do lead uma vez no texto (botão “Inserir nome do lead”). É a única informação que muda a cada envio." };
  }
  if (!example) return { status: "error", message: "Dê um exemplo de nome para a Meta, como “Maria”." };
  if (buttons.length > 3) return { status: "error", message: "No máximo 3 botões." };
  if (TEMPLATE_DEFINITIONS.some((t) => t.name === name)) return { status: "error", message: "Esse nome é de um modelo do sistema. Escolha outro." };

  const row = { name, category, body, example, buttons } as { name: string; category: "MARKETING" | "UTILITY"; body: string; example: string; buttons: string[] };
  const definition = libraryTemplateDefinition(row);
  const problems = templateProblems(definition);
  if (problems.some((p) => p.includes("starts with"))) return { status: "error", message: "O texto não pode começar com o nome do lead. Comece com “Oi, …”." };
  if (problems.some((p) => p.includes("ends with"))) return { status: "error", message: "O texto não pode terminar com o nome do lead. Termine com uma palavra ou pontuação." };
  if (problems.some((p) => p.includes("over 25"))) return { status: "error", message: "Cada botão pode ter até 25 caracteres." };
  if (problems.length) return { status: "error", message: problems[0]! };

  const db = getDb();
  const [dupe] = await db.select().from(templateLibrary).where(and(eq(templateLibrary.agencyId, agencyId), eq(templateLibrary.name, name)));
  if (dupe) return { status: "error", message: `Já existe um modelo “${name}”. Use outro nome.` };

  await db.insert(templateLibrary).values({ agencyId, ...row });

  const results: { client: string; ok: boolean; detail?: string }[] = [];
  for (const client of await connectedClients([agencyId])) {
    try {
      const created = await client.manager.create(client.wabaId, definition);
      results.push({ client: client.name, ok: true, detail: created.status });
    } catch (error) {
      results.push({ client: client.name, ok: false, detail: (error as Error).message });
    }
  }
  revalidatePath("/panel/templates");
  return { status: "done", message: `Modelo “${name}” salvo. ${syncSummary(results)}` };
}

/** Re-submits whatever is missing on each connected client (e.g. after a failure). */
export async function syncAllClients(): Promise<TemplateActionState> {
  const user = await requireUser();
  const agencyId = (await agencyIdsFor(user.id))[0];
  if (!agencyId) return { status: "error", message: "Você não faz parte de nenhuma agência." };

  const results: { client: string; ok: boolean; detail?: string }[] = [];
  for (const client of await connectedClients([agencyId])) {
    try {
      const failed = (await syncClient(client, agencyId)).filter((x) => x.result === "failed");
      results.push({ client: client.name, ok: failed.length === 0, detail: failed.map((f) => f.name).join(", ") });
    } catch (error) {
      results.push({ client: client.name, ok: false, detail: (error as Error).message });
    }
  }
  revalidatePath("/panel/templates");
  return { status: "done", message: syncSummary(results) };
}
