/**
 * Creates the missing message templates on a WhatsApp Business Account.
 *
 *   npm run sync-templates -w @post-lead/worker -- --waba <WABA_ID> [--audience team|lead|all]
 *
 *   npm run sync-templates -w @post-lead/worker -- --waba <WABA_ID> --demo
 *
 * --demo creates one throwaway template with a unique name and prints its
 * status, for the Meta App Review screen recording (whatsapp_business_management).
 *
 * Needs META_ACCESS_TOKEN (with whatsapp_business_management on that account)
 * and GRAPH_API_VERSION. Templates that already exist are left alone.
 */
import {
  createTemplateManager,
  syncTemplates,
  TEMPLATE_DEFINITIONS,
  templateProblems,
  type TemplateAudience,
  type TemplateDefinition,
} from "@post-lead/core";

function arg(name: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const wabaId = arg("waba");
  const audience = arg("audience") ?? "all";
  const accessToken = process.env.META_ACCESS_TOKEN;
  const apiVersion = process.env.GRAPH_API_VERSION ?? "v25.0";
  if (!wabaId || !accessToken) {
    console.error("Usage: --waba <WABA_ID> [--audience team|lead|all], with META_ACCESS_TOKEN set");
    process.exit(1);
  }

  const manager = createTemplateManager({ accessToken, apiVersion });

  if (process.argv.includes("--demo")) {
    const stamp = new Date().toISOString().slice(0, 16).replace(/\D/g, "");
    const demo: TemplateDefinition = {
      name: `post_lead_demo_${stamp}`,
      audience: "lead",
      category: "MARKETING",
      language: "pt_BR",
      body: "Oi, {{1}}! Esta é uma mensagem de demonstração do Post Lead. Responda SAIR para não receber mais mensagens.",
      examples: ["Maria"],
    };
    console.log(`Creating template ${demo.name} on WABA ${wabaId}…`);
    const created = await manager.create(wabaId, demo);
    console.log(`Created: id=${created.id} status=${created.status}`);
    const listed = (await manager.list(wabaId)).find((t) => t.name === demo.name);
    console.log(`Listed on the account: ${listed ? `${listed.name} (${listed.status}, ${listed.category})` : "not yet"}`);
    return;
  }

  for (const t of TEMPLATE_DEFINITIONS) {
    const problems = templateProblems(t);
    if (problems.length) throw new Error(`${t.name}: ${problems.join("; ")}`);
  }

  const audiences: TemplateAudience[] = audience === "all" ? ["team", "lead"] : [audience as TemplateAudience];
  const results = await syncTemplates(manager, wabaId, audiences);
  for (const r of results) console.log(`${r.name}: ${r.result}${r.status ? ` (${r.status})` : ""}${r.error ? ` — ${r.error}` : ""}`);
}

void main();
