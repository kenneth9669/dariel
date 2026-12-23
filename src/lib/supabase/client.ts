import {
  createBrowserClient,
  parseCookieHeader,
  serializeCookieHeader,
} from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabasePublicEnv } from "@/lib/env";
import {
  applySessionModeToCookieOptions,
  resolveSessionMode,
} from "@/lib/supabase/session-mode";
import type { Database } from "@/types/database";

let browserClient: SupabaseClient<Database> | null = null;

/**
 * Singleton browser Supabase client using public anon/publishable credentials.
 * Respects the active "Remember me" session cookie mode on client refreshes
 * and never receives or exposes service-role keys.
 */
export function createSupabaseBrowserClient(): SupabaseClient<Database> {
  if (browserClient) {
    return browserClient;
  }

  const { url, anonKey } = requireSupabasePublicEnv();
  browserClient = createBrowserClient<Database>(url, anonKey, {
    cookies: {
      getAll() {
        if (typeof document === "undefined") {
          return [];
        }
        return parseCookieHeader(document.cookie);
      },
      setAll(cookiesToSet) {
        if (typeof document === "undefined") {
          return;
        }
        const activeMode = resolveSessionMode(
          parseCookieHeader(document.cookie)
        );
        for (const { name, value, options } of cookiesToSet) {
          const adjustedOptions = applySessionModeToCookieOptions(
            options,
            value,
            activeMode
          );
          document.cookie = serializeCookieHeader(name, value, adjustedOptions);
        }
      },
    },
  });

  return browserClient;
}
