"use server";

import { and, eq, leads, operations, people, sql } from "@post-lead/db";
import { revalidatePath } from "next/cache";
import { requireOperation, requireUser } from "@/lib/auth";
import { getDb } from "@/lib/server";

/** Invalidates every client link sent so far and issues a new one. */
export async function revokeClientLinks(operationId: string) {
  const user = await requireUser();
  if (!(await requireOperation(user.id, operationId))) return;

  await getDb()
    .update(operations)
    .set({ clientLinkVersion: sql`${operations.clientLinkVersion} + 1`, updatedAt: new Date() })
    .where(eq(operations.id, operationId));
  revalidatePath(`/panel/operations/${operationId}`);
}

/**
 * Deletes a lead and everything hanging off it (messages, scheduled actions,
 * events), so the same number starts from zero next time. Meant for test leads.
 */
export async function deleteLead(operationId: string, leadId: string) {
  const user = await requireUser();
  if (!(await requireOperation(user.id, operationId))) return;

  const db = getDb();
  await db.transaction(async (tx) => {
    await tx.update(people).set({ pendingSaleValueLeadId: null }).where(eq(people.pendingSaleValueLeadId, leadId));
    await tx.delete(leads).where(and(eq(leads.id, leadId), eq(leads.operationId, operationId)));
  });
  revalidatePath(`/panel/operations/${operationId}`);
}
