/**
 * Campaigns: creation (audience snapshot), paced sending from the worker,
 * delivery statuses, replies and opt-outs. Rules live in core/campaigns.
 */
import {
  campaignButtonPayload,
  canSendCampaignNow,
  classifySendError,
  exclusionReason,
  optOutButtonIndex,
  parseCampaignPayload,
  sendBlocker,
  shouldPauseCampaign,
  PAUSE_ERROR_LABEL,
  WhatsAppApiError,
  type CampaignAudience,
  type ExclusionReason,
  type InboundMessageEvent,
  type StatusEvent,
  type WhatsAppClient,
} from "@post-lead/core";
import {
  and,
  asc,
  campaignRecipients,
  campaigns,
  eq,
  events,
  gte,
  inArray,
  leads,
  messages,
  operations,
  sql,
  type Database,
} from "@post-lead/db";

type Lead = typeof leads.$inferSelect;
type Campaign = typeof campaigns.$inferSelect;

const DAY_MS = 24 * 60 * 60 * 1000;
/** A lead's reply counts for the campaign it got in the last 7 days. */
const REPLY_ATTRIBUTION_MS = 7 * DAY_MS;

function firstName(lead: Pick<Lead, "contactName">) {
  return lead.contactName?.trim().split(/\s+/)[0] || "tudo bem";
}

export type AudiencePreview = {
  eligible: number;
  excluded: Partial<Record<ExclusionReason, number>>;
};

/** How many leads of the client a campaign with this audience would reach now, and why the rest would not. */
export async function previewAudience(db: Database, operationId: string, audience: CampaignAudience, now = new Date()) {
  const rows = await db.select().from(leads).where(eq(leads.operationId, operationId));
  const out: AudiencePreview = { eligible: 0, excluded: {} };
  const eligible: Lead[] = [];
  for (const lead of rows) {
    const reason = exclusionReason(lead, audience, now);
    if (reason) out.excluded[reason] = (out.excluded[reason] ?? 0) + 1;
    else {
      out.eligible++;
      eligible.push(lead);
    }
  }
  return { preview: out, eligible };
}

export type NewCampaign = {
  operationId: string;
  name: string;
  template: string;
  templateBody: string;
  buttons: string[];
  languageCode?: string;
  audience: CampaignAudience;
  dailyLimit: number;
  createdBy?: string | null;
};

/** Saves the campaign with its recipients (the audience at this moment) and starts sending. */
export async function createCampaign(db: Database, input: NewCampaign, now = new Date()) {
  const { eligible } = await previewAudience(db, input.operationId, input.audience, now);
  if (eligible.length === 0) throw new Error("Nenhum lead recebe esta campanha com esses filtros.");

  return db.transaction(async (tx) => {
    const [campaign] = await tx
      .insert(campaigns)
      .values({
        operationId: input.operationId,
        name: input.name,
        template: input.template,
        templateBody: input.templateBody,
        buttons: input.buttons,
        languageCode: input.languageCode ?? "pt_BR",
        audience: input.audience,
        dailyLimit: input.dailyLimit,
        createdBy: input.createdBy ?? null,
      })
      .returning();
    for (let i = 0; i < eligible.length; i += 500) {
      await tx.insert(campaignRecipients).values(
        eligible.slice(i, i + 500).map((lead) => ({ campaignId: campaign!.id, operationId: input.operationId, leadId: lead.id })),
      );
    }
    await tx.insert(events).values({
      operationId: input.operationId,
      type: "campaign_created",
      payload: { campaignId: campaign!.id, recipients: eligible.length, template: input.template },
    });
    return campaign!;
  });
}

async function sentInLastDay(db: Database, operationId: string, now: Date) {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(campaignRecipients)
    .where(and(eq(campaignRecipients.operationId, operationId), gte(campaignRecipients.sentAt, new Date(now.getTime() - DAY_MS))));
  return row?.n ?? 0;
}

async function campaignHealth(db: Database, campaignId: string) {
  const [row] = await db
    .select({
      sent: sql<number>`count(*) filter (where ${campaignRecipients.sentAt} is not null)::int`,
      optedOut: sql<number>`count(*) filter (where ${campaignRecipients.optedOutAt} is not null)::int`,
      failed: sql<number>`count(*) filter (where ${campaignRecipients.status} = 'failed')::int`,
      pending: sql<number>`count(*) filter (where ${campaignRecipients.status} in ('pending', 'sending'))::int`,
    })
    .from(campaignRecipients)
    .where(eq(campaignRecipients.campaignId, campaignId));
  return row ?? { sent: 0, optedOut: 0, failed: 0, pending: 0 };
}

