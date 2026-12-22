import "server-only";
import { computeWeeklyReport, HANDOFF_LABEL, historyBaseline, leadTemperature, readAssistantState, type Temperature } from "@post-lead/core";
import { and, assistantVersions, contacts, desc, eq, events, gte, historyMessages, inArray, isNotNull, leads, messages, operations, people, sql } from "@post-lead/db";
import { getDb } from "./server";

type Operation = typeof operations.$inferSelect;

const DAY_MS = 24 * 60 * 60 * 1000;

export async function operationsOverview(agencyIds: string[]) {
  if (agencyIds.length === 0) return [];
  const db = getDb();
  const ops = await db.select().from(operations).where(inArray(operations.agencyId, agencyIds)).orderBy(operations.name);
  if (ops.length === 0) return [];

  const since = new Date(Date.now() - 7 * DAY_MS);
  const openRows = await db
    .select({
      operationId: leads.operationId,
      stage: leads.stage,
      receivedAt: leads.receivedAt,
      lastInboundAt: leads.lastInboundAt,
      lastBusinessReplyAt: leads.lastBusinessReplyAt,
    })
    .from(leads)
    .where(inArray(leads.operationId, ops.map((o) => o.id)));

  const now = new Date();
  return ops.map((op) => {
    const rows = openRows.filter((r) => r.operationId === op.id);
    const temps = rows.map((r) => leadTemperature(r, now, op.firstResponseMinutes));
    return {
      operation: op,
      leadsLast7Days: rows.filter((r) => r.receivedAt >= since).length,
      open: temps.filter((t) => t !== "closed").length,
      late: temps.filter((t) => t === "late").length,
      waiting: temps.filter((t) => t === "waiting").length,
    };
  });
}

export type LeadRow = {
  id: string;
  contactName: string | null;
  contactPhone: string;
  source: string;
  campaign: string | null;
  knownContact: boolean;
  stage: string;
  saleValueCents: number | null;
  /** "Com a IA", or the handoff reason, for leads that went through the assistant. */
  assistantLabel: string | null;
  handoffSummary: string | null;
  ownerName: string | null;
  receivedAt: Date;
  temperature: Temperature;
  /** The assistant is still talking to this lead. */
  assistantActive: boolean;
  /** Since when the business owes an answer; null when nothing is owed. */
  waitingSince: Date | null;
  /** Newest message of the conversation, from either side. */
  lastMessage: LastMessage | null;
};

export type LastMessage = {
  sender: "lead" | "automation" | "business_app";
  type: string;
  /** Text, caption or audio transcript, cut short. */
  text: string | null;
  at: Date;
};

type RawLastMessage = { sender: LastMessage["sender"]; type: string; text: string | null; at: string };

export async function operationLeads(operation: Operation, limit = 100): Promise<LeadRow[]> {
  const db = getDb();
  const rows = await db
    .select({
      id: leads.id,
      contactName: leads.contactName,
      contactPhone: leads.contactPhone,
      source: leads.source,
      campaign: leads.campaign,
      knownContact: leads.knownContact,
      stage: leads.stage,
      saleValueCents: leads.saleValueCents,
      assistantState: leads.assistantState,
      handedOffAt: leads.handedOffAt,
      handoffSummary: leads.handoffSummary,
      receivedAt: leads.receivedAt,
      lastInboundAt: leads.lastInboundAt,
      lastBusinessReplyAt: leads.lastBusinessReplyAt,
      ownerName: people.name,
      lastMessage: sql<RawLastMessage | null>`(
        select json_build_object('sender', m.sender, 'type', m.type, 'text', left(coalesce(m.transcript, m.body), 140), 'at', m.sent_at)
          from messages m where m.lead_id = ${leads.id}
         order by m.sent_at desc limit 1)`,
    })
    .from(leads)
    .leftJoin(people, eq(people.id, leads.ownerPersonId))
    .where(eq(leads.operationId, operation.id))
    // Most recent conversation first, so a lead who just wrote is easy to find.
    .orderBy(sql`coalesce((select max(m.sent_at) from messages m where m.lead_id = ${leads.id}), ${leads.receivedAt}) desc`)
    .limit(limit);

  const now = new Date();
  const order: Record<Temperature, number> = { late: 0, waiting: 1, ok: 2, closed: 3 };
  return rows
    .map(({ assistantState, lastMessage, ...r }) => {
      const state = readAssistantState(assistantState);
      const assistantActive = state?.status === "active";
      const temperature = leadTemperature({ ...r, assistantActive }, now, operation.firstResponseMinutes);
      const owed = temperature === "late" || temperature === "waiting";
      return {
        ...r,
        assistantActive,
        waitingSince: owed && r.lastInboundAt ? new Date(Math.max(r.lastInboundAt.getTime(), r.handedOffAt?.getTime() ?? 0)) : null,
        assistantLabel: !state
          ? null
          : assistantActive
            ? "Com a IA agora"
            : state.status === "stopped"
              ? "Vendedor assumiu da IA"
              : `IA passou: ${HANDOFF_LABEL[state.handoffReason ?? "complete"]}`,
        temperature,
        lastMessage: lastMessage ? { ...lastMessage, at: new Date(lastMessage.at) } : null,
      };
    })
    .sort((a, b) => order[a.temperature] - order[b.temperature]);
}

export type ConversationMessage = { id: string; sender: LastMessage["sender"]; type: string; text: string | null; at: Date };

