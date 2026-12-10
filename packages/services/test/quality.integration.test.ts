import { agencies, createDb, eq, leads, messages, operations } from "@post-lead/db";
import type { QualityReviewer } from "@post-lead/core";
import { describe, expect, it } from "vitest";
import { reviewQuietConversations } from "../src";

const url = process.env.TEST_DATABASE_URL;
const stamp = Date.now();

describe.skipIf(!url)("quality reviews", () => {
  const db = createDb(url);

  it("reviews quiet conversations once, and again only when they grow", async () => {
    const [agency] = await db.insert(agencies).values({ name: "Agência qualidade" }).returning();
    const [operation] = await db
      .insert(operations)
      .values({ agencyId: agency!.id, name: "Loja Q", phoneNumberId: `pn-q-${stamp}`, cadence: { firstReplyMessage: "Oi", followUps: [] } })
      .returning();
    const now = new Date();
    const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
    const [lead] = await db
      .insert(leads)
      .values({ operationId: operation!.id, contactPhone: `55779${String(stamp).slice(-8)}`, source: "whatsapp", receivedAt: hoursAgo(10) })
      .returning();
    let n = 0;
    const add = (sender: "lead" | "automation" | "business_app", h: number, body: string) =>
      db.insert(messages).values({
        operationId: operation!.id,
        leadId: lead!.id,
        waMessageId: `wamid.q.${stamp}.${n++}`,
        direction: sender === "lead" ? "inbound" : "outbound",
        sender,
        type: "text",
        body,
        sentAt: hoursAgo(h),
      });
    await add("lead", 10, "Oi, quanto custa?");
    await add("business_app", 9.9, "Oi! Custa R$ 120.");
    await add("lead", 9.8, "Tem para amanhã?");

    const seen: string[][] = [];
    const reviewer: QualityReviewer = {
      async review({ turns }) {
        // Other tests share the database: only record this conversation.
        if (turns[0]?.text === "Oi, quanto custa?") seen.push(turns.map((t) => `${t.from}:${t.text}`));
        return { score: 7, criteria: { cordiality: 8, answeredQuestions: 7, movedToSale: 5 }, summary: "ok", strengths: [], improvements: ["Ofereça um horário."] };
      },
    };

    await reviewQuietConversations(db, reviewer, now, 100);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toEqual(["lead:Oi, quanto custa?", "person:Oi! Custa R$ 120.", "lead:Tem para amanhã?"]);
    const [stored] = await db.select().from(leads).where(eq(leads.id, lead!.id));
    expect(stored?.qualityReview).toMatchObject({ score: 7, messageCount: 3, improvements: ["Ofereça um horário."] });

    // Nothing new: not reviewed again.
    await reviewQuietConversations(db, reviewer, now, 100);
    expect(seen).toHaveLength(1);

    // The conversation grows but is not quiet yet: wait.
    await add("business_app", 1, "Tem sim, às 10h?");
    await reviewQuietConversations(db, reviewer, now, 100);
    expect(seen).toHaveLength(1);

    // Quiet again: reviewed with the new message.
    await reviewQuietConversations(db, reviewer, new Date(now.getTime() + 6 * 3_600_000), 100);
    expect(seen).toHaveLength(2);
    expect(seen[1]).toHaveLength(4);
  }, 30_000);
});
