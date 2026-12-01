import "server-only";
import { createTemplateManager, decryptSecret } from "@post-lead/core";
import { inArray, operations } from "@post-lead/db";
import { agencyIdsFor } from "./auth";
import { getDb } from "./server";

export type TemplateAccount = { id: string; label: string; wabaId: string; kind: "agency" | "client" };

const AGENCY = "agency";

/** WhatsApp accounts the user may manage templates on: the agency's and each connected client's. */
export async function templateAccounts(userId: string): Promise<TemplateAccount[]> {
  const accounts: TemplateAccount[] = [];
  if (process.env.META_ACCESS_TOKEN && process.env.TOOL_WABA_ID) {
    accounts.push({ id: AGENCY, label: "Agência (avisos para a equipe)", wabaId: process.env.TOOL_WABA_ID, kind: "agency" });
  }
  const agencies = await agencyIdsFor(userId);
  if (agencies.length) {
    const ops = await getDb().select().from(operations).where(inArray(operations.agencyId, agencies));
    for (const op of ops) {
      if (op.wabaId && op.accessTokenEncrypted) accounts.push({ id: op.id, label: op.name, wabaId: op.wabaId, kind: "client" });
    }
  }
  return accounts;
}

/** A template manager for one of the user's accounts, or null if it is not theirs or not usable. */
export async function templateManagerFor(userId: string, accountId: string) {
  const apiVersion = process.env.GRAPH_API_VERSION ?? "v25.0";
  const account = (await templateAccounts(userId)).find((a) => a.id === accountId);
  if (!account) return null;

  if (account.kind === "agency") {
    return { account, manager: createTemplateManager({ accessToken: process.env.META_ACCESS_TOKEN!, apiVersion }) };
  }

  const key = process.env.TOKEN_ENCRYPTION_KEY;
  if (!key) return null;
  const [op] = await getDb().select().from(operations).where(inArray(operations.id, [account.id]));
  if (!op?.accessTokenEncrypted) return null;
  return { account, manager: createTemplateManager({ accessToken: decryptSecret(op.accessTokenEncrypted, key), apiVersion }) };
}
