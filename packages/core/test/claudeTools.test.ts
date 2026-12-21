import { describe, expect, it } from "vitest";
import { systemFor, toolChoiceFor } from "../src/claudeTools";

describe("toolChoiceFor", () => {
  it("forces the tool on Haiku", () => {
    expect(toolChoiceFor("claude-haiku-5-5", "x")).toEqual({ type: "tool", name: "x" });
  });
  it("uses auto on models that reject forced tools", () => {
    expect(toolChoiceFor("claude-sonnet-5-5", "x")).toEqual({ type: "auto" });
    expect(toolChoiceFor("claude-opus-5-5", "x")).toEqual({ type: "auto" });
  });
  it("tells the other models the tool is mandatory", () => {
    expect(systemFor("claude-haiku-5-5", "x", "S")).toBe("S");
    expect(systemFor("claude-sonnet-5-5", "x", "S")).toContain("chamando a ferramenta x");
  });
});
