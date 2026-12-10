import {
  readAssistantState,
  reviewable,
  type QualityReview,
  type QualityReviewer,
  type ReviewTurn,
} from "@post-lead/core";
import { and, asc, eq, gte, inArray, leads, messages, operations, sql, type Database } from "@post-lead/db";

const HOUR_MS = 60 * 60 * 1000;

/** A conversation is reviewed after it has been quiet this long (or again when it grows). */
export const REVIEW_AFTER_QUIET_MS = 6 * HOUR_MS;
/** Conversations older than this are not reviewed automatically. */
const REVIEW_WINDOW_MS = 14 * 24 * HOUR_MS;

const SENDER_TO_TURN = { lead: "lead", automation: "assistant", business_app: "person" } as const;

/** The conversation as review turns, oldest first. Media without text shows as its type. */
export async function conversationTurns(db: Database, leadId: string): Promise<ReviewTurn[]> {
  const rows = await db.select().from(messages).where(eq(messages.leadId, leadId)).orderBy(asc(messages.sentAt));
  return rows.map((m) => ({
    from: SENDER_TO_TURN[m.sender],
    text: m.body?.trim() || `[${m.type}]`,
    at: m.sentAt,
  }));
}

export type ReviewResult = { status: "reviewed"; review: QualityReview } | { status: "skipped"; reason: string };

/** Reviews one lead's conversation now and stores the result on the lead. */
export async function reviewLeadConversation(db: Database, reviewer: QualityReviewer, leadId: string, now = new Date()): Promise<ReviewResult> {
  const [row] = await db
    .select({ lead: leads, businessName: operations.name })
    .from(leads)
    .innerJoin(operations, eq(operations.id, leads.operationId))
    .where(eq(leads.id, leadId));
  if (!row) return { status: "skipped", reason: "lead not found" };

  const turns = await conversationTurns(db, leadId);
  if (!reviewable(turns)) return { status: "skipped", reason: "conversa curta demais para avaliar" };

  const result = await reviewer.review({ businessName: row.businessName, turns });
  const review: QualityReview = { ...result, reviewedAt: now.toISOString(), messageCount: turns.length };
  await db.update(leads).set({ qualityReview: review, updatedAt: now }).where(eq(leads.id, leadId));
  return { status: "reviewed", review };
}

/**
 * Reviews conversations that went quiet: not reviewed yet, or with new
 * messages since the last review. A few per run, to keep API use steady.
 */
export async function reviewQuietConversations(db: Database, reviewer: QualityReviewer, now = new Date(), limit = 5): Promise<number> {
  const candidates = await db
    .select({
      id: leads.id,
      review: leads.qualityReview,
      count: sql<number>`count(${messages.id})::int`,
      last: sql<Date>`max(${messages.sentAt})`,
      hasBusiness: sql<boolean>`bool_or(${messages.sender} <> 'lead')`,
    })
    .from(leads)
    .innerJoin(messages, eq(messages.leadId, leads.id))
    .where(gte(leads.receivedAt, new Date(now.getTime() - REVIEW_WINDOW_MS)))
    .groupBy(leads.id)
    .having(sql`max(${messages.sentAt}) < ${new Date(now.getTime() - REVIEW_AFTER_QUIET_MS).toISOString()}::timestamptz and count(${messages.id}) >= 3`);

  const due = candidates.filter((c) => {
    if (!c.hasBusiness) return false;
    const reviewed = (c.review as { messageCount?: number } | null)?.messageCount;
    return reviewed === undefined || c.count > reviewed;
  });

  let done = 0;
  for (const c of due.slice(0, limit)) {
    try {
      const r = await reviewLeadConversation(db, reviewer, c.id, now);
      if (r.status === "reviewed") done += 1;
    } catch (error) {
      console.error(`[quality] review failed for lead ${c.id}`, error);
    }
  }
  return done;
}

/** When a person became responsible for the lead: arrival, or the AI handoff; null while the AI talks. */
export function humanResponsibleFrom(lead: { receivedAt: Date; handedOffAt: Date | null; assistantState: unknown }): Date | null {
  const state = readAssistantState(lead.assistantState);
  if (!state) return lead.receivedAt;
  return lead.handedOffAt;
}

/** Messages of many leads at once, grouped by lead, for the quality page. */
export async function messagesByLead(db: Database, leadIds: string[]) {
  const out = new Map<string, { sender: "lead" | "automation" | "business_app"; sentAt: Date }[]>();
  if (leadIds.length === 0) return out;
  const rows = await db
    .select({ leadId: messages.leadId, sender: messages.sender, sentAt: messages.sentAt })
    .from(messages)
    .where(and(inArray(messages.leadId, leadIds)));
  for (const r of rows) {
    if (!r.leadId) continue;
    const list = out.get(r.leadId) ?? [];
    list.push({ sender: r.sender, sentAt: r.sentAt });
    out.set(r.leadId, list);
  }
  return out;
}