async function pause(db: Database, campaign: Campaign, reason: string) {
  await db
    .update(campaigns)
    .set({ status: "paused", pausedReason: reason, updatedAt: new Date() })
    .where(and(eq(campaigns.id, campaign.id), eq(campaigns.status, "sending")));
  await db.insert(events).values({ operationId: campaign.operationId, type: "campaign_paused", payload: { campaignId: campaign.id, reason } });
}

function errorCodeOf(error: unknown): number | null {
  if (!(error instanceof WhatsAppApiError)) return null;
  const details = error.details as { error?: { code?: number } } | null;
  return details?.error?.code ?? null;
}

export type CampaignContext = { db: Database; whatsapp: WhatsAppClient };

/**
 * Sends the next few messages of every running campaign, inside the client's
 * hours and its daily limit. Called on every worker tick, so the pace is
 * roughly perTick messages per campaign per tick.
 */
export async function runCampaigns(ctx: CampaignContext, now = new Date(), perTick = 10): Promise<number> {
  const running = await ctx.db.select().from(campaigns).where(eq(campaigns.status, "sending"));
  let sent = 0;
  for (const campaign of running) {
    sent += await runCampaign(ctx, campaign, now, perTick);
  }
  return sent;
}

async function runCampaign(ctx: CampaignContext, campaign: Campaign, now: Date, perTick: number): Promise<number> {
  const { db } = ctx;
  const [operation] = await db.select().from(operations).where(eq(operations.id, campaign.operationId));
  if (!operation?.phoneNumberId) {
    await pause(db, campaign, "O cliente não tem número de WhatsApp conectado.");
    return 0;
  }
  if (!canSendCampaignNow(now, operation.businessHours)) return 0;

  const room = Math.min(perTick, campaign.dailyLimit - (await sentInLastDay(db, operation.id, now)));
  if (room <= 0) return 0;

  // Claim before sending, so a second worker or a retry never sends twice.
  const claimed = await db.execute<{ id: string }>(sql`
    update campaign_recipients
       set status = 'sending'
     where id in (
       select id from campaign_recipients
        where campaign_id = ${campaign.id} and status = 'pending'
        order by created_at
        limit ${room}
        for update skip locked
     )
    returning id
  `);

  const exitIndex = optOutButtonIndex(campaign.buttons);
  let sent = 0;
  let stop = false;

  for (const { id } of claimed) {
    if (stop) {
      await db.update(campaignRecipients).set({ status: "pending" }).where(eq(campaignRecipients.id, id));
      continue;
    }
    const [recipient] = await db.select().from(campaignRecipients).where(eq(campaignRecipients.id, id));
    const [lead] = recipient ? await db.select().from(leads).where(eq(leads.id, recipient.leadId)) : [];
    if (!recipient || !lead) continue;

    // Things change between creation and sending: the lead may have written, opted out or got another campaign.
    const blocker = sendBlocker(lead, now);
    if (blocker) {
      await db.update(campaignRecipients).set({ status: "skipped", skipReason: blocker }).where(eq(campaignRecipients.id, id));
      continue;
    }

    try {
      const waMessageId = await ctx.whatsapp.sendTemplate({
        phoneNumberId: operation.phoneNumberId,
        to: lead.contactPhone,
        template: campaign.template,
        languageCode: campaign.languageCode,
        bodyParams: /\{\{1\}\}/.test(campaign.templateBody) ? [firstName(lead)] : [],
        quickReplyPayloads: campaign.buttons.map((_, index) => ({
          index,
          payload: campaignButtonPayload(index === exitIndex ? "out" : "btn", id),
        })),
      });
      const sentAt = new Date();
      await db.update(campaignRecipients).set({ status: "sent", waMessageId, sentAt }).where(eq(campaignRecipients.id, id));
      await db.insert(messages).values({
        operationId: operation.id,
        leadId: lead.id,
        waMessageId,
        direction: "outbound",
        sender: "automation",
        type: "template",
        body: `campanha:${campaign.name}`,
        sentAt,
      });
      await db.update(leads).set({ lastCampaignAt: sentAt, lastOutboundAt: sentAt, updatedAt: sentAt }).where(eq(leads.id, lead.id));
      sent++;
    } catch (error) {
      const code = errorCodeOf(error);
      const message = error instanceof Error ? error.message : String(error);
      const action = classifySendError(code);
      if (action === "retry_later") {
        await db.update(campaignRecipients).set({ status: "pending" }).where(eq(campaignRecipients.id, id));
        stop = true;
      } else if (action === "pause") {
        await db.update(campaignRecipients).set({ status: "pending", errorCode: code, error: message }).where(eq(campaignRecipients.id, id));
        await pause(db, campaign, (code !== null && PAUSE_ERROR_LABEL[code]) || `A Meta recusou o envio: ${message}`);
        stop = true;
      } else {
        await db
          .update(campaignRecipients)
          .set({ status: "failed", errorCode: code, error: message, ...(action === "opted_out" ? { optedOutAt: now } : {}) })
          .where(eq(campaignRecipients.id, id));
        if (action === "opted_out") await db.update(leads).set({ campaignOptOutAt: now, updatedAt: now }).where(eq(leads.id, lead.id));
      }
    }
  }

  await finishOrPause(db, campaign);
  return sent;
}

