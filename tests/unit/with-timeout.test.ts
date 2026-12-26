import { afterEach, describe, expect, it, vi } from "vitest";
import { TimeoutError, withTimeout } from "@/lib/utils/with-timeout";

describe("withTimeout", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("resolves with the wrapped value when it answers in time", async () => {
    await expect(withTimeout(Promise.resolve("ok"), 100, "test")).resolves.toBe("ok");
  });

  it("rejects with the wrapped error", async () => {
    await expect(withTimeout(Promise.reject(new Error("boom")), 100, "test")).rejects.toThrow("boom");
  });

  it("rejects with TimeoutError when the call never answers", async () => {
    vi.useFakeTimers();
    const never = new Promise<string>(() => {});
    const pending = withTimeout(never, 5_000, "auth.getUser");
    const assertion = expect(pending).rejects.toBeInstanceOf(TimeoutError);
    await vi.advanceTimersByTimeAsync(5_000);
    await assertion;
  });

  it("clears its timer when the call answers first", async () => {
    vi.useFakeTimers();
    await withTimeout(Promise.resolve(1), 5_000, "test");
    expect(vi.getTimerCount()).toBe(0);
  });
});
