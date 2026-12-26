import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * Escape hatch: clears the session and returns to /login.
 *
 * The error boundary links here, because a signed-in visitor whose session
 * cannot be read (a missing migration, a broken profile row) is otherwise
 * stuck: every page runs the session check, and /login redirects signed-in
 * visitors to /home.
 */
export async function GET(request: Request) {
  try {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut();
  } catch {
    // Even when Supabase cannot be reached, clear the cookies below and send
    // the visitor to the login page.
  }

  const response = NextResponse.redirect(new URL("/login", request.url));

  // Remove any session cookie the client still holds, whatever signOut did.
  const cookieHeader = request.headers.get("cookie") ?? "";
  for (const part of cookieHeader.split(";")) {
    const name = part.split("=")[0]?.trim();
    if (name && name.startsWith("sb-")) {
      response.cookies.set(name, "", { maxAge: 0, path: "/" });
    }
  }

  return response;
}
