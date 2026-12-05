import { describe, expect, it } from "vitest";
import {
  DAILY_REFLECTION_PROMPTS,
  EMPTY_REFLECTION_ANSWERS,
  hasReflectionContent,
  parseReflectionAnswers,
  reflectionSummary,
  serializeReflectionAnswers,
} from "./reflection";

describe("daily reflection helpers", () => {
  it("serializes structured answers and omits empty payload", () => {
    expect(serializeReflectionAnswers(EMPTY_REFLECTION_ANSWERS)).toBeNull();
    const note = serializeReflectionAnswers({
      ...EMPTY_REFLECTION_ANSWERS,
      accomplished: "Shipped the feature",
      grateful: "Good weather",
    });
    expect(note).toContain('"v":2');
    const parsed = parseReflectionAnswers(note);
    expect(parsed.legacyNote).toBeNull();
    expect(parsed.answers.accomplished).toBe("Shipped the feature");
    expect(parsed.answers.grateful).toBe("Good weather");
    expect(parsed.answers.missed).toBe("");
  });

  it("parses legacy plain-text notes as legacy content", () => {
    const parsed = parseReflectionAnswers("Just a simple note");
    expect(parsed.legacyNote).toBe("Just a simple note");
    expect(parsed.answers.accomplished).toBe("");
    expect(reflectionSummary("Just a simple note")).toBe("Just a simple note");
    expect(hasReflectionContent("Just a simple note")).toBe(true);
  });

  it("keeps prompt ids stable", () => {
    expect(DAILY_REFLECTION_PROMPTS.map((p) => p.id)).toEqual([
      "accomplished",
      "missed",
      "learned",
      "better",
      "grateful",
      "tomorrow",
    ]);
  });
});
