import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/login-form";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { BrandLogo } from "@/components/ui/brand-logo";
import { Card } from "@/components/ui/card";
import { ShieldCheckIcon } from "@/components/ui/icons";
import { getSupabaseEnvStatus } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Administrator Sign In",
};

export const dynamic = "force-dynamic";

interface LoginPageProps {
  searchParams: Promise<{
    next?: string;
    error?: string;
  }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const envStatus = getSupabaseEnvStatus();

  const safeNext =
    params.next && params.next.startsWith("/") && !params.next.startsWith("//")
      ? params.next
      : "/";

  if (envStatus.isConfigured && !params.error) {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      const { data: isAdmin } = await supabase.rpc("is_admin");
      if (isAdmin) {
        redirect(safeNext);
      }
    }
  }

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm space-y-4">
        <Card className="overflow-hidden">
          <div className="bg-slate-900 dark:bg-slate-950/90">
            <div className="flex items-center justify-between gap-2 px-5 py-4">
              <BrandLogo />

              <Badge
                variant={envStatus.isConfigured ? "success" : "warning"}
                dot
              >
                {envStatus.isConfigured ? "Ready" : "Setup"}
              </Badge>
            </div>
            <div
              aria-hidden="true"
              className="h-px w-full bg-gradient-to-r from-emerald-500/70 via-emerald-400/35 to-transparent"
            />
          </div>

          <div className="space-y-4 p-5">
            {envStatus.securityError ? (
              <Alert variant="error" title="Credential Security Violation">
                {envStatus.securityError}
              </Alert>
            ) : !envStatus.isConfigured ? (
              <Alert variant="warning" title="Supabase Connection Required">
                <p>
                  Copy <code className="font-mono text-[11px]">.env.example</code>{" "}
                  to <code className="font-mono text-[11px]">.env.local</code>{" "}
                  and set{" "}
                  <code className="font-mono text-[11px]">
                    {envStatus.missingVars.join(" & ")}
                  </code>
                  .
                </p>
              </Alert>
            ) : null}

            <LoginForm
              isSupabaseConfigured={envStatus.isConfigured}
              nextPath={safeNext}
              urlErrorCode={params.error}
            />
          </div>

          <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/50 px-5 py-2.5 text-[11px] text-slate-500 dark:border-slate-800/80 dark:bg-slate-950/30 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <ShieldCheckIcon className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              Single-Admin RLS
            </span>
            <span>Signups Disabled</span>
          </div>
        </Card>
      </div>
    </main>
  );
}
