import {
  buildReview,
  conversationWaits,
  downloadWhatsAppMedia,
  hoursInWords,
  median,
  readAssistantState,
  readQualityReview,
  readReviewSettings,
  reviewable,
  timeLevel,
  FOLLOW_UP_DUE_HOURS,
  type MeasuredInput,
  type QualityReview,
  type QualityReviewer,
  type ReviewTurn,
  TranscriptionError,
  type Transcriber,
  type Wait,
} from "@post-lead/core";
import { and, asc, eq, gte, inArray, isNotNull, isNull, leads, messages, operations, sql, type Database } from "@post-lead/db";

const HOUR_MS = 60 * 60 * 1000;

/** A conversation is reviewed after it has been quiet this long (or again when it grows). */
export const REVIEW_AFTER_QUIET_MS = 6 * HOUR_MS;
/** Conversations older than this are not reviewed automatically. */
const REVIEW_WINDOW_MS = 14 * 24 * HOUR_MS;
/** WhatsApp keeps media for about 30 days; older audio cannot be downloaded. */
const MEDIA_WINDOW_MS = 29 * 24 * HOUR_MS;

const SENDER_TO_TURN = { lead: "lead", automation: "assistant", business_app: "person" } as const;
const AUDIO_TYPES = ["audio", "voice"];

type MessageRow = typeof messages.$inferSelect;

/** The conversation as review turns, oldest first, with captions and audio transcripts. */
export function toTurns(rows: MessageRow[]): ReviewTurn[] {
  return rows.map((m) => {
    const audio = AUDIO_TYPES.includes(m.type);
    return {
      from: SENDER_TO_TURN[m.sender],
      type: audio ? "audio" : m.type,
      text: (audio ? m.transcript : m.body)?.trim() ?? "",
      at: m.sentAt,
      untranscribed: audio && !m.transcript?.trim(),
    };
  });
}

export async function conversationTurns(db: Database, leadId: string): Promise<ReviewTurn[]> {
  return toTurns(await db.select().from(messages).where(eq(messages.leadId, leadId)).orderBy(asc(messages.sentAt)));
}

/** When a person became responsible for the lead: arrival, or the AI handoff; null while the AI talks. */
export function humanResponsibleFrom(lead: { receivedAt: Date; handedOffAt: Date | null; assistantState: unknown }): Date | null {
  const state = readAssistantState(lead.assistantState);
  if (!state) return lead.receivedAt;
  return lead.handedOffAt;
}

/**
 * Response time for the review. An answered wait counts as measured; an open
 * one only once it is already past the terrible line (before that it may still
 * turn out fine).
 */
export function measuredWaits(waits: Wait[]): Pick<MeasuredInput, "firstWaitMinutes" | "laterWaitMinutes"> {
  const counts = (w: Wait) => w.end !== null || timeLevel(w.minutes, w.first) === "terrible";
  const first = waits.find((w) => w.first);
  const later = waits.filter((w) => !w.first && counts(w)).map((w) => w.minutes);
  return {
    firstWaitMinutes: first && counts(first) ? first.minutes : null,
    laterWaitMinutes: median(later),
  };
}

export type ReviewResult = { status: "reviewed"; review: QualityReview } | { status: "skipped"; reason: string };

/** Reviews one lead's conversation now and stores the result on the lead. */
export async function reviewLeadConversation(db: Database, reviewer: QualityReviewer, leadId: string, now = new Date()): Promise<ReviewResult> {
  const [row] = await db
    .select({ lead: leads, operation: operations })
    .from(leads)
    .innerJoin(operations, eq(operations.id, leads.operationId))
    .where(eq(leads.id, leadId));
  if (!row) return { status: "skipped", reason: "lead not found" };
  const { lead, operation } = row;

  const rows = await db.select().from(messages).where(eq(messages.leadId, leadId)).orderBy(asc(messages.sentAt));
  const turns = toTurns(rows);
  if (!reviewable(turns)) return { status: "skipped", reason: "nenhuma resposta de uma pessoa para avaliar" };

  const waits = conversationWaits(
    rows.map((m) => ({ sender: m.sender, sentAt: m.sentAt })),
    humanResponsibleFrom(lead),
    operation.businessHours,
    now,
  );
  const lastLead = rows.filter((m) => m.sender === "lead").at(-1);
  const settings = readReviewSettings(operation.reviewSettings);
  const measured: MeasuredInput = {
    ...measuredWaits(waits),
    outcome: lead.stage === "won" ? "won" : lead.stage === "lost" ? "lost" : null,
    hoursSinceLastLeadMessage: lastLead ? (now.getTime() - lastLead.sentAt.getTime()) / HOUR_MS : null,
    disabled: settings.disabled,
  };

  const assessment = await reviewer.assess({
    context: {
      company: operation.name,
      products: settings.products,
      payment: settings.payment,
      delivery: settings.delivery,
      hours: hoursInWords(operation.businessHours),
      campaigns: settings.campaigns,
      tone: settings.tone,
    },
    leadName: lead.contactName,
    turns,
    measured,
    now,
  });
  const review: QualityReview = { ...buildReview(assessment, measured, turns, now), messageCount: turns.length };
  await db.update(leads).set({ qualityReview: review, updatedAt: now }).where(eq(leads.id, leadId));
  return { status: "reviewed", review };
}

/**
 * Whether a conversation needs a (new) review: never reviewed in the current
 * format, new messages since, or the follow-up window passed since the last one.
 */
