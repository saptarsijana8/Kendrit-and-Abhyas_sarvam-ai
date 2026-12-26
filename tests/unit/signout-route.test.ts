import { beforeEach, describe, expect, it, vi } from "vitest";

const signOut = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: vi.fn(async () => ({ auth: { signOut } })),
}));

const { GET } = await import("@/app/auth/signout/route");

function request(cookie: string) {
  return new Request("https://example.test/auth/signout", { headers: { cookie } });
}

beforeEach(() => {
  signOut.mockReset();
  signOut.mockResolvedValue({ error: null });
});

describe("GET /auth/signout", () => {
  it("signs out, clears the Supabase session cookies and lands on /login", async () => {
    const response = await GET(request("sb-abc-auth-token=xyz.0; sb-abc-auth-token.1=uvw; theme=dark"));

    expect(signOut).toHaveBeenCalled();
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://example.test/login");

    const cookies = response.headers.getSetCookie();
    expect(cookies.some((c) => c.startsWith("sb-abc-auth-token=;"))).toBe(true);
    expect(cookies.some((c) => c.startsWith("sb-abc-auth-token.1=;"))).toBe(true);
    expect(cookies.some((c) => c.startsWith("theme="))).toBe(false);
  });

  it("still clears the cookies and redirects when Supabase cannot be reached", async () => {
    signOut.mockRejectedValue(new Error("fetch failed"));

    const response = await GET(request("sb-abc-auth-token=xyz"));

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://example.test/login");
    expect(response.headers.getSetCookie().some((c) => c.startsWith("sb-abc-auth-token=;"))).toBe(true);
  });
});
