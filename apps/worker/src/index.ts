/**
 * Long-running process: applies stored webhooks and runs scheduled actions
 * (first reply, follow-ups, reminders, alerts, resumptions, weekly reports). Run exactly
 * one instance in the MVP; claiming uses SKIP LOCKED, but there is no lease
 * for crashed jobs other than recoverStuckActions at startup.
 */
import {
  createClaudeAssistant,
  createClaudeFaqExtractor,
  createClaudeQualityReviewer,
  createOpenAiTranscriber,
  createTemplateManager,
  createWhatsAppClient,
  decryptSecret,
  syncTemplates,
} from "@post-lead/core";
import { createDb, eq, operations } from "@post-lead/db";
import {
  ensureWeeklyReportsScheduled,
  createSandboxWhatsApp,
  createTokenResolver,
  processPendingWebhooks,
  recoverStuckActions,
  reviewQuietConversations,
  runCampaigns,
  runDueActions,
  transcribePendingAudio,
} from "@post-lead/services";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

const apiVersion = required("GRAPH_API_VERSION");
const db = createDb();
// Sandbox: nothing goes to Meta; the panel shows what would have been sent.
const sandbox = process.env.WHATSAPP_SANDBOX === "true";
// Clients connected through Embedded Signup send with their own token (encrypted
// in the database); the tool's number and older clients use META_ACCESS_TOKEN.
const tokenFor = createTokenResolver(db, {
  fallbackToken: required("META_ACCESS_TOKEN"),
  encryptionKey: process.env.TOKEN_ENCRYPTION_KEY,
});
const whatsapp = sandbox ? createSandboxWhatsApp(db) : createWhatsAppClient({ accessToken: tokenFor, apiVersion });
const toolPhoneNumberId = required("TOOL_PHONE_NUMBER_ID");
const pollIntervalMs = Number(process.env.WORKER_POLL_INTERVAL_MS ?? 2000);

// Optional: without a key, clients with the assistant on get the fixed reply and go straight to a person.
const anthropicKey = process.env.ANTHROPIC_API_KEY;
const anthropicModel = process.env.ANTHROPIC_MODEL ?? "claude-haiku-5-5";
const assistant = anthropicKey ? createClaudeAssistant({ apiKey: anthropicKey, model: anthropicModel }) : undefined;
const faqExtractor = anthropicKey ? createClaudeFaqExtractor({ apiKey: anthropicKey, model: anthropicModel }) : undefined;
// The attendance review reads long conversations against 12 criteria: a stronger model than the assistant's.
const reviewModel = process.env.ANTHROPIC_REVIEW_MODEL ?? "claude-sonnet-5-5";
const qualityReviewer = anthropicKey ? createClaudeQualityReviewer({ apiKey: anthropicKey, model: reviewModel }) : undefined;
// Optional: without a key, audio shows as "not transcribed" in reviews.
const transcriptionKey = process.env.TRANSCRIPTION_API_KEY;
const transcriber = transcriptionKey
  ? createOpenAiTranscriber({
      apiKey: transcriptionKey,
      baseUrl: process.env.TRANSCRIPTION_BASE_URL,
      model: process.env.TRANSCRIPTION_MODEL,
    })
  : undefined;

const HOUR_MS = 60 * 60 * 1000;
let lastReportCheck = 0;
let lastQualityReview = 0;
let lastTranscription = 0;
const TRANSCRIPTION_EVERY_MS = 60 * 1000;
const TRANSCRIPTION_BACKOFF_MS = 15 * 60 * 1000;
let transcriptionPausedUntil = 0;
const QUALITY_EVERY_MS = 30 * 60 * 1000;

let running = true;
const stop = () => {
  running = false;
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

async function tick() {
  if (Date.now() - lastReportCheck > HOUR_MS) {
    await ensureWeeklyReportsScheduled(db);
    lastReportCheck = Date.now();
  }
  if (qualityReviewer && Date.now() - lastQualityReview > QUALITY_EVERY_MS) {
    lastQualityReview = Date.now();
    const reviewed = await reviewQuietConversations(db, qualityReviewer, new Date(), { waitForTranscripts: Boolean(transcriber) });
    if (reviewed) console.log(`[quality] reviewed ${reviewed} conversation(s)`);
  }

  if (transcriber && !sandbox && Date.now() > transcriptionPausedUntil && Date.now() - lastTranscription > TRANSCRIPTION_EVERY_MS) {
    lastTranscription = Date.now();
    const run = await transcribePendingAudio({ db, transcriber, tokenFor, apiVersion });
    if (run.transcribed) console.log(`[transcription] transcribed ${run.transcribed} audio(s)`);
    if (run.providerError) {
      // No credits, bad key or outage: keep the audio queued and try again later.
      transcriptionPausedUntil = Date.now() + TRANSCRIPTION_BACKOFF_MS;
      console.error(`[transcription] provider error, retrying in 15 min: ${run.providerError}`);
    }
  }

  const webhooks = await processPendingWebhooks(db, { toolPhoneNumberId });
  const actions = await runDueActions({ db, whatsapp, toolPhoneNumberId, assistant, faqExtractor });
  const campaignMessages = await runCampaigns({ db, whatsapp });
  if (webhooks || actions || campaignMessages) {
    console.log(`[worker] webhooks=${webhooks} actions=${actions} campaign=${campaignMessages}`);
  }
}

/**
 * Creates the templates the tool's account is missing (team notices, plus the
 * lead messages for single-number testing). Safe to run on every start.
 * When the tool's number was connected as a client (Embedded Signup), its own
 * account and token are used; otherwise TOOL_WABA_ID with META_ACCESS_TOKEN.
 */
async function syncToolTemplates() {
  let wabaId = process.env.TOOL_WABA_ID;
  let accessToken = process.env.META_ACCESS_TOKEN;
  const [connected] = await db
    .select({ wabaId: operations.wabaId, sealed: operations.accessTokenEncrypted })
    .from(operations)
    .where(eq(operations.phoneNumberId, toolPhoneNumberId));
  if (connected?.wabaId && connected.sealed && process.env.TOKEN_ENCRYPTION_KEY) {
    wabaId = connected.wabaId;
    accessToken = decryptSecret(connected.sealed, process.env.TOKEN_ENCRYPTION_KEY);
  }
  if (!wabaId || !accessToken) return;
  try {
    const results = await syncTemplates(createTemplateManager({ accessToken, apiVersion }), wabaId, ["team", "lead"]);
    for (const r of results) {
      console.log(`[templates] ${r.name}: ${r.result}${r.status ? ` (${r.status})` : ""}${r.error ? ` — ${r.error}` : ""}`);
    }
  } catch (error) {
    console.error("[templates] sync failed", error);
  }
}

async function main() {
  await recoverStuckActions(db);
  await syncToolTemplates();
  console.log(
    `[worker] started${sandbox ? " in SANDBOX mode (nothing is sent to Meta)" : ""}${assistant ? "" : " (assistant off: ANTHROPIC_API_KEY not set)"}`,
  );

  while (running) {
    try {
      await tick();
    } catch (error) {
      console.error("[worker] tick failed", error);
    }
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }

  console.log("[worker] stopped");
  process.exit(0);
}

void main();
