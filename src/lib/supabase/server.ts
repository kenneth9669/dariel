import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { requireSupabasePublicEnv } from "@/lib/env";
import {
  applySessionModeToCookieOptions,
  resolveSessionMode,
  type SessionPersistenceMode,
} from "@/lib/supabase/session-mode";
import type { Database } from "@/types/database";

export interface CreateServerClientOptions {
  sessionModeOverride?: SessionPersistenceMode;
}

/**
 * Request-scoped server Supabase client for Server Components, Server Actions,
 * and Route Handlers using Next.js async `cookies()`.
 * Respects the active "Remember me" persistence mode on every cookie write.
 */
export async function createSupabaseServerClient(
  clientOptions?: CreateServerClientOptions
): Promise<SupabaseClient<Database>> {
  const { url, anonKey } = requireSupabasePublicEnv();
  const cookieStore = await cookies();

  return createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          const activeMode =
            clientOptions?.sessionModeOverride ??
            resolveSessionMode(cookieStore.getAll());

          for (const { name, value, options } of cookiesToSet) {
            const adjustedOptions = applySessionModeToCookieOptions(
              options,
              value,
              activeMode
            );
            cookieStore.set(name, value, adjustedOptions);
          }
        } catch {
          // `setAll` can be invoked inside Server Components where response
          // cookies are read-only; session refresh is handled by `src/proxy.ts`.
        }
      },
    },
  });
}
