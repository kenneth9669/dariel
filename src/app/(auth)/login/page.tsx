import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/login-form";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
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
          <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-4 dark:border-slate-800/80 dark:bg-slate-950/40">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-xs font-extrabold tracking-wider text-white dark:bg-emerald-500 dark:text-slate-950">
                  VS
                </span>
                <div>
                  <h1 className="text-sm font-bold tracking-tight">
                    VAPESTOCK
                  </h1>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Inventory &amp; Financial Console
                  </p>
                </div>
              </div>

              <Badge
                variant={envStatus.isConfigured ? "success" : "warning"}
                dot
              >
                {envStatus.isConfigured ? "Ready" : "Setup"}
              </Badge>
            </div>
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
