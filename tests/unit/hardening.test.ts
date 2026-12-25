import { afterEach, describe, expect, it } from "vitest";
import { getAppUrl } from "@/lib/env";
import { safeNextPath } from "@/lib/utils/redirect";
import {
  createAssignmentSchema,
  joinClassSchema,
  parseDueAt,
  resetPasswordSchema,
  startPracticeSchema,
} from "@/lib/validation/schemas";

/**
 * Regression tests for the bugs found in the hardening audit.
 * Each block names the finding it protects against (AUDIT_REPORT.md).
 */

describe("safeNextPath — auth redirect targets (H-1)", () => {
  it("accepts a same-site relative path", () => {
    expect(safeNextPath("/ask/123")).toBe("/ask/123");
    expect(safeNextPath("/reset-password")).toBe("/reset-password");
  });

  it("rejects anything that could leave the site", () => {
    expect(safeNextPath("https://evil.example")).toBe("/home");
    expect(safeNextPath("//evil.example/path")).toBe("/home");
    expect(safeNextPath("/\\evil.example")).toBe("/home");
    expect(safeNextPath("javascript:alert(1)")).toBe("/home");
    expect(safeNextPath("evil.example")).toBe("/home");
  });

  it("falls back for empty, missing or over-long values", () => {
    expect(safeNextPath(null)).toBe("/home");
    expect(safeNextPath(undefined)).toBe("/home");
    expect(safeNextPath("   ")).toBe("/home");
    expect(safeNextPath("/" + "a".repeat(600))).toBe("/home");
  });

  it("honours a custom fallback", () => {
    expect(safeNextPath("https://evil.example", "/teacher")).toBe("/teacher");
  });
});

describe("getAppUrl — trusted application URL (H-1)", () => {
  const original = process.env.NEXT_PUBLIC_APP_URL;

  afterEach(() => {
    if (original === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = original;
  });

  it("returns null when not configured", () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    expect(getAppUrl()).toBeNull();
  });

  it("returns the configured URL without a trailing slash", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://kendrit.example/";
    expect(getAppUrl()).toBe("https://kendrit.example");
  });

  it("ignores a value that is not a URL", () => {
    process.env.NEXT_PUBLIC_APP_URL = "not a url";
    expect(getAppUrl()).toBeNull();
  });
});

describe("assignment due date (H-2)", () => {
  it("accepts the datetime-local value the form actually sends", () => {
    const parsed = createAssignmentSchema.safeParse({
      classId: crypto.randomUUID(),
      title: "Practice set",
      questionIds: [crypto.randomUUID()],
      dueAt: "2026-12-31T10:00",
    });
    expect(parsed.success).toBe(true);
  });

  it("parses a local datetime into an ISO instant", () => {
    const iso = parseDueAt("2026-12-31T10:00");
    expect(typeof iso).toBe("string");
    expect(Number.isNaN(new Date(iso as string).getTime())).toBe(false);
    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it("keeps an ISO value as is", () => {
    expect(parseDueAt("2026-12-31T10:00:00.000Z")).toBe("2026-12-31T10:00:00.000Z");
  });

  it("treats empty as no due date", () => {
    expect(parseDueAt("")).toBeNull();
    expect(parseDueAt(null)).toBeNull();
    expect(parseDueAt(undefined)).toBeNull();
  });

  it("signals an unreadable value instead of silently accepting it", () => {
    expect(parseDueAt("next tuesday")).toBeUndefined();
  });
});

describe("startPractice — assignment without a topic (H-3)", () => {
  it("accepts an empty topicId when an assignment is given", () => {
    const parsed = startPracticeSchema.safeParse({ topicId: "", assignmentId: crypto.randomUUID() });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.topicId).toBeNull();
      expect(parsed.data.assignmentId).toBeTruthy();
    }
  });

  it("still accepts a plain topic practice", () => {
    expect(startPracticeSchema.safeParse({ topicId: crypto.randomUUID() }).success).toBe(true);
  });

  it("rejects when neither a topic nor an assignment is given", () => {
    expect(startPracticeSchema.safeParse({ topicId: "", assignmentId: "" }).success).toBe(false);
  });
});

describe("join code normalisation (M-1)", () => {
  it("accepts a code typed with spaces or dashes", () => {
    const spaced = joinClassSchema.safeParse({ code: "abcd 2345" });
    expect(spaced.success).toBe(true);
    if (spaced.success) expect(spaced.data.code).toBe("ABCD2345");

    const dashed = joinClassSchema.safeParse({ code: "abcd-2345" });
    expect(dashed.success).toBe(true);
  });

  it("still rejects a code of the wrong length", () => {
    expect(joinClassSchema.safeParse({ code: "abc 12" }).success).toBe(false);
    expect(joinClassSchema.safeParse({ code: "abcdefghi" }).success).toBe(false);
  });
});

describe("reset password schema", () => {
  it("requires at least 8 characters when a password is given", () => {
    expect(resetPasswordSchema.safeParse({ password: "short" }).success).toBe(false);
    expect(resetPasswordSchema.safeParse({ password: "long-enough-1" }).success).toBe(true);
  });

  it("accepts an email on its own", () => {
    expect(resetPasswordSchema.safeParse({ email: "learner@example.com" }).success).toBe(true);
    expect(resetPasswordSchema.safeParse({ email: "not-an-email" }).success).toBe(false);
  });
});
