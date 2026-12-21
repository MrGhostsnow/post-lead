import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Every row that belongs to a client carries operation_id. An operation is one
 * client of an agency. Row-level security (see migrations/*_rls.sql) limits the
 * agency panel to its own operations; the worker and webhooks use the service
 * connection and must always filter by operation_id themselves.
 */

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

export const operationMode = pgEnum("operation_mode", ["team", "solo"]);
export const personRole = pgEnum("person_role", ["seller", "manager"]);
/**
 * "whatsapp_ad": wrote after tapping a click-to-WhatsApp ad (referral present).
 * "whatsapp": wrote without an ad, origin unknown. "form" and "meta_lead_ads"
 * are kept only because Postgres cannot drop enum values; nothing creates them.
 */
export const leadSource = pgEnum("lead_source", ["form", "meta_lead_ads", "whatsapp", "whatsapp_ad"]);
export const leadStage = pgEnum("lead_stage", ["new", "in_progress", "won", "lost", "no_reply"]);
export const messageDirection = pgEnum("message_direction", ["inbound", "outbound"]);
export const messageSender = pgEnum("message_sender", ["lead", "automation", "business_app"]);
export const actionKind = pgEnum("action_kind", [
  "first_contact",
  "follow_up",
  "notify_owner_new_lead",
  "notify_owner_reply",
  "owner_reminder",
  "manager_alert",
  "stale_check",
  "out_of_hours_reply",
  "weekly_report",
  "reengagement",
  "ask_sale_value",
  "assistant_reply",
  "assistant_deadline",
  "extract_faq",
]);
export const actionStatus = pgEnum("action_status", ["pending", "running", "done", "cancelled", "failed"]);

export const agencies = pgTable("agencies", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  ...timestamps,
});

