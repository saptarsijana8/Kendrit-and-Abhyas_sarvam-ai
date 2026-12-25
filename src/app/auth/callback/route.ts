import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/lib/utils/redirect";

/**
 * Auth callback: email confirmation, magic link and password recovery.
 *
 * Accepts either the PKCE `code` or a `token_hash` + `type` pair. The
 * destination is always a same-site relative path (`safeNextPath`) — never a
 * value that could leave the site.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type");
  const next = safeNextPath(url.searchParams.get("next"), "/home");

  if (code || (tokenHash && type)) {
    const supabase = await createSupabaseServerClient();
    try {
      if (code) {
        await supabase.auth.exchangeCodeForSession(code);
      } else if (tokenHash && type) {
        await supabase.auth.verifyOtp({ type: type as EmailOtpType, token_hash: tokenHash });
      }
    } catch {
      // An expired or reused link lands on the login page rather than an error page.
      return NextResponse.redirect(new URL("/login", url.origin));
    }
  }

  return NextResponse.redirect(new URL(next, url.origin));
}
