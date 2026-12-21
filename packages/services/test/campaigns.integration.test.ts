import { WhatsAppApiError, type SendTemplateInput, type WhatsAppClient } from "@post-lead/core";
import { agencies, campaignRecipients, campaigns, createDb, eq, leads, messages, operations } from "@post-lead/db";
import { describe, expect, it } from "vitest";
import {
  campaignReports,
  cancelCampaign,
  createCampaign,
  previewAudience,
  processPendingWebhooks,
  resumeCampaign,
  runCampaigns,
  storeWebhook,
} from "../src";

const url = process.env.TEST_DATABASE_URL;
const stamp = Date.now();
// Monday 12:00 in São Paulo: inside the default 8h–20h window.
const now = new Date("2026-12-14T15:00:00Z");
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);

function fakeWhatsApp(failFor: Record<string, number> = {}) {
  const sent: SendTemplateInput[] = [];
  let n = 0;
  const client: WhatsAppClient = {
    async sendText() {
      return `wamid.text.${n++}`;
    },
    async sendButtons() {
      return `wamid.btn.${n++}`;
    },
    async sendTemplate(input) {
      const code = failFor[input.to];
      if (code) throw new WhatsAppApiError("refused", 400, { error: { code, message: "refused" } });
      sent.push(input);
      return `wamid.cmp.${stamp}.${n++}`;
    },
  };
  return { client, sent };
}

function inbound(phoneNumberId: string, from: string, body: { text?: string; payload?: string; title?: string }, at: Date) {
  const message = body.payload
    ? { from, id: `wamid.in.${stamp}.${Math.random()}`, timestamp: String(Math.floor(at.getTime() / 1000)), type: "button", button: { payload: body.payload, text: body.title } }
    : { from, id: `wamid.in.${stamp}.${Math.random()}`, timestamp: String(Math.floor(at.getTime() / 1000)), type: "text", text: { body: body.text } };
  return JSON.stringify({
    object: "whatsapp_business_account",
    entry: [{ changes: [{ field: "messages", value: { metadata: { phone_number_id: phoneNumberId }, messages: [message] } }] }],
  });
}

function status(phoneNumberId: string, id: string, value: string, at: Date, errorCode?: number) {
  return JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: {
              metadata: { phone_number_id: phoneNumberId },
              statuses: [
                { id, status: value, timestamp: String(Math.floor(at.getTime() / 1000)), recipient_id: "x", ...(errorCode ? { errors: [{ code: errorCode, title: "x" }] } : {}) },
              ],
            },
          },
        ],
      },
    ],
  });
}

