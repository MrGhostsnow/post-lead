import { agencies, createDb, eq, leads, messages, operations } from "@post-lead/db";
import { TranscriptionError, type AiAssessment, type MeasuredInput, type QualityReviewer, type ReviewTurn } from "@post-lead/core";
import { describe, expect, it } from "vitest";
import { reviewQuietConversations, transcribePendingAudio } from "../src";

const url = process.env.TEST_DATABASE_URL;
const stamp = Date.now();
const ok = { reason: "ok", quote: null, fix: null, example: null };

function assessment(): AiAssessment {
  return {
    criteria: {
      greeting: { ...ok, level: "good" },
      objections: { ...ok, level: "na" },
      negotiation: { ...ok, level: "moderate" },
      followUp: { ...ok, level: "moderate" },
      media: { ...ok, level: "poor" },
      fullPrice: { ...ok, level: "excellent" },
      city: { ...ok, level: "terrible" },
      closingAction: { ...ok, level: "moderate" },
      upsell: { ...ok, level: "na" },
    },
    probing: { generic: true, questions: 1, manyJustified: false, ...ok },
    writing: { errors: [] },
    strengths: [{ text: "Respondeu rápido", quote: null, rewrite: null }],
    improvements: [],
    tip: "Pergunte a cidade.",
  };
}

