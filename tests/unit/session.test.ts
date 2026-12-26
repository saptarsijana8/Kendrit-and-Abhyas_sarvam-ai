import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Regression tests for the signup -> dashboard session check
 * (SIGNUP_PERFORMANCE_AUDIT.md):
 *  - a signed-in user with a missing profile row is repaired server-side
 *    instead of being bounced between /login and /home;
 *  - an unreachable Auth service throws (so the error boundary can offer a
 *    retry) instead of being reported as "signed out".
 */

const getUser = vi.fn();
const profileMaybeSingle = vi.fn();
const adminUpsert = vi.fn();
const adminMaybeSingle = vi.fn();
const logEvent = vi.fn();

function queryBuilder(maybeSingle: () => Promise<unknown>) {
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "eq", "order", "limit"]) builder[method] = () => builder;
  builder.maybeSingle = () => maybeSingle();
  return builder;
}

const userClient = {
  auth: { getUser },
  from: (table: string) => {
    if (table !== "profiles") throw new Error(`unexpected table ${table}`);
    return queryBuilder(() => profileMaybeSingle());
  },
};

const adminClient = {
  from: (table: string) => {
    if (table !== "profiles") throw new Error(`unexpected table ${table}`);
    const builder = queryBuilder(() => adminMaybeSingle());
    builder.upsert = (...args: unknown[]) => {
      adminUpsert(...args);
      return Promise.resolve({ error: null });
    };
    return builder;
  },
};