async function finishOrPause(db: Database, campaign: Campaign) {
  const health = await campaignHealth(db, campaign.id);
  const reason = shouldPauseCampaign(health);
  if (reason) return pause(db, campaign, reason);
  if (health.pending === 0) {
    const [done] = await db
      .update(campaigns)
      .set({ status: "done", finishedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(campaigns.id, campaign.id), eq(campaigns.status, "sending")))
      .returning({ id: campaigns.id });
    if (done) await db.insert(events).values({ operationId: campaign.operationId, type: "campaign_done", payload: { campaignId: campaign.id } });
  }
}

/** Delivery statuses of campaign messages. Unknown message ids are ignored. */
export async function recordCampaignStatus(db: Database, event: StatusEvent) {
  const [recipient] = await db.select().from(campaignRecipients).where(eq(campaignRecipients.waMessageId, event.waMessageId));
  if (!recipient) return;
  const at = event.timestamp;

  if (event.status === "delivered") {
    await db
      .update(campaignRecipients)
      .set({ deliveredAt: recipient.deliveredAt ?? at, ...(recipient.status === "sent" ? { status: "delivered" as const } : {}) })
      .where(eq(campaignRecipients.id, recipient.id));
  } else if (event.status === "read") {
    await db
      .update(campaignRecipients)
      .set({ readAt: recipient.readAt ?? at, deliveredAt: recipient.deliveredAt ?? at, status: "read" })
      .where(eq(campaignRecipients.id, recipient.id));
  } else if (event.status === "failed") {
    const optedOut = classifySendError(event.errorCode) === "opted_out";
    await db
      .update(campaignRecipients)
      .set({
        status: "failed",
        errorCode: event.errorCode,
        error: event.errorTitle,
        ...(optedOut ? { optedOutAt: recipient.optedOutAt ?? at } : {}),
      })
      .where(eq(campaignRecipients.id, recipient.id));
    if (optedOut) await db.update(leads).set({ campaignOptOutAt: at, updatedAt: new Date() }).where(eq(leads.id, recipient.leadId));
  }
}

/**
 * A lead message right after a campaign. Returns true when it was only the
 * "leave the list" tap: no reply to handle, nobody to notify.
 */
export async function recordCampaignReply(db: Database, lead: Pick<Lead, "id" | "operationId">, event: InboundMessageEvent, optOutText: boolean) {
  const parsed = parseCampaignPayload(event.buttonPayload);
  const [recipient] = parsed
    ? await db.select().from(campaignRecipients).where(and(eq(campaignRecipients.id, parsed.recipientId), eq(campaignRecipients.leadId, lead.id)))
    : await db
        .select()
        .from(campaignRecipients)
        .where(
          and(
            eq(campaignRecipients.leadId, lead.id),
            gte(campaignRecipients.sentAt, new Date(event.timestamp.getTime() - REPLY_ATTRIBUTION_MS)),
          ),
        )
        .orderBy(sql`${campaignRecipients.sentAt} desc`)
        .limit(1);
  if (!recipient) return false;

  if (parsed?.kind === "out" || optOutText) {
    await db
      .update(campaignRecipients)
      .set({ optedOutAt: recipient.optedOutAt ?? event.timestamp })
      .where(eq(campaignRecipients.id, recipient.id));
    await db.update(leads).set({ campaignOptOutAt: event.timestamp, lastInboundAt: event.timestamp, updatedAt: new Date() }).where(eq(leads.id, lead.id));
    await db.insert(events).values({ operationId: lead.operationId, leadId: lead.id, type: "campaign_opted_out", payload: { campaignId: recipient.campaignId } });
    return parsed?.kind === "out";
  }

  if (!recipient.repliedAt) {
    await db.update(campaignRecipients).set({ repliedAt: event.timestamp }).where(eq(campaignRecipients.id, recipient.id));
  }
  return false;
}

