import "server-only";
import { createTemplateManager, decryptSecret, templateOffersOptOut, type TemplateStatus } from "@post-lead/core";
import type { operations } from "@post-lead/db";
import { libraryFor } from "./templateAccounts";

type Operation = typeof operations.$inferSelect;

export type CampaignTemplate = {
  name: string;
  body: string;
  example: string | null;
  buttons: string[];
  /** Status on the client's WhatsApp account; null when it could not be read. */
  status: string | null;
  /** Why it cannot be used, or null. */
  problem: string | null;
};

const apiVersion = () => process.env.GRAPH_API_VERSION ?? "v25.0";

/** Approval status of every template on the account that sends this client's messages. */
async function accountTemplates(operation: Operation): Promise<TemplateStatus[] | null> {
  try {
    if (operation.wabaId && operation.accessTokenEncrypted && process.env.TOKEN_ENCRYPTION_KEY) {
      const token = decryptSecret(operation.accessTokenEncrypted, process.env.TOKEN_ENCRYPTION_KEY);
      return await createTemplateManager({ accessToken: token, apiVersion: apiVersion() }).list(operation.wabaId);
    }
    if (process.env.META_ACCESS_TOKEN && process.env.TOOL_WABA_ID) {
      return await createTemplateManager({ accessToken: process.env.META_ACCESS_TOKEN, apiVersion: apiVersion() }).list(process.env.TOOL_WABA_ID);
    }
  } catch {
    return null;
  }
  return null;
}

/** The agency's marketing templates, with whether each can be used in a campaign for this client. */
export async function campaignTemplates(operation: Operation): Promise<{ templates: CampaignTemplate[]; statusKnown: boolean }> {
  const [library, onAccount] = await Promise.all([libraryFor([operation.agencyId]), accountTemplates(operation)]);
  const templates = library
    .filter((t) => t.category === "MARKETING")
    .map((t) => {
      const status = onAccount ? (onAccount.find((a) => a.name === t.name && a.language === "pt_BR")?.status ?? "MISSING") : null;
      let problem: string | null = null;
      if (!templateOffersOptOut(t.body, t.buttons)) problem = "Sem opção de sair da lista (botão ou “responda SAIR”)";
      else if (status === "MISSING") problem = "Ainda não enviado para a conta deste cliente";
      else if (status && status !== "APPROVED") problem = status === "PENDING" ? "Em análise pela Meta" : "Não aprovado pela Meta";
      return { name: t.name, body: t.body, example: t.example, buttons: t.buttons, status, problem };
    });
  return { templates, statusKnown: onAccount !== null };
}
