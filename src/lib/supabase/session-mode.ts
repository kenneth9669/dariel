import { DEFAULT_COOKIE_OPTIONS, type CookieOptions } from "@supabase/ssr";

export const SESSION_MODE_COOKIE = "vapestock_session_mode";

export type SessionPersistenceMode = "persistent" | "session";

/**
 * Determines whether the active browser session opted into persistent
 * ("Remember me" enabled, the default) or temporary session-only cookies.
 */
export function resolveSessionMode(
  cookies: ReadonlyArray<{ name: string; value: string }>
): SessionPersistenceMode {
  const modeCookie = cookies.find(
    (cookie) => cookie.name === SESSION_MODE_COOKIE
  );
  return modeCookie?.value === "session" ? "session" : "persistent";
}

/**
 * Builds cookie options for the non-sensitive `vapestock_session_mode` flag.
 * Contains only `"persistent"` or `"session"` (never credentials or tokens).
 */
export function buildSessionModeCookieOptions(
  mode: SessionPersistenceMode
): CookieOptions {
  const baseOptions: CookieOptions = {
    path: DEFAULT_COOKIE_OPTIONS.path ?? "/",
    sameSite: DEFAULT_COOKIE_OPTIONS.sameSite ?? "lax",
    httpOnly: false,
    secure: process.env.NODE_ENV === "production",
  };

  if (mode === "persistent") {
    return {
      ...baseOptions,
      maxAge: DEFAULT_COOKIE_OPTIONS.maxAge,
    };
  }

  return baseOptions;
}

/**
 * Builds options that immediately expire `vapestock_session_mode` on sign-out.
 */
export function buildClearedSessionModeCookieOptions(): CookieOptions {
  return {
    path: DEFAULT_COOKIE_OPTIONS.path ?? "/",
    sameSite: DEFAULT_COOKIE_OPTIONS.sameSite ?? "lax",
    httpOnly: false,
    secure: process.env.NODE_ENV === "production",
    maxAge: 0,
  };
}

/**
 * Adjusts `@supabase/ssr` cookie options according to the user's "Remember me"
 * choice while always preserving `maxAge: 0` on cookie removals/sign-out:
 * - `"persistent"`: preserves `@supabase/ssr` `maxAge` across browser restarts
 *   (still bounded by Supabase Auth token/session expiration).
 * - `"session"`: strips `maxAge` and `expires` so the browser stores a
 *   temporary session cookie that is discarded when the browser closes.
 */
export function applySessionModeToCookieOptions(
  options: CookieOptions,
  value: string,
  mode: SessionPersistenceMode
): CookieOptions {
  const isRemoval =
    value === "" || (typeof options.maxAge === "number" && options.maxAge <= 0);

  if (isRemoval) {
    return {
      ...options,
      maxAge: 0,
    };
  }

  if (mode === "persistent") {
    return options;
  }

  const sessionCookieOptions: CookieOptions = { ...options };
  delete sessionCookieOptions.maxAge;
  delete sessionCookieOptions.expires;
  return sessionCookieOptions;
}
