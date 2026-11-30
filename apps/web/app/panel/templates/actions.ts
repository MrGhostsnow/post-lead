"use server";

import { createTemplateManager, demoTemplateDefinition, syncTemplates } from "@post-lead/core";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";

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

/** Creates every template the tool needs that the account does not have yet. */
export async function createMissingTemplates(): Promise<TemplateActionState> {
  await requireUser();
  const account = toolAccount();
  if (!account) return { status: "error", message: "Conta do WhatsApp da ferramenta não configurada." };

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
  if (!account) return { status: "error", message: "Conta do WhatsApp da ferramenta não configurada." };

  const demo = demoTemplateDefinition();
  try {
    const created = await account.manager.create(account.wabaId, demo);
    revalidatePath("/panel/templates");
    return { status: "done", message: `Modelo ${demo.name} criado na Meta (status ${created.status}).` };
  } catch (error) {
    return { status: "error", message: (error as Error).message };
  }
}
