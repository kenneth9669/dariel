"use client";

import { useActionState, useState } from "react";
import { signInAction, type AuthActionState } from "@/actions/auth";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export interface LoginFormProps {
  isSupabaseConfigured: boolean;
  nextPath?: string;
  urlErrorCode?: string;
}

const INITIAL_STATE: AuthActionState = {
  error: null,
};

function mapUrlErrorToMessage(code?: string): string | null {
  if (!code) {
    return null;
  }
  switch (code) {
    case "not_authorized":
      return "Your account is not authorized as a VAPESTOCK administrator. Register your user UUID in public.admin_profiles.";
    case "migration_pending":
      return "Database foundation migration (0001_foundation_auth_and_settings.sql) has not been executed in Supabase yet.";
    case "auth_callback_failed":
      return "Authentication callback could not be verified. Please sign in directly.";
    default:
      return "Please sign in to continue.";
  }
}

export function LoginForm({
  isSupabaseConfigured,
  nextPath = "/",
  urlErrorCode,
}: LoginFormProps) {
  const [state, formAction, isPending] = useActionState(
    signInAction,
    INITIAL_STATE
  );
  const [rememberMe, setRememberMe] = useState(true);

  const activeError = state.error ?? mapUrlErrorToMessage(urlErrorCode);
  const isDisabled = !isSupabaseConfigured || isPending;

  return (
    <form action={formAction} className="space-y-3.5" noValidate>
      <input type="hidden" name="next" value={nextPath} />

      {activeError ? (
        <Alert variant="error" title="Sign-in blocked">
          {activeError}
        </Alert>
      ) : null}

      <Input
        name="email"
        type="email"
        label="Administrator Email"
        placeholder="admin@example.com"
        autoComplete="email"
        inputMode="email"
        required
        disabled={isDisabled}
      />

      <Input
        name="password"
        type="password"
        label="Password"
        placeholder="••••••••"
        autoComplete="current-password"
        required
        disabled={isDisabled}
      />

      <div className="flex items-center justify-between rounded-lg border border-slate-200/70 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/50">
        <label
          htmlFor="remember-me"
          className={[
            "inline-flex items-center gap-2 text-xs select-none",
            isDisabled
              ? "cursor-not-allowed text-slate-400 dark:text-slate-500"
              : "cursor-pointer text-slate-700 dark:text-slate-200",
          ].join(" ")}
        >
          <input
            id="remember-me"
            name="rememberMe"
            type="checkbox"
            value="true"
            checked={rememberMe}
            onChange={(event) => setRememberMe(event.target.checked)}
            disabled={isDisabled}
            className="h-3.5 w-3.5 rounded border-slate-300 accent-slate-900 focus:ring-2 focus:ring-slate-900/20 disabled:cursor-not-allowed dark:border-slate-700 dark:bg-slate-900 dark:accent-emerald-500 dark:focus:ring-emerald-400/25"
          />
          <span className="font-semibold">Remember me</span>
        </label>
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          {rememberMe ? "Persistent" : "Session only"}
        </span>
      </div>

      <Button
        type="submit"
        size="lg"
        fullWidth
        isLoading={isPending}
        disabled={!isSupabaseConfigured}
      >
        {isPending ? "Verifying Administrator..." : "Sign In"}
      </Button>
    </form>
  );
}
