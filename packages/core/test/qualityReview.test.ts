import { describe, expect, it } from "vitest";
import {
  buildReview,
  parseAssessment,
  readQualityReview,
  reviewable,
  scoreBand,
  transcriptLine,
  weightedScore,
  writingResult,
  CRITERIA,
  type AiAssessment,
  type MeasuredInput,
  type ReviewTurn,
} from "../src/qualityReview";

const now = new Date("2026-12-21T15:00:00Z");
const ok = { reason: "ok", quote: null, fix: null, example: null };

function ai(over: Partial<AiAssessment["criteria"]> = {}, probing: Partial<AiAssessment["probing"]> = {}, errors = 0): AiAssessment {
  return {
    criteria: {
      greeting: { ...ok, level: "excellent" },
      objections: { ...ok, level: "na" },
      negotiation: { ...ok, level: "excellent" },
      followUp: { ...ok, level: "na" },
      media: { ...ok, level: "excellent" },
      fullPrice: { ...ok, level: "excellent" },
      city: { ...ok, level: "excellent" },
      closingAction: { ...ok, level: "excellent" },
      upsell: { ...ok, level: "excellent" },
      ...over,
    },
    probing: { generic: true, questions: 1, manyJustified: false, ...ok, ...probing },
    writing: { errors: Array.from({ length: errors }, (_, i) => ({ quote: `erro ${i}`, correction: `certo ${i}` })) },
    strengths: [],
    improvements: [],
    tip: "Use o nome do cliente.",
  };
}

const measured = (over: Partial<MeasuredInput> = {}): MeasuredInput => ({
  firstWaitMinutes: 10,
  laterWaitMinutes: 20,
  outcome: null,
  hoursSinceLastLeadMessage: 2,
  disabled: [],
  ...over,
});

const turn = (from: ReviewTurn["from"], text: string, type = "text"): ReviewTurn => ({ from, text, type, at: now });
const turns = [turn("lead", "Quanto tá o guarda-roupa?"), turn("person", "Bom dia, Maria! Casal ou solteiro?"), turn("lead", "Casal")];

describe("attendance review rules", () => {
  it("scores a perfect conversation 10 and leaves out what does not apply", () => {
    const r = buildReview(ai(), measured(), turns, now);
    expect(r.score).toBe(10);
    expect(r.band).toBe("Excelente");
    expect(r.criteria.objections.level).toBe("na");
    expect(Object.keys(r.criteria).sort()).toEqual([...CRITERIA].sort());
  });

  it("measures time in code with Christian's bands", () => {
    const r = buildReview(ai(), measured({ firstWaitMinutes: 80, laterWaitMinutes: 70 }), turns, now);
    expect(r.criteria.firstResponse.level).toBe("terrible");
    expect(r.criteria.laterResponses.level).toBe("poor"); // 60–90 on later replies
    expect(r.criteria.firstResponse.reason).toContain("80 min");
    expect(buildReview(ai(), measured({ firstWaitMinutes: null, laterWaitMinutes: null }), turns, now).criteria.firstResponse.level).toBe("na");
  });

  it("decides probing from the facts: none, 1–2, 3+ and specific demands", () => {
    const level = (p: Partial<AiAssessment["probing"]>) => buildReview(ai({}, p), measured(), turns, now).criteria.probing.level;
    expect(level({ questions: 0 })).toBe("terrible");
    expect(level({ questions: 2 })).toBe("excellent");
    expect(level({ questions: 3 })).toBe("moderate");
    expect(level({ questions: 4, manyJustified: true })).toBe("excellent");
    expect(level({ generic: false, questions: 0 })).toBe("na");
  });

  it("counts writing errors per 10 seller messages", () => {
    expect(writingResult([], 4).level).toBe("excellent");
    expect(writingResult(Array(3).fill({ quote: "a", correction: "b" }), 5).level).toBe("moderate");
    expect(writingResult(Array(6).fill({ quote: "a", correction: "b" }), 5).level).toBe("poor");
    // A long conversation (30 messages) gets 3× the room.
    expect(writingResult(Array(6).fill({ quote: "a", correction: "b" }), 30).level).toBe("excellent");
    expect(writingResult(Array(3).fill({ quote: "a", correction: "b" }), 5).fix).toContain("áudio");
  });

  it("makes objections, negotiation and follow-up excellent when the sale closed", () => {
    const r = buildReview(ai({ negotiation: { ...ok, level: "moderate" } }), measured({ outcome: "won" }), turns, now);
    expect([r.criteria.objections.level, r.criteria.negotiation.level, r.criteria.followUp.level]).toEqual(["excellent", "excellent", "excellent"]);
  });

  it("does not expect a follow-up before the lead has been quiet for a day", () => {
    const early = buildReview(ai({ followUp: { ...ok, level: "moderate" } }), measured({ hoursSinceLastLeadMessage: 6 }), turns, now);
    expect(early.criteria.followUp.level).toBe("na");
    expect(early.followUpWindowPassed).toBe(false);
    const late = buildReview(ai({ followUp: { ...ok, level: "moderate" } }), measured({ hoursSinceLastLeadMessage: 30 }), turns, now);
    expect(late.criteria.followUp.level).toBe("moderate");
  });

  it("drops criteria the client turned off", () => {
    const r = buildReview(ai({ city: { ...ok, level: "terrible" } }), measured({ disabled: ["city"] }), turns, now);
    expect(r.criteria.city.level).toBe("na");
    expect(r.score).toBe(10);
  });

  it("weights the criteria as in section 4", () => {
    // City "terrible" (0, weight 2) against 9 others at 10: (sum of other weights × 10) / total weights.
    const r = buildReview(ai({ city: { ...ok, level: "terrible" } }), measured(), turns, now);
    // Applicable: greeting 2, probing 2, first 2, later 1, negotiation 1, media 2, fullPrice 1, city 2, closing 1, upsell 1, writing 1 = 16.
    expect(r.score).toBe(Math.round((140 / 16) * 10) / 10);
    expect(scoreBand(8.8)).toBe("Bom");
    expect(scoreBand(5)).toBe("Moderado");
    expect(scoreBand(4.9)).toBe("Ruim");
    expect(weightedScore(Object.fromEntries(CRITERIA.map((c) => [c, { level: "na" as const }])) as never)).toBe(0);
  });

  it("flags seller audio that could not be transcribed", () => {
    const withAudio = [...turns, { ...turn("person", "", "audio"), untranscribed: true }];
    expect(buildReview(ai(), measured(), withAudio, now).untranscribedAudio).toBe(true);
  });
});

