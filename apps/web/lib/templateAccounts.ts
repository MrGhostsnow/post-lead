import "server-only";
import {
  createTemplateManager,
  decryptSecret,
  libraryTemplateDefinition,
  syncTemplates,
  type TemplateManager,
  type TemplateStatus,
  type TemplateSyncResult,
} from "@post-lead/core";
import { and, eq, inArray, isNotNull, operations, templateLibrary } from "@post-lead/db";
import { getDb } from "./server";

export type ClientAccount = { operationId: string; name: string; wabaId: string; manager: TemplateManager };

const apiVersion = () => process.env.GRAPH_API_VERSION ?? "v25.0";

/** Clients of these agencies whose WhatsApp was connected through the panel (we hold their token). */
export async function connectedClients(agencyIds: string[]): Promise<ClientAccount[]> {
  const key = process.env.TOKEN_ENCRYPTION_KEY;
  if (!key || agencyIds.length === 0) return [];
  const ops = await getDb()
    .select()
    .from(operations)
    .where(and(inArray(operations.agencyId, agencyIds), isNotNull(operations.wabaId), isNotNull(operations.accessTokenEncrypted)));
  return ops.map((op) => ({
    operationId: op.id,
    name: op.name,
    wabaId: op.wabaId!,
    manager: createTemplateManager({ accessToken: decryptSecret(op.accessTokenEncrypted!, key), apiVersion: apiVersion() }),
  }));
}

export async function libraryFor(agencyIds: string[]) {
  if (agencyIds.length === 0) return [];
  return getDb().select().from(templateLibrary).where(inArray(templateLibrary.agencyId, agencyIds)).orderBy(templateLibrary.createdAt);
}

/** Submits the agency's library (and the system's lead templates) to one client; existing ones are left alone. */
export async function syncClient(client: ClientAccount, agencyId: string): Promise<TemplateSyncResult[]> {
  const library = await getDb().select().from(templateLibrary).where(eq(templateLibrary.agencyId, agencyId));
  return syncTemplates(client.manager, client.wabaId, ["lead"], library.map(libraryTemplateDefinition));
}

/** Status of every template on each client's account; an error per client instead of failing the page. */
export async function clientTemplateStatuses(clients: ClientAccount[]) {
  return Promise.all(
    clients.map(async (c) => {
      try {
        return { operationId: c.operationId, name: c.name, templates: await c.manager.list(c.wabaId), error: null as string | null };
      } catch (error) {
        return { operationId: c.operationId, name: c.name, templates: [] as TemplateStatus[], error: (error as Error).message };
      }
    }),
  );
}
