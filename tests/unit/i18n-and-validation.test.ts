import { describe, expect, it } from "vitest";
import { en, getDictionary, translatorFor } from "@/lib/i18n/dictionary";
import { LANGUAGES } from "@/lib/types";
import {
  createReportSchema,
  flashcardSchema,
  joinClassSchema,
  reviewSchema,
  submitAttemptSchema,
  tutorRequestSchema,
  updateProfileSchema,
} from "@/lib/validation/schemas";
import { generateJoinCode, isValidJoinCode, normaliseJoinCode } from "@/lib/utils/join-code";

describe("dictionaries", () => {
  it("has no empty English string", () => {
    for (const [key, value] of Object.entries(en)) {
      expect(value.trim().length, key).toBeGreaterThan(0);
    }
  });

  it("falls back to English for an unknown language", () => {
    expect(translatorFor("xx")("nav_home")).toBe(en.nav_home);
  });

  it("never returns an empty string for any locale", () => {
    for (const locale of LANGUAGES) {
      const dict = getDictionary(locale);
      for (const key of Object.keys(en) as Array<keyof typeof en>) {
        expect(dict[key].trim().length, `${locale}:${key}`).toBeGreaterThan(0);
      }
    }
  });

  it("translates the main navigation in every locale", () => {
    expect(getDictionary("hi").nav_home).toBe("होम");
    expect(getDictionary("bn").nav_home).toBe("হোম");
    expect(getDictionary("ta").nav_home).toBe("முகப்பு");
  });
});

describe("input validation", () => {
  it("rejects an empty tutor message and accepts a normal one", () => {
    const bad = tutorRequestSchema.safeParse({ conversationId: crypto.randomUUID(), message: "   ", mode: "hint" });
    expect(bad.success).toBe(false);
    const good = tutorRequestSchema.safeParse({ conversationId: crypto.randomUUID(), message: "Why is x = 4?", mode: "hint" });
    expect(good.success).toBe(true);
  });

  it("rejects an unknown tutor mode", () => {
    const bad = tutorRequestSchema.safeParse({ conversationId: crypto.randomUUID(), message: "hi", mode: "cheat" });
    expect(bad.success).toBe(false);
  });

  it("limits a message to 2000 characters", () => {
    const bad = tutorRequestSchema.safeParse({ conversationId: crypto.randomUUID(), message: "a".repeat(2001), mode: "hint" });
    expect(bad.success).toBe(false);
  });

  it("validates a flashcard", () => {
    expect(flashcardSchema.safeParse({ front: "2x+3=11", back: "x=4" }).success).toBe(true);
    expect(flashcardSchema.safeParse({ front: "", back: "x=4" }).success).toBe(false);
  });

  it("accepts only ratings 1 to 4", () => {
    expect(reviewSchema.safeParse({ cardId: crypto.randomUUID(), rating: 4 }).success).toBe(true);
    expect(reviewSchema.safeParse({ cardId: crypto.randomUUID(), rating: 5 }).success).toBe(false);
    expect(reviewSchema.safeParse({ cardId: crypto.randomUUID(), rating: 0 }).success).toBe(false);
  });

  it("rejects an attempt with no responses or too many", () => {
    const empty = submitAttemptSchema.safeParse({ attemptId: crypto.randomUUID(), responses: [] });
    expect(empty.success).toBe(false);

    const many = submitAttemptSchema.safeParse({
      attemptId: crypto.randomUUID(),
      responses: Array.from({ length: 51 }, () => ({ questionId: crypto.randomUUID(), answerIndex: 0 })),
    });
    expect(many.success).toBe(false);
  });

  it("requires a known report category", () => {
    expect(createReportSchema.safeParse({ messageId: crypto.randomUUID(), category: "incorrect" }).success).toBe(true);
    expect(createReportSchema.safeParse({ messageId: crypto.randomUUID(), category: "boring" }).success).toBe(false);
  });

  it("validates a join code shape and a language", () => {
    expect(joinClassSchema.safeParse({ code: "abcd2345" }).success).toBe(true);
    expect(joinClassSchema.safeParse({ code: "short" }).success).toBe(false);
    expect(updateProfileSchema.safeParse({ displayName: "Asha", preferredLanguage: "hi", dailyIntention: null }).success).toBe(true);
    expect(updateProfileSchema.safeParse({ displayName: "Asha", preferredLanguage: "fr", dailyIntention: null }).success).toBe(false);
  });
});

describe("join codes", () => {
  it("generates 8-character codes from the safe alphabet", () => {
    for (let i = 0; i < 200; i += 1) {
      const code = generateJoinCode();
      expect(code).toMatch(/^[A-Z0-9]{8}$/);
      expect(code).not.toMatch(/[O0I1]/);
      expect(isValidJoinCode(code)).toBe(true);
    }
  });

  it("is not obviously repeating", () => {
    const codes = new Set(Array.from({ length: 200 }, () => generateJoinCode()));
    expect(codes.size).toBeGreaterThan(190);
  });

  it("normalises what a learner typed", () => {
    expect(normaliseJoinCode(" abcd-2345 ")).toBe("ABCD2345");
    expect(isValidJoinCode(normaliseJoinCode("abcd2345"))).toBe(true);
  });
});