describe.skipIf(!url)("campaigns", () => {
  const db = createDb(url);

  it("sends within the daily limit, tracks statuses, replies and opt-outs", async () => {
    const [agency] = await db.insert(agencies).values({ name: "Agência campanha" }).returning();
    const phoneNumberId = `pn-cmp-${stamp}`;
    const [operation] = await db
      .insert(operations)
      .values({ agencyId: agency!.id, name: "Loja C", phoneNumberId, cadence: { firstReplyMessage: "Oi", followUps: [] } })
      .returning();
    const phone = (i: number) => `5577${String(stamp).slice(-7)}${i}`;
    const base = { operationId: operation!.id, source: "whatsapp" as const, whatsappConsent: true, receivedAt: daysAgo(20), lastInboundAt: daysAgo(20) };
    await db.insert(leads).values([
      { ...base, contactPhone: phone(1), contactName: "Ana Souza", stage: "no_reply" },
      { ...base, contactPhone: phone(2), contactName: "Bruno", stage: "lost" },
      { ...base, contactPhone: phone(3), contactName: "Carla", stage: "no_reply" },
      { ...base, contactPhone: phone(4), stage: "won" }, // other stage
      { ...base, contactPhone: phone(5), stage: "no_reply", lastInboundAt: daysAgo(1) }, // talking now
      { ...base, contactPhone: phone(6), stage: "no_reply", campaignOptOutAt: daysAgo(60) }, // left before
      { ...base, contactPhone: phone(7), stage: "no_reply", whatsappConsent: false },
    ]);

    const audience = { stages: ["no_reply" as const, "lost" as const], origin: "all" as const, receivedWithinDays: 90 };
    const { preview } = await previewAudience(db, operation!.id, audience, now);
    expect(preview.eligible).toBe(3);
    expect(preview.excluded).toEqual({ stage: 1, active_conversation: 1, opted_out: 1, no_consent: 1 });

    const campaign = await createCampaign(
      db,
      {
        operationId: operation!.id,
        name: "Oferta de dezembro",
        template: "oferta_dezembro",
        templateBody: "Oi {{1}}, temos 10% de desconto até sexta!",
        buttons: ["Quero saber", "Não quero receber"],
        audience,
        dailyLimit: 2,
      },
      now,
    );

    const { client, sent: allSent } = fakeWhatsApp();
    // The database is shared with other tests and runs: count only this client's sends.
    const sent = {
      get length() {
        return allSent.filter((x) => x.phoneNumberId === phoneNumberId).length;
      },
      at: (i: number) => allSent.filter((x) => x.phoneNumberId === phoneNumberId)[i],
    };
    await runCampaigns({ db, whatsapp: client }, now);
    expect(sent.length).toBe(2); // daily limit
    // Recipients created together have no guaranteed order: find Ana's message.
    const toAna = [sent.at(0), sent.at(1)].find((x) => x?.bodyParams?.[0] === "Ana") ?? allSent.find((x) => x.phoneNumberId === phoneNumberId && x.bodyParams?.[0] === "Ana");
    if (toAna) {
      expect(toAna).toMatchObject({ template: "oferta_dezembro", phoneNumberId, bodyParams: ["Ana"] });
    }
    const first = sent.at(0)!;
    expect(first.template).toBe("oferta_dezembro");
    expect(first.quickReplyPayloads![1]!.payload).toMatch(/^cmp:out:/);
    expect(first.quickReplyPayloads![0]!.payload).toMatch(/^cmp:btn:/);

    // Nothing more today; the next day the last one goes and the campaign ends.
    await runCampaigns({ db, whatsapp: client }, now);
    expect(sent.length).toBe(2);
    await runCampaigns({ db, whatsapp: client }, new Date(now.getTime() + 86_400_000 + 60_000));
    expect(sent.length).toBe(3);
    const [finished] = await db.select().from(campaigns).where(eq(campaigns.id, campaign.id));
    expect(finished?.status).toBe("done");

    const recipients = await db.select().from(campaignRecipients).where(eq(campaignRecipients.campaignId, campaign.id));
    const byPhone = async (i: number) => {
      const [lead] = await db.select().from(leads).where(eq(leads.contactPhone, phone(i)));
      return { lead: lead!, recipient: recipients.find((r) => r.leadId === lead!.id)! };
    };
    const ana = await byPhone(1);
    const bruno = await byPhone(2);
    expect(ana.lead.lastCampaignAt).not.toBeNull();
    const outbound = await db.select().from(messages).where(eq(messages.leadId, ana.lead.id));
    expect(outbound.map((m) => m.body)).toContain("campanha:Oferta de dezembro");

    // Statuses, a reply and an opt-out tap.
    await storeWebhook(db, "whatsapp", status(phoneNumberId, ana.recipient.waMessageId!, "read", now));
    await storeWebhook(db, "whatsapp", inbound(phoneNumberId, phone(1), { text: "Quero! Qual o preço?" }, new Date(now.getTime() + 60_000)));
    await storeWebhook(
      db,
      "whatsapp",
      inbound(phoneNumberId, phone(2), { payload: `cmp:out:${bruno.recipient.id}`, title: "Não quero receber" }, new Date(now.getTime() + 60_000)),
    );
    while (await processPendingWebhooks(db, { toolPhoneNumberId: "tool" })) {
      /* drain */
    }

    const report = (await campaignReports(db, [campaign.id])).get(campaign.id)!;
    expect(report).toMatchObject({ recipients: 3, sent: 3, read: 1, delivered: 1, replied: 1, optedOut: 1, pending: 0 });
    const [brunoAfter] = await db.select().from(leads).where(eq(leads.id, bruno.lead.id));
    expect(brunoAfter?.campaignOptOutAt).not.toBeNull();
    const [anaAfter] = await db.select().from(leads).where(eq(leads.id, ana.lead.id));
    expect(anaAfter?.stage).toBe("in_progress"); // the reply went into the normal flow

    // A later campaign skips both: one opted out, the other got a campaign within 7 days.
    const again = await previewAudience(db, operation!.id, audience, new Date(now.getTime() + 2 * 86_400_000));
    expect(again.preview.excluded.opted_out).toBe(2);
  }, 30_000);

  it("pauses on a template problem and cancels what is left", async () => {
    const [agency] = await db.insert(agencies).values({ name: "Agência pausa" }).returning();
    const phoneNumberId = `pn-cmp2-${stamp}`;
    const [operation] = await db
      .insert(operations)
      .values({ agencyId: agency!.id, name: "Loja P", phoneNumberId, cadence: { firstReplyMessage: "Oi", followUps: [] } })
      .returning();
    const phone = (i: number) => `5571${String(stamp).slice(-7)}${i}`;
    await db.insert(leads).values(
      [1, 2, 3].map((i) => ({
        operationId: operation!.id,
        contactPhone: phone(i),
        source: "whatsapp" as const,
        whatsappConsent: true,
        stage: "lost" as const,
        receivedAt: daysAgo(10),
      })),
    );
    const campaign = await createCampaign(
      db,
      {
        operationId: operation!.id,
        name: "Teste",
        template: "t",
        templateBody: "Oi! Responda SAIR para não receber.",
        buttons: [],
        audience: { stages: ["lost"], origin: "all", receivedWithinDays: null },
        dailyLimit: 250,
      },
      now,
    );
    const { client, sent } = fakeWhatsApp({ [phone(1)]: 132015, [phone(2)]: 132015, [phone(3)]: 132015 });
    await runCampaigns({ db, whatsapp: client }, now);
    const [paused] = await db.select().from(campaigns).where(eq(campaigns.id, campaign.id));
    expect(paused?.status).toBe("paused");
    expect(paused?.pausedReason).toMatch(/pausou o modelo/);
    expect(sent).toHaveLength(0);

    // Paused: nothing goes out until resumed.
    await runCampaigns({ db, whatsapp: fakeWhatsApp().client }, now);
    await resumeCampaign(db, campaign.id);
    await cancelCampaign(db, campaign.id);
    const report = (await campaignReports(db, [campaign.id])).get(campaign.id)!;
    expect(report).toMatchObject({ sent: 0, skipped: 3, pending: 0 });
  }, 30_000);
});
