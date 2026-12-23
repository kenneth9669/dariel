export interface SupabasePublicEnv {
  url: string;
  anonKey: string;
}

export interface EnvValidationStatus {
  isConfigured: boolean;
  env: SupabasePublicEnv | null;
  missingVars: string[];
  securityError: string | null;
}

const PLACEHOLDER_URL = "https://your-project-ref.supabase.co";
const PLACEHOLDER_KEY = "your-supabase-anon-or-publishable-key";

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Guardrail: Ensures no `NEXT_PUBLIC_*` environment variable accidentally
 * exposes a Supabase `service_role` credential to the client bundle.
 */
function detectClientServiceRoleExposure(): string | null {
  if (typeof process === "undefined" || !process.env) {
    return null;
  }

  for (const key of Object.keys(process.env)) {
    if (
      key.startsWith("NEXT_PUBLIC_") &&
      key.toUpperCase().includes("SERVICE_ROLE") &&
      Boolean(process.env[key]?.trim())
    ) {
      return `Security violation: "${key}" must never be exposed as a NEXT_PUBLIC_ variable. Remove it immediately.`;
    }
  }

  return null;
}

/**
 * Safely inspects Supabase environment configuration without crashing builds
 * when `.env.local` has not yet been populated.
 */
export function getSupabaseEnvStatus(): EnvValidationStatus {
  const securityError = detectClientServiceRoleExposure();
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const rawAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? "";

  const missingVars: string[] = [];

  if (!rawUrl || rawUrl === PLACEHOLDER_URL || !isValidHttpUrl(rawUrl)) {
    missingVars.push("NEXT_PUBLIC_SUPABASE_URL");
  }

  if (!rawAnonKey || rawAnonKey === PLACEHOLDER_KEY) {
    missingVars.push("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  }

  if (securityError || missingVars.length > 0) {
    return {
      isConfigured: false,
      env: null,
      missingVars,
      securityError,
    };
  }

  return {
    isConfigured: true,
    env: {
      url: rawUrl,
      anonKey: rawAnonKey,
    },
    missingVars: [],
    securityError: null,
  };
}

/**
 * Returns validated public Supabase credentials or throws a descriptive error.
 */
export function requireSupabasePublicEnv(): SupabasePublicEnv {
  const status = getSupabaseEnvStatus();

  if (status.securityError) {
    throw new Error(status.securityError);
  }

  if (!status.isConfigured || !status.env) {
    throw new Error(
      `Supabase environment is not configured. Missing or placeholder values for: ${status.missingVars.join(", ")}. Copy .env.example to .env.local and provide your Supabase Free project credentials.`
    );
  }

  return status.env;
}
