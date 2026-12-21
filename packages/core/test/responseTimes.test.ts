import { describe, expect, it } from "vitest";
import {
  businessMinutesBetween,
  conversationWaits,
  distribution,
  distributionShares,
  timeLevel,
  weekStartOf,
  weeklyQuality,
  type BusinessHours,
  type ConversationMessage,
} from "../src";

// São Paulo is UTC-3 all year.
const sp = (local: string) => new Date(`${local}-03:00`);
const HOURS: BusinessHours = {
  timezone: "America/Sao_Paulo",
  days: { mon: ["08:00", "18:00"], tue: ["08:00", "18:00"], wed: ["08:00", "18:00"], thu: ["08:00", "18:00"], fri: ["08:00", "18:00"] },
};

describe("businessMinutesBetween", () => {
  it("counts plain minutes without a schedule", () => {
    expect(businessMinutesBetween(sp("2026-12-07T10:00"), sp("2026-12-07T10:30"), null)).toBe(30);
  });

  it("does not count the night: a lead at 23:00 answered at 08:10 waited 10 minutes", () => {
    expect(businessMinutesBetween(sp("2026-12-07T23:00"), sp("2026-12-08T08:10"), HOURS)).toBe(10);
  });

  it("skips the weekend", () => {
    // Friday 17:50 → Monday 08:05: 10 min on Friday + 5 min on Monday.
    expect(businessMinutesBetween(sp("2026-12-04T17:50"), sp("2026-12-07T08:05"), HOURS)).toBe(15);
  });

  it("counts several open days", () => {
    // Monday 17:00 → Wednesday 09:00: 60 + 600 + 60.
    expect(businessMinutesBetween(sp("2026-12-07T17:00"), sp("2026-12-09T09:00"), HOURS)).toBe(720);
  });
});

const msg = (sender: ConversationMessage["sender"], local: string): ConversationMessage => ({ sender, sentAt: sp(local) });

describe("conversationWaits", () => {
  const now = sp("2026-12-07T17:00");

  it("measures every wait, not just the first", () => {
    const waits = conversationWaits(
      [
        msg("lead", "2026-12-07T09:00"),
        msg("automation", "2026-12-07T09:00"),
        msg("business_app", "2026-12-07T09:04"),
        msg("lead", "2026-12-07T10:00"),
        msg("lead", "2026-12-07T10:02"),
        msg("business_app", "2026-12-07T11:30"),
      ],
      sp("2026-12-07T09:00"),
      HOURS,
      now,
    );
    expect(waits.map((w) => [w.minutes, w.first])).toEqual([
      [4, true],
      [90, false],
    ]);
  });

  it("starts the clock at the AI handoff", () => {
    const waits = conversationWaits(
      [msg("lead", "2026-12-07T09:00"), msg("automation", "2026-12-07T09:00"), msg("lead", "2026-12-07T09:03"), msg("business_app", "2026-12-07T09:20")],
      sp("2026-12-07T09:10"),
      HOURS,
      now,
    );
    expect(waits).toHaveLength(1);
    expect(waits[0]!.minutes).toBe(10);
  });

  it("has no wait while the AI is still talking", () => {
    expect(conversationWaits([msg("lead", "2026-12-07T09:00")], null, HOURS, now)).toEqual([]);
  });

  it("keeps an unanswered wait open until now", () => {
    const waits = conversationWaits([msg("lead", "2026-12-07T15:00")], sp("2026-12-07T15:00"), HOURS, now);
    expect(waits[0]).toMatchObject({ end: null, minutes: 120, first: true });
  });
});

describe("distribution", () => {
  it("uses Christian's bands: 30/50/75 min for the first reply, 36/60/90 for later ones", () => {
    const at = sp("2026-12-07T09:00");
    const w = (minutes: number, first: boolean, answered = true) => ({ start: at, end: answered ? at : null, minutes, first });
    const d = distribution([w(10, true), w(30, true), w(40, true), w(60, true), w(80, true), w(70, false), w(100, true, false), w(20, true, false)]);
    // 70 min on a later reply is "bad" (60–90), not "terrible".
    expect(d).toMatchObject({ answered: 6, good: 2, moderate: 1, bad: 2, terrible: 1, unanswered: 1, medianMinutes: 50 });
    expect(distributionShares(d)).toEqual({ total: 7, good: 29, moderate: 14, bad: 29, terrible: 14, unanswered: 14 });
  });

  it("puts the band edges in the better band", () => {
    expect([30, 50, 75, 76].map((m) => timeLevel(m, true))).toEqual(["good", "moderate", "bad", "terrible"]);
    expect([36, 60, 90, 91].map((m) => timeLevel(m, false))).toEqual(["good", "moderate", "bad", "terrible"]);
  });
});

describe("weeklyQuality", () => {
  it("groups leads by the week they arrived, Monday first", () => {
    expect(weekStartOf(sp("2026-12-10T15:00"), "America/Sao_Paulo").toISOString()).toBe(sp("2026-12-07T00:00").toISOString());

    const lead = (local: string, answerAfterMin: number, score: number | null) => ({
      receivedAt: sp(local),
      humanFrom: sp(local),
      qualityScore: score,
      messages: [
        { sender: "lead" as const, sentAt: sp(local) },
        { sender: "business_app" as const, sentAt: new Date(sp(local).getTime() + answerAfterMin * 60_000) },
      ],
    });
    const weeks = weeklyQuality(
      [lead("2026-12-01T10:00", 3, 8), lead("2026-12-02T10:00", 45, 6), lead("2026-12-08T10:00", 2, null)],
      HOURS,
      "America/Sao_Paulo",
      sp("2026-12-10T15:00"),
      3,
    );
    expect(weeks.map((w) => w.leads)).toEqual([0, 2, 1]);
    expect(weeks[1]).toMatchObject({ avgScore: 7, reviewed: 2 });
    expect(weeks[1]!.first).toMatchObject({ good: 1, moderate: 1 });
    expect(weeks[2]!.first.medianMinutes).toBe(2);
  });
});