vi.mock("next/headers", () => ({ cookies: vi.fn(async () => ({ getAll: () => [], set: () => {} })) }));
vi.mock("@/lib/env", () => ({
  getSupabasePublicEnv: () => ({
    NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key",
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn(async () => userClient) }));
vi.mock("@/lib/supabase/admin", () => ({ createSupabaseAdminClient: vi.fn(() => adminClient) }));
vi.mock("@/lib/log", () => ({ logEvent }));

const { getSession, SessionUnavailableError, ProfileUnavailableError } = await import("@/lib/auth/session");
const adminModule = await import("@/lib/supabase/admin");

const USER = { id: "11111111-1111-4111-8111-111111111111", email: "a@example.com", user_metadata: { display_name: "Asha" } };
const PROFILE = {
  id: USER.id,
  display_name: "Asha",
  role: "student",
  preferred_language: "en",
  daily_intention: null,
  onboarding_completed_at: null,
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("getSession", () => {
  it("returns anonymous when there is no signed-in user", async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: null });
    await expect(getSession()).resolves.toEqual({ status: "anonymous" });
    expect(profileMaybeSingle).not.toHaveBeenCalled();
  });

  it("returns the authenticated session with its profile", async () => {
    getUser.mockResolvedValue({ data: { user: USER }, error: null });
    profileMaybeSingle.mockResolvedValue({ data: PROFILE, error: null });

    const session = await getSession();
    expect(session.status).toBe("authenticated");
    if (session.status === "authenticated") {
      expect(session.userId).toBe(USER.id);
      expect(session.profile.role).toBe("student");
    }
  });

  it("treats an invalid token as signed out", async () => {
    getUser.mockResolvedValue({
      data: { user: null },
      error: Object.assign(new Error("invalid JWT"), { name: "AuthApiError", status: 401 }),
    });
    await expect(getSession()).resolves.toEqual({ status: "anonymous" });
  });

  it("throws when Supabase Auth cannot be reached (never a fake sign-out)", async () => {
    getUser.mockResolvedValue({
      data: { user: null },
      error: Object.assign(new Error("fetch failed"), { name: "AuthRetryableFetchError", status: 0 }),
    });
    await expect(getSession()).rejects.toBeInstanceOf(SessionUnavailableError);
  });

  it("throws when the profile query fails", async () => {
    getUser.mockResolvedValue({ data: { user: USER }, error: null });
    profileMaybeSingle.mockResolvedValue({ data: null, error: { code: "57014", message: "timeout" } });
    await expect(getSession()).rejects.toBeInstanceOf(SessionUnavailableError);
  });

  it("repairs a missing profile row with a fixed student role", async () => {
    getUser.mockResolvedValue({ data: { user: USER }, error: null });
    profileMaybeSingle.mockResolvedValue({ data: null, error: null });
    adminMaybeSingle.mockResolvedValue({ data: PROFILE, error: null });

    const session = await getSession();

    expect(adminUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ id: USER.id, display_name: "Asha", role: "student", preferred_language: "en" }),
      { onConflict: "id", ignoreDuplicates: true },
    );
    expect(session.status).toBe("authenticated");
  });

  it("throws a retryable error (never anonymous) when the profile cannot be repaired", async () => {
    getUser.mockResolvedValue({ data: { user: USER }, error: null });
    profileMaybeSingle.mockResolvedValue({ data: null, error: null });
    adminMaybeSingle.mockResolvedValue({ data: null, error: { code: "57014", message: "statement timeout" } });

    // Throwing shows the error boundary with Try again. Returning anonymous
    // would bounce the signed-in user between /login and /home forever.
    await expect(getSession()).rejects.toBeInstanceOf(ProfileUnavailableError);
    expect(logEvent).toHaveBeenCalledWith("auth.profile_repair_unreadable", expect.anything());
    expect(logEvent).toHaveBeenCalledWith("auth.profile_unavailable");
  });

  it("throws a retryable error when the service role key is missing (profile cannot be created)", async () => {
    vi.mocked(adminModule.createSupabaseAdminClient).mockImplementationOnce(() => {
      throw new Error("SUPABASE_SERVICE_ROLE_KEY is missing");
    });
    getUser.mockResolvedValue({ data: { user: USER }, error: null });
    profileMaybeSingle.mockResolvedValue({ data: null, error: null });

    await expect(getSession()).rejects.toBeInstanceOf(ProfileUnavailableError);
    expect(logEvent).toHaveBeenCalledWith("auth.profile_repair_unavailable");
    expect(logEvent).toHaveBeenCalledWith("auth.profile_unavailable");
  });

  it("shows a retryable error, not a hang, when the profile repair times out", async () => {
    vi.useFakeTimers();
    vi.mocked(adminModule.createSupabaseAdminClient).mockImplementationOnce(
      () => ({ from: () => ({ upsert: () => new Promise(() => {}) }) }) as never,
    );
    getUser.mockResolvedValue({ data: { user: USER }, error: null });
    profileMaybeSingle.mockResolvedValue({ data: null, error: null });

    const pending = getSession();
    const assertion = expect(pending).rejects.toBeInstanceOf(ProfileUnavailableError);
    await vi.advanceTimersByTimeAsync(8_000);
    await assertion;
    expect(logEvent).toHaveBeenCalledWith("auth.profile_repair_failed", { reason: "unreachable" });
  });

  it("sends the learner to /setup when the profiles table is missing a column (migration not applied)", async () => {
    getUser.mockResolvedValue({ data: { user: USER }, error: null });
    profileMaybeSingle.mockResolvedValue({
      data: null,
      error: { code: "42703", message: "column profiles.daily_intention does not exist" },
    });

    // A missing migration is not a transient failure: /setup names what is missing.
    await expect(getSession()).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT;replace;/setup"),
    });
    expect(logEvent).toHaveBeenCalledWith("auth.profile_schema_missing", { reason: "42703" });
  });

  it("sends the learner to /setup when the API role has no privilege on profiles (missing grants)", async () => {
    getUser.mockResolvedValue({ data: { user: USER }, error: null });
    profileMaybeSingle.mockResolvedValue({ data: null, error: { code: "42501", message: "permission denied for table profiles" } });

    await expect(getSession()).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT;replace;/setup"),
    });
  });

  it("sends the learner to /setup when the profiles table itself is missing", async () => {
    getUser.mockResolvedValue({ data: { user: USER }, error: null });
    profileMaybeSingle.mockResolvedValue({ data: null, error: { code: "PGRST205", message: "Could not find the table" } });

    await expect(getSession()).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT;replace;/setup"),
    });
  });

  it("gives up on a hung Auth request instead of waiting forever", async () => {
    vi.useFakeTimers();
    getUser.mockReturnValue(new Promise(() => {}));
    const pending = getSession();
    const assertion = expect(pending).rejects.toBeInstanceOf(SessionUnavailableError);
    await vi.advanceTimersByTimeAsync(8_000);
    await assertion;
  });
});
