import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabasePublicEnv } from "@/lib/env";
import { withTimeout } from "@/lib/utils/with-timeout";

/**
 * Next.js 16 "proxy" (formerly middleware).
 *
 * It refreshes the Supabase session cookie on every request and performs a
 * coarse redirect for signed-out visitors. It is NOT the authorization
 * boundary: every page, Server Action and Route Handler re-checks the user
 * (see src/lib/auth/session.ts and each action).
 */

const PROTECTED_PREFIXES = ["/home", "/ask", "/recall", "/practice", "/journey", "/settings", "/teacher"];
const AUTH_PATHS = ["/login", "/signup"];

/** How long to wait for Supabase Auth before letting the page decide. */
const PROXY_AUTH_TIMEOUT_MS = 5_000;

/** The session cookie is named `sb-<project-ref>-auth-token` (chunked as `.0`, `.1`, …). */
function hasAuthCookie(request: NextRequest): boolean {
  return request.cookies.getAll().some((cookie) => cookie.name.startsWith("sb-") && cookie.name.includes("-auth-token"));
}

export async function proxy(request: NextRequest) {
  const env = getSupabasePublicEnv();
  if (!env) return NextResponse.next();

  const path = request.nextUrl.pathname;
  const isProtected = PROTECTED_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix + "/"));
  const redirectToLogin = () => {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  };

  // No session cookie at all: there is nothing to refresh and nobody to
  // recognise. Signed-out visitors skip the Auth round trip entirely.
  if (!hasAuthCookie(request)) {
    return isProtected ? redirectToLogin() : NextResponse.next();
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  let user = null;
  try {
    const { data } = await withTimeout(supabase.auth.getUser(), PROXY_AUTH_TIMEOUT_MS, "proxy.auth.getUser");
    user = data.user;
  } catch {
    // Auth is slow or unreachable. Do not redirect on a guess: the page checks
    // the session itself and shows a retryable error if it is down too.
    return response;
  }

  if (!user && isProtected) return redirectToLogin();

  if (user && AUTH_PATHS.includes(path)) {
    const url = request.nextUrl.clone();
    url.pathname = "/home";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
