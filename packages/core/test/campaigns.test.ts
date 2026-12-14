import { describe, expect, it } from "vitest";
import {
  campaignButtonPayload,
  canSendCampaignNow,
  classifySendError,
  estimatedCostBRL,
  exclusionReason,
  isOptOutText,
  optOutButtonIndex,
  parseCampaignPayload,
  readAudience,
  shouldPauseCampaign,
  templateOffersOptOut,
  type CampaignLead,
} from "../src/campaigns";

const now = new Date("2026-12-14T15:00:00Z"); // Monday 12:00 in São Paulo
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);
const lead = (over: Partial<CampaignLead> = {}): CampaignLead => ({
  stage: "no_reply",
  source: "whatsapp",
  whatsappConsent: true,
  campaignOptOutAt: null,
  lastCampaignAt: null,
  lastInboundAt: daysAgo(10),
  lastBusinessReplyAt: null,
  receivedAt: daysAgo(10),
  ...over,
});
const audience = { stages: ["no_reply", "lost"] as const, origin: "all" as const, receivedWithinDays: 90 };

describe("campaign audience", () => {
  it("accepts a quiet lead in a chosen stage", () => {
    expect(exclusionReason(lead(), { ...audience, stages: [...audience.stages] }, now)).toBeNull();
  });

  it("applies the filters first, then the protections", () => {
    const a = { ...audience, stages: [...audience.stages] };
    expect(exclusionReason(lead({ stage: "won" }), a, now)).toBe("stage");
    expect(exclusionReason(lead(), { ...a, origin: "ad" }, now)).toBe("origin");
    expect(exclusionReason(lead({ source: "whatsapp_ad" }), { ...a, origin: "direct" }, now)).toBe("origin");
    expect(exclusionReason(lead({ receivedAt: daysAgo(120) }), a, now)).toBe("period");
    expect(exclusionReason(lead({ receivedAt: daysAgo(120) }), { ...a, receivedWithinDays: null }, now)).toBeNull();
    expect(exclusionReason(lead({ whatsappConsent: false }), a, now)).toBe("no_consent");
    expect(exclusionReason(lead({ campaignOptOutAt: daysAgo(30) }), a, now)).toBe("opted_out");
    expect(exclusionReason(lead({ lastInboundAt: daysAgo(1) }), a, now)).toBe("active_conversation");
    expect(exclusionReason(lead({ lastBusinessReplyAt: daysAgo(1) }), a, now)).toBe("active_conversation");
    expect(exclusionReason(lead({ lastCampaignAt: daysAgo(3) }), a, now)).toBe("recent_campaign");
    expect(exclusionReason(lead({ lastCampaignAt: daysAgo(8) }), a, now)).toBeNull();
  });

  it("reads stored audiences defensively", () => {
    expect(readAudience({ stages: ["lost", "bogus"], origin: "x", receivedWithinDays: -1 })).toEqual({
      stages: ["lost"],
      origin: "all",
      receivedWithinDays: null,
    });
  });
});

describe("opting out", () => {
  it("finds the exit button and requires a way out", () => {
    expect(optOutButtonIndex(["Quero saber mais", "Não quero receber"])).toBe(1);
    expect(optOutButtonIndex(["Parar ofertas"])).toBe(0);
    expect(optOutButtonIndex(["Quero"])).toBe(-1);
    expect(templateOffersOptOut("Oi {{1}}, temos novidade!", ["Quero"])).toBe(false);
    expect(templateOffersOptOut("Oi {{1}}! Responda SAIR para não receber.", [])).toBe(true);
    expect(templateOffersOptOut("Oi", ["Sair da lista"])).toBe(true);
  });

  it("recognises the words and the button payloads", () => {
    expect(isOptOutText(" sair ")).toBe(true);
    expect(isOptOutText("Parar.")).toBe(true);
    expect(isOptOutText("quero sair do grupo")).toBe(false);
    const id = "4f0c1c1e-8d3b-4d8a-9a51-0a6c7c4b2e11";
    expect(parseCampaignPayload(campaignButtonPayload("out", id))).toEqual({ kind: "out", recipientId: id });
    expect(parseCampaignPayload("lead:won:x")).toBeNull();
  });
});

describe("sending", () => {
  it("sends only inside business hours, or 8h–20h without them", () => {
    expect(canSendCampaignNow(now, null)).toBe(true);
    expect(canSendCampaignNow(new Date("2026-12-14T02:00:00Z"), null)).toBe(false); // 23h in São Paulo
    const hours = { timezone: "America/Sao_Paulo", days: { mon: ["13:00", "18:00"] as [string, string] } };
    expect(canSendCampaignNow(now, hours)).toBe(false);
    expect(canSendCampaignNow(new Date("2026-12-14T17:00:00Z"), hours)).toBe(true);
  });

  it("classifies Meta errors", () => {
    expect(classifySendError(130429)).toBe("retry_later");
    expect(classifySendError(132015)).toBe("pause");
    expect(classifySendError(131048)).toBe("pause");
    expect(classifySendError(131050)).toBe("opted_out");
    expect(classifySendError(131049)).toBe("skip");
    expect(classifySendError(undefined)).toBe("skip");
  });

  it("pauses when the audience reacts badly, only after a sample", () => {
    expect(shouldPauseCampaign({ sent: 20, optedOut: 5, failed: 0 })).toBeNull();
    expect(shouldPauseCampaign({ sent: 100, optedOut: 4, failed: 10 })).toBeNull();
    expect(shouldPauseCampaign({ sent: 100, optedOut: 6, failed: 0 })).toMatch(/5%/);
    expect(shouldPauseCampaign({ sent: 100, optedOut: 0, failed: 31 })).toMatch(/30%/);
  });

  it("estimates the cost in reais", () => {
    expect(estimatedCostBRL(1000)).toBe(321.7);
  });
});
