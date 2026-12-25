import { describe, expect, it } from "vitest";
import {
  isMistakeCategory,
  mistakeConfidence,
  mistakeStatusFor,
  suggestMistakeCategory,
} from "@/lib/learning/mistakes";

describe("mistake analysis", () => {
  it("accepts only the fixed vocabulary", () => {
    expect(isMistakeCategory("concept_gap")).toBe(true);
    expect(isMistakeCategory("calculation_slip")).toBe(true);
    expect(isMistakeCategory("guessing")).toBe(false);
  });

  it("suggests uncertain_guess for low confidence", () => {
    expect(suggestMistakeCategory({ confidence: 1, hintsUsed: 0 })).toBe("uncertain_guess");
    expect(suggestMistakeCategory({ confidence: 2, hintsUsed: 0 })).toBe("uncertain_guess");
  });

  it("suggests concept_gap when several hints were needed", () => {
    expect(suggestMistakeCategory({ confidence: 4, hintsUsed: 2 })).toBe("concept_gap");
  });

  it("suggests misread for a very slow answer with no other signal", () => {
    expect(suggestMistakeCategory({ confidence: 4, hintsUsed: 0, durationSeconds: 300 })).toBe("misread");
  });

  it("falls back to concept_gap", () => {
    expect(suggestMistakeCategory({ confidence: 5, hintsUsed: 0, durationSeconds: 20 })).toBe("concept_gap");
    expect(suggestMistakeCategory({})).toBe("concept_gap");
  });

  it("grows confidence with evidence and confirms from three observations", () => {
    expect(mistakeConfidence(1)).toBe(0.4);
    expect(mistakeConfidence(2)).toBe(0.6);
    expect(mistakeConfidence(3)).toBe(0.8);
    expect(mistakeConfidence(10)).toBe(0.9);
    expect(mistakeStatusFor(1)).toBe("tentative");
    expect(mistakeStatusFor(2)).toBe("tentative");
    expect(mistakeStatusFor(3)).toBe("confirmed");
  });
});