describe.skipIf(!url)("attendance reviews", () => {
  const db = createDb(url);

  it("transcribes audio, measures time, applies the rules and reviews again when due", async () => {
    const [agency] = await db.insert(agencies).values({ name: "Agência qualidade" }).returning();
    const phoneNumberId = `pn-q-${stamp}`;
    const [operation] = await db
      .insert(operations)
      .values({
        agencyId: agency!.id,
        name: "Loja Q",
        phoneNumberId,
        cadence: { firstReplyMessage: "Oi", followUps: [] },
        reviewSettings: { products: "Móveis", payment: "Pix, cartão em 10x, crediário", disabled: ["upsell"] },
      })
      .returning();
    const now = new Date();
    const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
    const [lead] = await db
      .insert(leads)
      .values({ operationId: operation!.id, contactPhone: `55779${String(stamp).slice(-8)}`, contactName: "Maria", source: "whatsapp", receivedAt: hoursAgo(10) })
      .returning();
    let n = 0;
    const add = (sender: "lead" | "automation" | "business_app", h: number, body: string | null, type = "text", mediaId: string | null = null) =>
      db.insert(messages).values({
        operationId: operation!.id,
        leadId: lead!.id,
        waMessageId: `wamid.q.${stamp}.${n++}`,
        direction: sender === "lead" ? "inbound" : "outbound",
        sender,
        type,
        body,
        mediaId,
        sentAt: hoursAgo(h),
      });
    await add("lead", 10, "Quanto tá o guarda-roupa?");
    await add("automation", 10, "Oi! Já vamos te atender.");
    await add("business_app", 9.5, null, "audio", `MEDIA-${stamp}`); // 30 min later
    await add("lead", 9.4, "Casal");
    await add("business_app", 9.3, "R$ 1.899 à vista ou 10x de R$ 199", "text");
    await add("business_app", 9.29, "Olha ele", "image", `IMG-${stamp}`);

    const seen: { turns: ReviewTurn[]; measured: MeasuredInput }[] = [];
    const reviewer: QualityReviewer = {
      async assess({ turns, measured, context, leadName }) {
        // Other tests share the database: only record this conversation.
        if (leadName === "Maria" && context.company === "Loja Q") seen.push({ turns, measured });
        return assessment();
      },
    };

    // The seller's audio is not transcribed yet: the review waits.
    expect(await reviewQuietConversations(db, reviewer, now, { limit: 100, waitForTranscripts: true })).toBeGreaterThanOrEqual(0);
    expect(seen).toHaveLength(0);

    const fake = (async (u: string) => {
      if (u.endsWith(`/MEDIA-${stamp}`)) return new Response(JSON.stringify({ url: "https://files.example/a", mime_type: "audio/ogg" }));
      if (u === "https://files.example/a") return new Response(new Uint8Array([1]));
      return new Response("{}", { status: 404 });
    }) as typeof fetch;
    // No credits at the provider: the audio stays queued and the run stops.
    const broke = await transcribePendingAudio({
      db,
      transcriber: { transcribe: async () => { throw new TranscriptionError("You have no credits remaining.", 429); } },
      tokenFor: async () => "tok",
      apiVersion: "v25.0",
      fetchImpl: fake,
    }, now, 50);
    expect(broke.providerError).toContain("no credits");
    const [queued] = await db.select().from(messages).where(eq(messages.waMessageId, `wamid.q.${stamp}.2`));
    expect(queued?.transcriptError).toMatch(/^\[retry\]/);

    let transcribed = 0;
    while (true) {
      const { transcribed: n } = await transcribePendingAudio({
        db,
        transcriber: { transcribe: async () => "Bom dia, Maria! É de casal ou solteiro?" },
        tokenFor: async (id) => (id === phoneNumberId ? "tok" : "other"),
        apiVersion: "v25.0",
        fetchImpl: fake,
      }, now, 50);
      transcribed += n;
      if (n === 0) break;
    }
    const [audio] = await db.select().from(messages).where(eq(messages.waMessageId, `wamid.q.${stamp}.2`));
    expect(audio?.transcript).toBe("Bom dia, Maria! É de casal ou solteiro?");

    await reviewQuietConversations(db, reviewer, now, { limit: 100, waitForTranscripts: true });
    expect(seen).toHaveLength(1);
    const lines = seen[0]!.turns.map((t) => `${t.from}:${t.type}:${t.text}`);
    expect(lines).toContain("person:audio:Bom dia, Maria! É de casal ou solteiro?");
    expect(lines).toContain("person:image:Olha ele");
    expect(seen[0]!.measured).toMatchObject({ firstWaitMinutes: 30, outcome: null, disabled: ["upsell"] });
    expect(seen[0]!.measured.laterWaitMinutes).toBeCloseTo(6, 0);

    const [stored] = await db.select().from(leads).where(eq(leads.id, lead!.id));
    const review = stored!.qualityReview as Record<string, any>;
    expect(review.version).toBe(2);
    expect(review.criteria.firstResponse.level).toBe("excellent"); // 30 min = still "Bom"
    expect(review.criteria.followUp.level).toBe("na"); // lead quiet for 9.4 h only
    expect(review.criteria.upsell.reason).toContain("desligado");
    expect(review.followUpWindowPassed).toBe(false);

    // Nothing new, still inside the follow-up window: not reviewed again.
    await reviewQuietConversations(db, reviewer, now, { limit: 100 });
    expect(seen).toHaveLength(1);

    // A day after the lead went quiet the follow-up counts: one last review.
    const later = new Date(now.getTime() + 15 * 3_600_000);
    await reviewQuietConversations(db, reviewer, later, { limit: 100 });
    expect(seen).toHaveLength(2);
    const [again] = await db.select().from(leads).where(eq(leads.id, lead!.id));
    expect((again!.qualityReview as Record<string, any>).criteria.followUp.level).toBe("moderate");
    await reviewQuietConversations(db, reviewer, later, { limit: 100 });
    expect(seen).toHaveLength(2);

    // A sale makes objections, negotiation and follow-up excellent.
    await db.update(leads).set({ stage: "won" }).where(eq(leads.id, lead!.id));
    await add("lead", -15.5, "Fechado!");
    await reviewQuietConversations(db, reviewer, new Date(now.getTime() + 22 * 3_600_000), { limit: 100 });
    expect(seen).toHaveLength(3);
    expect(seen[2]!.measured.outcome).toBe("won");
    const [won] = await db.select().from(leads).where(eq(leads.id, lead!.id));
    const wonReview = won!.qualityReview as Record<string, any>;
    expect([wonReview.criteria.negotiation.level, wonReview.criteria.followUp.level]).toEqual(["excellent", "excellent"]);
  }, 30_000);
});
