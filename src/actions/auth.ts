"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSupabaseEnvStatus } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  buildClearedSessionModeCookieOptions,
  buildSessionModeCookieOptions,
  SESSION_MODE_COOKIE,
  type SessionPersistenceMode,
} from "@/lib/supabase/session-mode";

export interface AuthActionState {
  error: string | null;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sanitizeRedirectPath(rawNext: string | null): string {
  if (!rawNext || !rawNext.startsWith("/") || rawNext.startsWith("//")) {
    return "/";
  }
  return rawNext;
}

export async function signInAction(
  _prevState: AuthActionState,
  formData: FormData
): Promise<AuthActionState> {
  const envStatus = getSupabaseEnvStatus();

  if (envStatus.securityError) {
    return { error: envStatus.securityError };
  }

  if (!envStatus.isConfigured) {
    return {
      error: `Supabase is not configured yet. Set ${envStatus.missingVars.join(" and ")} in .env.local first.`,
    };
  }

  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const rememberMeField = formData.get("rememberMe");
  const rememberMe =
    rememberMeField === "true" || rememberMeField === "on";
  const sessionMode: SessionPersistenceMode = rememberMe
    ? "persistent"
    : "session";

  const nextPath = sanitizeRedirectPath(
    formData.get("next") ? String(formData.get("next")) : null
  );

  if (!email || !EMAIL_PATTERN.test(email)) {
    return { error: "Enter a valid administrator email address." };
  }

  if (!password || password.length < 6) {
    return { error: "Enter your administrator password." };
  }

  const cookieStore = await cookies();
  cookieStore.set(
    SESSION_MODE_COOKIE,
    sessionMode,
    buildSessionModeCookieOptions(sessionMode)
  );

  const supabase = await createSupabaseServerClient({
    sessionModeOverride: sessionMode,
  });

  const { error: signInError } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (signInError) {
    cookieStore.set(
      SESSION_MODE_COOKIE,
      "",
      buildClearedSessionModeCookieOptions()
    );
    return { error: "Invalid administrator email or password." };
  }

  const { data: isAdmin, error: rpcError } = await supabase.rpc("is_admin");

  if (rpcError) {
    await supabase.auth.signOut();
    cookieStore.set(
      SESSION_MODE_COOKIE,
      "",
      buildClearedSessionModeCookieOptions()
    );
    return {
      error:
        "Foundation database migration (0001_foundation_auth_and_settings.sql) has not been applied to Supabase yet.",
    };
  }

  if (!isAdmin) {
    await supabase.auth.signOut();
    cookieStore.set(
      SESSION_MODE_COOKIE,
      "",
      buildClearedSessionModeCookieOptions()
    );
    return {
      error:
        "Access denied. This account is not registered in public.admin_profiles.",
    };
  }

  redirect(nextPath);
}

export async function signOutAction(): Promise<void> {
  const envStatus = getSupabaseEnvStatus();

  if (envStatus.isConfigured) {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut();
  }

  const cookieStore = await cookies();
  cookieStore.set(
    SESSION_MODE_COOKIE,
    "",
    buildClearedSessionModeCookieOptions()
  );

  redirect("/login");
}