export function reviewDue(stored: unknown, messageCount: number, lastLeadAt: Date | null, now: Date): boolean {
  const review = readQualityReview(stored);
  if (!review) return true;
  if (messageCount > review.messageCount) return true;
  const windowPassed = lastLeadAt !== null && now.getTime() - lastLeadAt.getTime() >= FOLLOW_UP_DUE_HOURS * HOUR_MS;
  return windowPassed && !review.followUpWindowPassed;
}

/**
 * Reviews conversations that went quiet. A few per run, to keep API use steady.
 * With transcription on, a conversation waits until its audio is transcribed.
 */
export async function reviewQuietConversations(
  db: Database,
  reviewer: QualityReviewer,
  now = new Date(),
  options: { limit?: number; waitForTranscripts?: boolean } = {},
): Promise<number> {
  const candidates = await db
    .select({
      id: leads.id,
      review: leads.qualityReview,
      count: sql<number>`count(${messages.id})::int`,
      lastLead: sql<string | null>`max(${messages.sentAt}) filter (where ${messages.sender} = 'lead')`,
      hasPerson: sql<boolean>`bool_or(${messages.sender} = 'business_app')`,
      pendingAudio: sql<boolean>`bool_or(${messages.type} in ('audio', 'voice') and ${messages.mediaId} is not null and ${messages.transcript} is null and ${messages.transcriptError} is null)`,
    })
    .from(leads)
    .innerJoin(messages, eq(messages.leadId, leads.id))
    .where(gte(leads.receivedAt, new Date(now.getTime() - REVIEW_WINDOW_MS)))
    .groupBy(leads.id)
    .having(sql`max(${messages.sentAt}) < ${new Date(now.getTime() - REVIEW_AFTER_QUIET_MS).toISOString()}::timestamptz and count(${messages.id}) >= 3`);

  const due = candidates.filter((c) => {
    if (!c.hasPerson) return false;
    if (options.waitForTranscripts && c.pendingAudio) return false;
    return reviewDue(c.review, c.count, c.lastLead ? new Date(c.lastLead) : null, now);
  });

  let done = 0;
  for (const c of due.slice(0, options.limit ?? 5)) {
    try {
      const r = await reviewLeadConversation(db, reviewer, c.id, now);
      if (r.status === "reviewed") done += 1;
    } catch (error) {
      console.error(`[quality] review failed for lead ${c.id}`, error);
    }
  }
  return done;
}

export type TranscriptionContext = {
  db: Database;
  transcriber: Transcriber;
  /** Token of the account that received the message, by phone number id. */
  tokenFor: (phoneNumberId: string) => Promise<string>;
  apiVersion: string;
  fetchImpl?: typeof fetch;
};

/** Provider-side failures (no credits, bad key, rate limit, outage): the audio stays queued. */
const RETRY_MARK = "[retry] ";

function isProviderProblem(error: unknown) {
  if (!(error instanceof TranscriptionError)) return true; // network errors
  const status = error.status ?? 0;
  return status === 0 || status === 401 || status === 402 || status === 403 || status === 429 || status >= 500;
}

export type TranscriptionRun = { transcribed: number; providerError: string | null };

/**
 * Transcribes a few audio messages that have no transcript yet. A media
 * problem (expired, missing) is recorded on the message for good; a provider
 * problem keeps the message queued and stops the run, so the caller can back off.
 */
export async function transcribePendingAudio(ctx: TranscriptionContext, now = new Date(), limit = 5): Promise<TranscriptionRun> {
  const pending = await ctx.db
    .select({ id: messages.id, mediaId: messages.mediaId, phoneNumberId: operations.phoneNumberId })
    .from(messages)
    .innerJoin(operations, eq(operations.id, messages.operationId))
    .where(
      and(
        inArray(messages.type, AUDIO_TYPES),
        isNotNull(messages.mediaId),
        isNull(messages.transcript),
        // Retryable marks, and the first no-credits failures recorded before marks existed.
        sql`(${messages.transcriptError} is null or ${messages.transcriptError} like ${RETRY_MARK + "%"} or ${messages.transcriptError} like 'You have no credits%')`,
        isNotNull(messages.leadId),
        gte(messages.sentAt, new Date(now.getTime() - MEDIA_WINDOW_MS)),
      ),
    )
    .orderBy(asc(messages.sentAt))
    .limit(limit);

  let transcribed = 0;
  for (const m of pending) {
    let media;
    try {
      if (!m.phoneNumberId) throw new Error("cliente sem número conectado");
      const token = await ctx.tokenFor(m.phoneNumberId);
      media = await downloadWhatsAppMedia({ mediaId: m.mediaId!, token, apiVersion: ctx.apiVersion, fetchImpl: ctx.fetchImpl });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await ctx.db.update(messages).set({ transcriptError: message.slice(0, 300) }).where(eq(messages.id, m.id));
      console.error(`[transcription] media of message ${m.id}: ${message}`);
      continue;
    }
    try {
      const text = await ctx.transcriber.transcribe(media);
      await ctx.db.update(messages).set(text ? { transcript: text, transcriptError: null } : { transcriptError: "áudio sem fala" }).where(eq(messages.id, m.id));
      transcribed += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (isProviderProblem(error)) {
        await ctx.db.update(messages).set({ transcriptError: `${RETRY_MARK}${message}`.slice(0, 300) }).where(eq(messages.id, m.id));
        return { transcribed, providerError: message };
      }
      await ctx.db.update(messages).set({ transcriptError: message.slice(0, 300) }).where(eq(messages.id, m.id));
      console.error(`[transcription] message ${m.id}: ${message}`);
    }
  }
  return { transcribed, providerError: null };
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
