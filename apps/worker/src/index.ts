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
  createTemplateManager,
  createWhatsAppClient,
  syncTemplates,
} from "@post-lead/core";
import { createDb } from "@post-lead/db";
import {
  ensureWeeklyReportsScheduled,
  createSandboxWhatsApp,
  createTokenResolver,
  processPendingWebhooks,
  recoverStuckActions,
  reviewQuietConversations,
  runCampaigns,
  runDueActions,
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
const whatsapp = sandbox
  ? createSandboxWhatsApp(db)
  : createWhatsAppClient({
      accessToken: createTokenResolver(db, {
        fallbackToken: required("META_ACCESS_TOKEN"),
        encryptionKey: process.env.TOKEN_ENCRYPTION_KEY,
      }),
      apiVersion,
    });
const toolPhoneNumberId = required("TOOL_PHONE_NUMBER_ID");
const pollIntervalMs = Number(process.env.WORKER_POLL_INTERVAL_MS ?? 2000);

// Optional: without a key, clients with the assistant on get the fixed reply and go straight to a person.
const anthropicKey = process.env.ANTHROPIC_API_KEY;
const anthropicModel = process.env.ANTHROPIC_MODEL ?? "claude-haiku-5-5";
const assistant = anthropicKey ? createClaudeAssistant({ apiKey: anthropicKey, model: anthropicModel }) : undefined;
const faqExtractor = anthropicKey ? createClaudeFaqExtractor({ apiKey: anthropicKey, model: anthropicModel }) : undefined;
const qualityReviewer = anthropicKey ? createClaudeQualityReviewer({ apiKey: anthropicKey, model: anthropicModel }) : undefined;

const HOUR_MS = 60 * 60 * 1000;
let lastReportCheck = 0;
let lastQualityReview = 0;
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
    const reviewed = await reviewQuietConversations(db, qualityReviewer);
    if (reviewed) console.log(`[quality] reviewed ${reviewed} conversation(s)`);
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
 */
async function syncToolTemplates() {
  const wabaId = process.env.TOOL_WABA_ID;
  const accessToken = process.env.META_ACCESS_TOKEN;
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
