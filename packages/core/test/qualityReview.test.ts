import { describe, expect, it } from "vitest";
import { parseQualityReview, reviewable } from "../src";

describe("parseQualityReview", () => {
  it("clamps scores and trims lists", () => {
    const r = parseQualityReview({
      nota: 11,
      cordialidade: 8.6,
      respondeu: -2,
      avancou: "5",
      resumo: " Bom atendimento. ",
      pontos_fortes: ["Rápido", "", 3],
      pontos_de_melhoria: ["a", "b", "c", "d"],
    });
    expect(r).toEqual({
      score: 10,
      criteria: { cordiality: 9, answeredQuestions: 0, movedToSale: 5 },
      summary: "Bom atendimento.",
      strengths: ["Rápido"],
      improvements: ["a", "b", "c"],
    });
  });

  it("refuses an empty answer", () => {
    expect(() => parseQualityReview({ nota: 5 })).toThrow();
  });
});

describe("reviewable", () => {
  const at = new Date();
  it("needs the business to have spoken and at least three messages", () => {
    expect(reviewable([{ from: "lead", text: "oi", at }, { from: "lead", text: "?", at }, { from: "lead", text: "??", at }])).toBe(false);
    expect(reviewable([{ from: "lead", text: "oi", at }, { from: "person", text: "olá", at }])).toBe(false);
    expect(reviewable([{ from: "lead", text: "oi", at }, { from: "person", text: "olá", at }, { from: "lead", text: "preço?", at }])).toBe(true);
  });
});