export async function pauseCampaign(db: Database, campaignId: string, reason = "Pausada no painel.") {
  const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, campaignId));
  if (campaign?.status === "sending") await pause(db, campaign, reason);
}

export async function resumeCampaign(db: Database, campaignId: string) {
  await db
    .update(campaigns)
    .set({ status: "sending", pausedReason: null, updatedAt: new Date() })
    .where(and(eq(campaigns.id, campaignId), eq(campaigns.status, "paused")));
}

/** Stops for good: what was not sent yet is marked skipped. */
export async function cancelCampaign(db: Database, campaignId: string) {
  await db.transaction(async (tx) => {
    const [row] = await tx
      .update(campaigns)
      .set({ status: "cancelled", finishedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(campaigns.id, campaignId), inArray(campaigns.status, ["sending", "paused"])))
      .returning({ id: campaigns.id });
    if (!row) return;
    await tx
      .update(campaignRecipients)
      .set({ status: "skipped", skipReason: "cancelled" })
      .where(and(eq(campaignRecipients.campaignId, campaignId), eq(campaignRecipients.status, "pending")));
  });
}

export type CampaignReport = {
  recipients: number;
  pending: number;
  sent: number;
  delivered: number;
  read: number;
  replied: number;
  optedOut: number;
  failed: number;
  skipped: number;
  won: number;
};

/** Funnel of one campaign; "won" counts leads marked as sale after receiving it. */
export async function campaignReports(db: Database, campaignIds: string[]): Promise<Map<string, CampaignReport>> {
  const out = new Map<string, CampaignReport>();
  if (campaignIds.length === 0) return out;
  const rows = await db.execute<{ campaign_id: string } & Record<keyof CampaignReport, number>>(sql`
    select r.campaign_id,
           count(*)::int as recipients,
           count(*) filter (where r.status in ('pending', 'sending'))::int as pending,
           count(*) filter (where r.sent_at is not null)::int as sent,
           count(*) filter (where r.delivered_at is not null)::int as delivered,
           count(*) filter (where r.read_at is not null)::int as read,
           count(*) filter (where r.replied_at is not null)::int as replied,
           count(*) filter (where r.opted_out_at is not null)::int as "optedOut",
           count(*) filter (where r.status = 'failed')::int as failed,
           count(*) filter (where r.status = 'skipped')::int as skipped,
           count(*) filter (where r.sent_at is not null and exists (
             select 1 from events e
              where e.lead_id = r.lead_id and e.type = 'outcome_recorded'
                and e.payload->>'action' = 'won' and e.created_at > r.sent_at
           ))::int as won
      from campaign_recipients r
     where r.campaign_id in (${sql.join(campaignIds.map((id) => sql`${id}::uuid`), sql`, `)})
     group by r.campaign_id
  `);
  for (const { campaign_id, ...report } of rows) out.set(campaign_id, report);
  return out;
}

/** Recipients of a campaign with their lead's name, newest activity first. */
export async function campaignRecipientList(db: Database, campaignId: string, limit = 200) {
  return db
    .select({
      id: campaignRecipients.id,
      leadId: campaignRecipients.leadId,
      name: leads.contactName,
      phone: leads.contactPhone,
      status: campaignRecipients.status,
      skipReason: campaignRecipients.skipReason,
      errorCode: campaignRecipients.errorCode,
      error: campaignRecipients.error,
      sentAt: campaignRecipients.sentAt,
      readAt: campaignRecipients.readAt,
      repliedAt: campaignRecipients.repliedAt,
      optedOutAt: campaignRecipients.optedOutAt,
    })
    .from(campaignRecipients)
    .innerJoin(leads, eq(leads.id, campaignRecipients.leadId))
    .where(eq(campaignRecipients.campaignId, campaignId))
    .orderBy(sql`${campaignRecipients.repliedAt} desc nulls last`, sql`${campaignRecipients.sentAt} desc nulls last`, asc(campaignRecipients.createdAt))
    .limit(limit);
}

