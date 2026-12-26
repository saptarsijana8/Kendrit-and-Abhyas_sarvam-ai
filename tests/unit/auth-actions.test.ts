import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Regression tests for sign-in error handling:
 *  - a slow Auth call ends with a clear message instead of spinning;
 *  - an unreachable Auth service is not reported as "wrong password";
 *  - a profile lookup that fails or is slow still lands on a page that can
 *    recover (the app layout re-checks the session and shows a retry screen).
 */

const { signInWithPassword, profileMaybeSingle, redirect, logEvent } = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  profileMaybeSingle: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  logEvent: vi.fn(),
}));

function queryBuilder() {
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "eq"]) builder[method] = () => builder;
  builder.maybeSingle = () => profileMaybeSingle();
  return builder;
}

const userClient = {
  auth: { signInWithPassword },
  from: (table: string) => {
    if (table !== "profiles") throw new Error(`unexpected table ${table}`);
    return queryBuilder();
  },
};

vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/lib/log", () => ({ logEvent }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn(async () => userClient) }));

const { signInAction } = await import("@/app/auth/actions");
type AuthState = Awaited<ReturnType<typeof signInAction>>;

const USER = { id: "11111111-1111-4111-8111-111111111111", email: "a@example.com" };

function form(email: string, password: string): FormData {
  const data = new FormData();
  data.set("email", email);
  data.set("password", password);
  return data;
}

function signIn(password = "password123"): Promise<AuthState> {
  return signInAction({}, form("a@example.com", password));
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("signInAction", () => {
  it("sends a student to /home after a correct password", async () => {
    signInWithPassword.mockResolvedValue({ data: { user: USER }, error: null });
    profileMaybeSingle.mockResolvedValue({ data: { role: "student" }, error: null });

    await expect(signIn()).rejects.toThrow("NEXT_REDIRECT:/home");
  });

  it("sends a teacher to /teacher", async () => {
    signInWithPassword.mockResolvedValue({ data: { user: USER }, error: null });
    profileMaybeSingle.mockResolvedValue({ data: { role: "teacher" }, error: null });

    await expect(signIn()).rejects.toThrow("NEXT_REDIRECT:/teacher");
  });

  it("reports wrong credentials only when Auth actually rejects them", async () => {
    signInWithPassword.mockResolvedValue({
      data: { user: null },
      error: Object.assign(new Error("Invalid login credentials"), { name: "AuthApiError", status: 400 }),
    });

    const state = await signIn("wrongpass1");
    expect(state).toEqual({ error: "Email or password is not correct." });
  });

  it("reports an unreachable Auth service honestly instead of blaming the password", async () => {
    signInWithPassword.mockResolvedValue({
      data: { user: null },
      error: Object.assign(new Error("fetch failed"), { name: "AuthRetryableFetchError", status: 0 }),
    });

    const state = await signIn();
    expect(state.error).toBe("We could not reach the sign-in service. Check your connection and try again.");
    expect(logEvent).toHaveBeenCalledWith("auth.signin_unreachable");
  });

  it("reports a rate limit instead of blaming the password", async () => {
    signInWithPassword.mockResolvedValue({
      data: { user: null },
      error: Object.assign(new Error("Request rate limit reached"), { name: "AuthApiError", status: 429 }),
    });

    const state = await signIn();
    expect(state.error).toBe("Too many sign-in attempts. Please wait a moment and try again.");
    expect(logEvent).toHaveBeenCalledWith("auth.signin_rate_limited");
  });

  it("gives up on a hung sign-in instead of spinning forever", async () => {
    vi.useFakeTimers();
    signInWithPassword.mockReturnValue(new Promise(() => {}));

    const pending = signIn();
    await vi.advanceTimersByTimeAsync(15_000);

    await expect(pending).resolves.toEqual({ error: "Signing in is taking too long. Please try again in a moment." });
    expect(logEvent).toHaveBeenCalledWith("auth.signin_timeout");
  });

  it("still reaches /home when the profile lookup fails (layout re-checks the session)", async () => {
    signInWithPassword.mockResolvedValue({ data: { user: USER }, error: null });
    profileMaybeSingle.mockResolvedValue({ data: null, error: { code: "57014", message: "timeout" } });

    await expect(signIn()).rejects.toThrow("NEXT_REDIRECT:/home");
    expect(logEvent).toHaveBeenCalledWith("auth.signin_profile_lookup_failed", { reason: "57014" });
  });

  it("bounds a hung profile lookup and still redirects", async () => {
    vi.useFakeTimers();
    signInWithPassword.mockResolvedValue({ data: { user: USER }, error: null });
    profileMaybeSingle.mockReturnValue(new Promise(() => {}));

    const pending = signIn();
    const assertion = expect(pending).rejects.toThrow("NEXT_REDIRECT:/home");
    await vi.advanceTimersByTimeAsync(8_000);
    await assertion;
    expect(logEvent).toHaveBeenCalledWith("auth.signin_profile_lookup_failed", { reason: "unreachable" });
  });
});
