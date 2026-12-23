import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseEnvStatus } from "@/lib/env";
import {
  applySessionModeToCookieOptions,
  resolveSessionMode,
} from "@/lib/supabase/session-mode";
import type { Database } from "@/types/database";

const PUBLIC_PATHS = ["/login", "/auth/callback", "/manifest.webmanifest", "/icon"];

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some(
    (publicPath) =>
      pathname === publicPath || pathname.startsWith(`${publicPath}/`)
  );
}

/**
 * Refreshes the Supabase Auth cookie session (preserving persistent vs.
 * temporary browser-session cookies) and enforces route-level authentication.
 */
export async function updateSupabaseSession(
  request: NextRequest
): Promise<NextResponse> {
  const { pathname } = request.nextUrl;
  const envStatus = getSupabaseEnvStatus();

  // When `.env.local` is not yet configured, redirect protected pages to `/login`
  // where the setup diagnostic banner guides initial configuration cleanly.
  if (!envStatus.isConfigured || !envStatus.env) {
    if (!isPublicPath(pathname)) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = "/login";
      return NextResponse.redirect(loginUrl);
    }
    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({ request });
  const sessionMode = resolveSessionMode(request.cookies.getAll());

  const supabase = createServerClient<Database>(
    envStatus.env.url,
    envStatus.env.anonKey,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          supabaseResponse = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            const adjustedOptions = applySessionModeToCookieOptions(
              options,
              value,
              sessionMode
            );
            supabaseResponse.cookies.set(name, value, adjustedOptions);
          }
          for (const [key, value] of Object.entries(headers)) {
            supabaseResponse.headers.set(key, value);
          }
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && !isPublicPath(pathname)) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    if (pathname !== "/") {
      loginUrl.searchParams.set("next", pathname);
    }
    return NextResponse.redirect(loginUrl);
  }

  if (user && pathname === "/login" && !request.nextUrl.searchParams.has("error")) {
    const dashboardUrl = request.nextUrl.clone();
    dashboardUrl.pathname = "/";
    dashboardUrl.search = "";
    return NextResponse.redirect(dashboardUrl);
  }

  return supabaseResponse;
}
