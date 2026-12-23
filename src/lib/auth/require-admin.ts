import type { User } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { getSupabaseEnvStatus } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { AdminProfile, AppSettings } from "@/types/database";

export interface AuthenticatedAdminContext {
  user: User;
  profile: AdminProfile;
  settings: AppSettings;
}

const DEFAULT_SETTINGS: AppSettings = {
  singleton_key: true,
  business_name: "VAPESTOCK",
  currency_code: "PHP",
  timezone: "Asia/Manila",
  default_low_stock_threshold: 5,
  updated_at: new Date(0).toISOString(),
};

/**
 * Verifies the active Supabase Auth user AND checks single-admin authorization
 * via `public.is_admin()` + `public.admin_profiles` in parallel with `app_settings`.
 */
export async function requireAuthenticatedAdmin(): Promise<AuthenticatedAdminContext> {
  const envStatus = getSupabaseEnvStatus();

  if (!envStatus.isConfigured) {
    redirect("/login");
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    redirect("/login");
  }

  const [adminCheck, profileResult, settingsResult] = await Promise.all([
    supabase.rpc("is_admin"),
    supabase
      .from("admin_profiles")
      .select("user_id, display_name, created_at")
      .eq("user_id", user.id)
      .maybeSingle(),
    supabase
      .from("app_settings")
      .select(
        "singleton_key, business_name, currency_code, timezone, default_low_stock_threshold, updated_at"
      )
      .eq("singleton_key", true)
      .maybeSingle(),
  ]);

  if (adminCheck.error) {
    await supabase.auth.signOut();
    redirect("/login?error=migration_pending");
  }

  if (!adminCheck.data) {
    await supabase.auth.signOut();
    redirect("/login?error=not_authorized");
  }

  const profile: AdminProfile = profileResult.data ?? {
    user_id: user.id,
    display_name: "Administrator",
    created_at: user.created_at,
  };

  const settings: AppSettings = settingsResult.data ?? DEFAULT_SETTINGS;

  return {
    user,
    profile,
    settings,
  };
}