/** Agency staff who log in to the panel (Supabase Auth users). */
export const agencyMembers = pgTable(
  "agency_members",
  {
    agencyId: uuid("agency_id").notNull().references(() => agencies.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull(),
    role: text("role").notNull().default("member"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("agency_members_pk").on(t.agencyId, t.userId)],
);

export type CadenceSettings = {
  /**
   * Free text sent in seconds when a new lead writes. The lead started the
   * conversation, so no template is needed. Keep it neutral: a number that is
   * not a lead may receive it before anyone taps "Não é lead".
   */
  firstReplyMessage: string;
  /** Follow-ups for a lead who stops answering after the first reply. Templates. */
  followUps: { afterMinutes: number; template: string }[];
  /** Template sent to resume a conversation that stalled for Y days. */
  reengagementTemplate?: string;
  /**
   * Free text sent when a lead writes outside business hours. It is always a
   * reply to the lead's own message, so no template is needed.
   */
  outOfHoursMessage?: string;
  /** Template language; defaults to "pt_BR". */
  languageCode?: string;
  /** Pass the lead's first name as {{1}}. Defaults to true. */
  firstNameParam?: boolean;
};

export type BusinessHoursSettings = {
  timezone: string;
  days: Partial<Record<"mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun", [string, string]>>;
};

export const operations = pgTable("operations", {
  id: uuid("id").primaryKey().defaultRandom(),
  agencyId: uuid("agency_id").notNull().references(() => agencies.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  mode: operationMode("mode").notNull().default("team"),
  /** Client's own number, connected through coexistence. */
  wabaId: text("waba_id"),
  phoneNumberId: text("phone_number_id").unique(),
  displayPhone: text("display_phone"),
  /**
   * The client's business token from Embedded Signup, encrypted with
   * TOKEN_ENCRYPTION_KEY (see core/secretBox). Messages from the client's
   * number are sent with it. Null: the number is on the tool's own account.
   */
  accessTokenEncrypted: text("access_token_encrypted"),
  /** Number shared with the WhatsApp Business app (coexistence). */
  coexistence: boolean("coexistence").notNull().default(false),
  /**
   * Attendance review settings: company context the AI reads (products,
   * payment, delivery, campaigns, tone) and criteria turned off for this client.
   */
  reviewSettings: jsonb("review_settings").$type<Record<string, unknown>>(),
  whatsappConnectedAt: timestamp("whatsapp_connected_at", { withTimezone: true }),
  /** History and contacts can be requested once, within 24 hours of connecting. */
  historySyncRequestedAt: timestamp("history_sync_requested_at", { withTimezone: true }),
  firstResponseMinutes: integer("first_response_minutes").notNull().default(5),
  staleDays: integer("stale_days").notNull().default(3),
  cadence: jsonb("cadence").$type<CadenceSettings>().notNull(),
  businessHours: jsonb("business_hours").$type<BusinessHoursSettings>(),
  /** Pre-attendance assistant settings (see AssistantSettings in core). Null: off. */
  assistant: jsonb("assistant").$type<Record<string, unknown>>(),
  /** Bump to revoke every client read-only link issued for this operation. */
  clientLinkVersion: integer("client_link_version").notNull().default(1),
  /** In solo mode, optionally warn the agency when the owner does not act. */
  notifyAgencyInSoloMode: boolean("notify_agency_in_solo_mode").notNull().default(false),
  ...timestamps,
});

/** Sellers and managers. They do not log in; they talk to the tool over WhatsApp. */
export const people = pgTable(
  "people",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    operationId: uuid("operation_id").notNull().references(() => operations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    whatsappNumber: text("whatsapp_number").notNull(),
    role: personRole("role").notNull(),
    active: boolean("active").notNull().default(true),
    lastAssignedAt: timestamp("last_assigned_at", { withTimezone: true }),
    /** Set after the person taps "Ganhou": their next text message is the sale value. */
    pendingSaleValueLeadId: uuid("pending_sale_value_lead_id"),
    /**
     * Last message from this person to the tool's number. Within 24 hours,
     * notifications go as free text instead of paid templates.
     */
    lastInboundAt: timestamp("last_inbound_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("people_operation_idx").on(t.operationId)],
);

export const leads = pgTable(
  "leads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    operationId: uuid("operation_id").notNull().references(() => operations.id, { onDelete: "cascade" }),
    contactName: text("contact_name"),
    contactPhone: text("contact_phone").notNull(),
    contactEmail: text("contact_email"),
    source: leadSource("source").notNull(),
    campaign: text("campaign"),
    ad: text("ad"),
    utm: jsonb("utm").$type<Record<string, string>>(),
    /** Opt-in for WhatsApp contact. Automation never messages a lead without it. */
    whatsappConsent: boolean("whatsapp_consent").notNull().default(false),
    consentAt: timestamp("consent_at", { withTimezone: true }),
    stage: leadStage("stage").notNull().default("new"),
    lostReason: text("lost_reason"),
    ownerPersonId: uuid("owner_person_id").references(() => people.id, { onDelete: "set null" }),
    /** Click id from the ad referral, for Meta's Conversions API later. */
    ctwaClid: text("ctwa_clid"),
    /** Came from an ad but was already in the client's history or address book. */
    knownContact: boolean("known_contact").notNull().default(false),
    /** Informed by the owner after "Ganhou". Optional. */
    saleValueCents: integer("sale_value_cents"),
    /** Automatic attempts to resume a stalled conversation. */
    reengagements: integer("reengagements").notNull().default(0),
    /** Pre-attendance conversation state (see AssistantState in core). Null: no assistant. */
    assistantState: jsonb("assistant_state").$type<Record<string, unknown>>(),
    /** When the assistant passed the lead to a person; the X-minute clock starts here. */
    handedOffAt: timestamp("handed_off_at", { withTimezone: true }),
    handoffSummary: text("handoff_summary"),
    /** AI review of how the business handled the conversation (QualityReview in core). */
    qualityReview: jsonb("quality_review").$type<Record<string, unknown>>(),
    /** Tapped "leave the list" on a campaign, or Meta reported marketing stopped (131050). */
    campaignOptOutAt: timestamp("campaign_opt_out_at", { withTimezone: true }),
    /** Last campaign message sent; limits how often a lead gets one. */
    lastCampaignAt: timestamp("last_campaign_at", { withTimezone: true }),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    firstContactAt: timestamp("first_contact_at", { withTimezone: true }),
    firstLeadReplyAt: timestamp("first_lead_reply_at", { withTimezone: true }),
    firstBusinessReplyAt: timestamp("first_business_reply_at", { withTimezone: true }),
    /** Last message a person sent from the WhatsApp Business app (not automation). */
    lastBusinessReplyAt: timestamp("last_business_reply_at", { withTimezone: true }),
    lastInboundAt: timestamp("last_inbound_at", { withTimezone: true }),
    lastOutOfHoursReplyAt: timestamp("last_out_of_hours_reply_at", { withTimezone: true }),
    lastOutboundAt: timestamp("last_outbound_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("leads_operation_phone_idx").on(t.operationId, t.contactPhone),
    index("leads_operation_stage_idx").on(t.operationId, t.stage),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    operationId: uuid("operation_id").notNull().references(() => operations.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "cascade" }),
    waMessageId: text("wa_message_id").notNull().unique(),
    direction: messageDirection("direction").notNull(),
    sender: messageSender("sender").notNull(),
    type: text("type").notNull(),
    body: text("body"),
    /** WhatsApp media id (image, video, audio, document); downloadable for about 30 days. */
    mediaId: text("media_id"),
    /** Audio transcript, filled by the worker. */
    transcript: text("transcript"),
    /** Why the audio could not be transcribed (no key, download failed…). */
    transcriptError: text("transcript_error"),
    status: text("status"),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("messages_lead_idx").on(t.leadId, t.sentAt)],
);

/** Work the worker must do at a given time. Cancelling is a status change. */
export const scheduledActions = pgTable(
  "scheduled_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    operationId: uuid("operation_id").notNull().references(() => operations.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "cascade" }),
    kind: actionKind("kind").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    runAt: timestamp("run_at", { withTimezone: true }).notNull(),
    status: actionStatus("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    ...timestamps,
  },
  (t) => [
    index("scheduled_actions_due_idx").on(t.status, t.runAt),
    index("scheduled_actions_lead_idx").on(t.leadId, t.status),
  ],
);

/**
 * Numbers the client already talks to, from the 180-day history, the app's
 * address book, or a conversation the client started. None of them becomes a
 * new lead unless they come from an ad. "Não é lead" sets ignoredAt for good.
 */
export const contacts = pgTable(
  "contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    operationId: uuid("operation_id").notNull().references(() => operations.id, { onDelete: "cascade" }),
    phone: text("phone").notNull(),
    name: text("name"),
    inAddressBook: boolean("in_address_book").notNull().default(false),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
    ignoredAt: timestamp("ignored_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [uniqueIndex("contacts_operation_phone_idx").on(t.operationId, t.phone)],
);

/**
 * The 180 days of chat history Meta shares once, at activation. Only time and
 * direction are kept, never the text: enough to know who was already a contact
 * and to measure the client's "before".
 */
export const historyMessages = pgTable(
  "history_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    operationId: uuid("operation_id").notNull().references(() => operations.id, { onDelete: "cascade" }),
    contactPhone: text("contact_phone").notNull(),
    waMessageId: text("wa_message_id").notNull().unique(),
    direction: messageDirection("direction").notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("history_messages_operation_idx").on(t.operationId, t.sentAt)],
);

/** Every saved version of a client's assistant settings, newest first in the panel. */
export const assistantVersions = pgTable(
  "assistant_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    operationId: uuid("operation_id").notNull().references(() => operations.id, { onDelete: "cascade" }),
    settings: jsonb("settings").$type<Record<string, unknown>>().notNull(),
    /** Supabase user who saved it. */
    savedBy: uuid("saved_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("assistant_versions_operation_idx").on(t.operationId, t.createdAt)],
);

/** Append-only history. The weekly report is computed from here. */
export const events = pgTable(
  "events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    operationId: uuid("operation_id").notNull().references(() => operations.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("events_operation_created_idx").on(t.operationId, t.createdAt)],
);

/** Raw webhooks, stored before processing so nothing is lost or handled twice. */
export const webhookEvents = pgTable(
  "webhook_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provider: text("provider").notNull(),
    dedupeKey: text("dedupe_key").notNull().unique(),
    payload: jsonb("payload").notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
  },
  (t) => [index("webhook_events_pending_idx").on(t.processedAt, t.receivedAt)],
);

/**
 * Sandbox mode (WHATSAPP_SANDBOX=true on the worker): every message the tool
 * would send to Meta is stored here instead, and the panel shows it. Used to
 * test end to end while Meta's test number cannot deliver to Brazilian phones.
 */
export const sandboxMessages = pgTable(
  "sandbox_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The sender: the client's number or the tool's number. */
    phoneNumberId: text("phone_number_id").notNull(),
    to: text("to").notNull(),
    kind: text("kind").$type<"text" | "buttons" | "template">().notNull(),
    body: text("body").notNull(),
    template: text("template"),
    /** Reply buttons; tapping one in the panel simulates the person's answer. */
    buttons: jsonb("buttons").$type<{ id: string; title: string }[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sandbox_messages_created_idx").on(t.createdAt)],
);

/**
 * Message templates the agency writes in the panel for its clients' leads.
 * Each one is submitted to every connected client's WhatsApp account (and to
 * new ones when they connect); the client's settings pick which to send.
 */
export const templateLibrary = pgTable(
  "template_library",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    agencyId: uuid("agency_id").notNull().references(() => agencies.id, { onDelete: "cascade" }),
    /** Meta template name: lowercase letters, digits and underscores. */
    name: text("name").notNull(),
    category: text("category").$type<"MARKETING" | "UTILITY">().notNull(),
    /** Body with at most {{1}}, which is always the lead's first name. */
    body: text("body").notNull(),
    example: text("example"),
    buttons: jsonb("buttons").$type<string[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("template_library_agency_name_idx").on(t.agencyId, t.name)],
);

export const campaignStatus = pgEnum("campaign_status", ["sending", "paused", "done", "cancelled"]);
export const campaignRecipientStatus = pgEnum("campaign_recipient_status", [
  "pending",
  "sending",
  "sent",
  "delivered",
  "read",
  "failed",
  "skipped",
]);

/** One approved marketing template sent to many leads of a client, paced by the worker. */
export const campaigns = pgTable(
  "campaigns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    operationId: uuid("operation_id").notNull().references(() => operations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Meta template name, its text and quick-reply titles at creation (for the report). */
    template: text("template").notNull(),
    templateBody: text("template_body").notNull(),
    buttons: jsonb("buttons").$type<string[]>().notNull().default([]),
    languageCode: text("language_code").notNull().default("pt_BR"),
    /** CampaignAudience in core. */
    audience: jsonb("audience").$type<Record<string, unknown>>().notNull(),
    /** Most campaign messages this client sends per 24 hours, across campaigns. */
    dailyLimit: integer("daily_limit").notNull().default(250),
    status: campaignStatus("status").notNull().default("sending"),
    pausedReason: text("paused_reason"),
    createdBy: text("created_by"),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("campaigns_operation_idx").on(t.operationId, t.createdAt), index("campaigns_status_idx").on(t.status)],
);

export const campaignRecipients = pgTable(
  "campaign_recipients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
    operationId: uuid("operation_id").notNull().references(() => operations.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
    status: campaignRecipientStatus("status").notNull().default("pending"),
    /** ExclusionReason in core, or "cancelled". */
    skipReason: text("skip_reason"),
    waMessageId: text("wa_message_id").unique(),
    errorCode: integer("error_code"),
    error: text("error"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    readAt: timestamp("read_at", { withTimezone: true }),
    repliedAt: timestamp("replied_at", { withTimezone: true }),
    optedOutAt: timestamp("opted_out_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("campaign_recipients_campaign_lead_idx").on(t.campaignId, t.leadId),
    index("campaign_recipients_status_idx").on(t.campaignId, t.status),
    index("campaign_recipients_lead_idx").on(t.leadId, t.sentAt),
    index("campaign_recipients_operation_sent_idx").on(t.operationId, t.sentAt),
  ],
);