describe("transcript and parsing", () => {
  it("labels who speaks and shows media and audio", () => {
    expect(transcriptLine(turn("person", "Olha essa", "image"))).toMatch(/Vendedor: \[foto\] Olha essa$/);
    expect(transcriptLine(turn("assistant", "Oi! Já te atendo"))).toMatch(/Automático: Oi! Já te atendo$/);
    expect(transcriptLine(turn("person", "é de casal", "audio"))).toMatch(/Vendedor: \[áudio: "é de casal"\]$/);
    expect(transcriptLine({ ...turn("person", "", "audio"), untranscribed: true })).toMatch(/\[áudio sem transcrição\]$/);
  });

  it("only reviews conversations where a person spoke", () => {
    expect(reviewable(turns)).toBe(true);
    expect(reviewable([turn("lead", "oi"), turn("assistant", "oi"), turn("lead", "?")])).toBe(false);
  });

  it("parses the tool input and refuses invalid levels", () => {
    const c = (nivel: string) => ({ nivel, motivo: "m", trecho: "t", como_corrigir: "c", exemplo: "e" });
    const input = {
      greeting: c("good"),
      objections: c("na"),
      negotiation: c("moderate"),
      followUp: c("na"),
      media: c("poor"),
      fullPrice: c("excellent"),
      city: c("terrible"),
      closingAction: c("excellent"),
      upsell: c("moderate"),
      probing: { generic: true, questions: 1, motivo: "m" },
      writing_errors: [{ trecho: "vc pode", correcao: "você pode" }],
      pontos_fortes: [{ texto: "Usou o nome", trecho: "Bom dia, Maria" }],
      pontos_de_melhoria: [],
      dica: "Pergunte a cidade.",
    };
    const a = parseAssessment(input);
    expect(a.criteria.greeting).toMatchObject({ level: "good", fix: "c", example: "e" });
    expect(a.criteria.fullPrice).toMatchObject({ level: "excellent", fix: null });
    expect(a.strengths[0]).toEqual({ text: "Usou o nome", quote: "Bom dia, Maria", rewrite: null });
    expect(() => parseAssessment({ ...input, media: c("moderate") })).toThrow(/invalid level/);
  });

  it("treats reviews in the old format as not reviewed", () => {
    expect(readQualityReview({ score: 8, criteria: { cordiality: 8 } })).toBeNull();
  });
});