/** The newest messages of one lead, oldest first, for the side panel. */
export async function leadConversation(operationId: string, leadId: string, limit = 8): Promise<ConversationMessage[]> {
  const rows = await getDb()
    .select({ id: messages.id, sender: messages.sender, type: messages.type, body: messages.body, transcript: messages.transcript, at: messages.sentAt })
    .from(messages)
    .innerJoin(leads, eq(leads.id, messages.leadId))
    .where(and(eq(messages.leadId, leadId), eq(leads.operationId, operationId)))
    .orderBy(desc(messages.sentAt))
    .limit(limit);
  return rows.reverse().map(({ body, transcript, ...m }) => ({ ...m, text: (transcript ?? body)?.slice(0, 600) ?? null }));
}

export async function operationPeople(operationId: string) {
  return getDb().select().from(people).where(eq(people.operationId, operationId)).orderBy(people.role, people.name);
}

export async function lastSevenDays(operationId: string) {
  const db = getDb();
  const [operation] = await db.select({ businessHours: operations.businessHours }).from(operations).where(eq(operations.id, operationId));
  const rows = await db
    .select()
    .from(leads)
    .where(and(eq(leads.operationId, operationId), gte(leads.receivedAt, new Date(Date.now() - 7 * DAY_MS))));
  return computeWeeklyReport(rows, operation?.businessHours);
}

/** What activation brought in: history, known contacts, and numbers marked as not a lead. */
export async function activationSummary(operationId: string) {
  const db = getDb();
  const [history] = await db
    .select({ messages: sql<number>`count(*)::int`, since: sql<Date | null>`min(${historyMessages.sentAt})` })
    .from(historyMessages)
    .where(eq(historyMessages.operationId, operationId));
  const [known] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(contacts)
    .where(and(eq(contacts.operationId, operationId), sql`(${contacts.inAddressBook} or ${contacts.lastMessageAt} is not null)`));
  const [ignored] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(contacts)
    .where(and(eq(contacts.operationId, operationId), isNotNull(contacts.ignoredAt)));
  const [declined] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(events)
    .where(and(eq(events.operationId, operationId), eq(events.type, "history_declined")));
  // The "before": how the client answered in the history, without the address book.
  const addressBook = new Set(
    (await db.select({ phone: contacts.phone }).from(contacts)
      .where(and(eq(contacts.operationId, operationId), eq(contacts.inAddressBook, true)))).map((c) => c.phone),
  );
  const points = (await db
    .select({ contactPhone: historyMessages.contactPhone, direction: historyMessages.direction, sentAt: historyMessages.sentAt })
    .from(historyMessages)
    .where(eq(historyMessages.operationId, operationId))).filter((p) => !addressBook.has(p.contactPhone));
  const [faq] = await db
    .select({ payload: events.payload, createdAt: events.createdAt })
    .from(events)
    .where(and(eq(events.operationId, operationId), eq(events.type, "faq_suggestions")))
    .orderBy(desc(events.createdAt))
    .limit(1);
  return {
    before: points.length ? historyBaseline(points) : null,
    faqSuggestions: ((faq?.payload as { questions?: string[] } | undefined)?.questions ?? []) as string[],
    historyMessages: history?.messages ?? 0,
    historySince: history?.since ? new Date(history.since) : null,
    knownContacts: known?.count ?? 0,
    ignored: ignored?.count ?? 0,
    historyDeclined: (declined?.count ?? 0) > 0,
  };
}

/** Leads that got each assistant opening, and how many wrote back after it. */
export async function openingStats(operationId: string) {
  const rows = await getDb()
    .select({ state: leads.assistantState, firstContactAt: leads.firstContactAt, firstLeadReplyAt: leads.firstLeadReplyAt })
    .from(leads)
    .where(and(eq(leads.operationId, operationId), isNotNull(leads.assistantState), isNotNull(leads.firstContactAt)));
  const stats = [0, 1].map((variant) => ({ variant, leads: 0, replied: 0 }));
  for (const r of rows) {
    const state = readAssistantState(r.state);
    if (!state) continue;
    stats[state.openingVariant]!.leads += 1;
    if (r.firstLeadReplyAt) stats[state.openingVariant]!.replied += 1;
  }
  return stats;
}

export async function assistantVersionList(operationId: string, limit = 10) {
  return getDb()
    .select({ id: assistantVersions.id, createdAt: assistantVersions.createdAt })
    .from(assistantVersions)
    .where(eq(assistantVersions.operationId, operationId))
    .orderBy(desc(assistantVersions.createdAt))
    .limit(limit);
}

export async function weeklyReports(operationId: string, limit = 6) {
  const rows = await getDb()
    .select({ createdAt: events.createdAt, payload: events.payload })
    .from(events)
    .where(and(eq(events.operationId, operationId), eq(events.type, "weekly_report")))
    .orderBy(desc(events.createdAt))
    .limit(limit);
  return rows.map((r) => ({
    createdAt: r.createdAt,
    report: (r.payload as { report?: ReturnType<typeof computeWeeklyReport> }).report ?? null,
  }));
}

export async function stageCounts(operationId: string) {
  const rows = await getDb()
    .select({ stage: leads.stage, count: sql<number>`count(*)::int` })
    .from(leads)
    .where(eq(leads.operationId, operationId))
    .groupBy(leads.stage);
  const counts = { new: 0, in_progress: 0, won: 0, lost: 0, no_reply: 0 };
  for (const r of rows) counts[r.stage] = r.count;
  return counts;
}
