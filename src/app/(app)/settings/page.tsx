import type { Metadata } from "next";
import { signOutAction } from "@/actions/auth";
import { ThemeToggle } from "@/components/settings/theme-toggle";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { LogOutIcon, ShieldCheckIcon } from "@/components/ui/icons";
import { requireAuthenticatedAdmin } from "@/lib/auth/require-admin";
import { formatBusinessDateTime } from "@/lib/format";

export const metadata: Metadata = {
  title: "Settings & Security",
};

export default async function SettingsFoundationPage() {
  const { user, profile, settings } = await requireAuthenticatedAdmin();

  return (
    <div className="space-y-3.5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold tracking-[0.05em] text-slate-500 uppercase dark:text-slate-400">
            Console Governance
          </p>
          <h1 className="mt-0.5 text-lg font-bold tracking-tight sm:text-xl">
            Settings &amp; Security
          </h1>
        </div>
        <Badge variant="success" dot>
          Single-Admin RLS Active
        </Badge>
      </div>

      {/* Asymmetric Bento Settings Grid */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        {/* Compact Appearance Toggle Strip (12 cols) */}
        <Card className="lg:col-span-12">
          <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-bold tracking-tight">Appearance</h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Light theme is used by default on every device. Your choice is
                saved locally in this browser.
              </p>
            </div>
            <ThemeToggle />
          </CardContent>
        </Card>

        {/* Administrator Session Tile (5 cols) */}
        <Card className="lg:col-span-5">
          <CardHeader>
            <div>
              <h2 className="text-sm font-bold tracking-tight">
                Administrator Session
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Whitelisted in <code className="font-mono">admin_profiles</code>
              </p>
            </div>
            <Badge variant="success" dot>
              Verified
            </Badge>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="bento-inset space-y-2 p-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-500 dark:text-slate-400">
                  Display Name
                </span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {profile.display_name}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-500 dark:text-slate-400">Email</span>
                <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                  {user.email}
                </span>
              </div>
              <div className="border-t border-slate-200/70 pt-2 dark:border-slate-800">
                <span className="block text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                  Auth User UUID
                </span>
                <span className="mt-0.5 block truncate font-mono text-[11px] text-slate-600 dark:text-slate-300">
                  {user.id}
                </span>
              </div>
            </div>

            <form action={signOutAction}>
              <Button type="submit" variant="outline" fullWidth>
                <LogOutIcon className="h-3.5 w-3.5" />
                Sign Out of Current Session
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Operational Defaults Tile (7 cols) */}
        <Card className="lg:col-span-7">
          <CardHeader>
            <div>
              <h2 className="text-sm font-bold tracking-tight">
                Operational Configuration
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Singleton parameters from{" "}
                <code className="font-mono">public.app_settings</code>
              </p>
            </div>
            <Badge variant="neutral">Editable in M7</Badge>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="bento-inset p-3">
                <span className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                  Business Name
                </span>
                <p className="mt-1 text-sm font-bold tracking-tight">
                  {settings.business_name}
                </p>
              </div>
              <div className="bento-inset p-3">
                <span className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                  Reporting Currency
                </span>
                <p className="mt-1 font-mono text-sm font-bold">
                  {settings.currency_code}
                </p>
              </div>
              <div className="bento-inset p-3">
                <span className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                  Business Timezone
                </span>
                <p className="mt-1 text-sm font-bold tracking-tight">
                  {settings.timezone}
                </p>
              </div>
              <div className="bento-inset p-3">
                <span className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                  Default Low-Stock Floor
                </span>
                <p className="mt-1 font-mono text-sm font-bold tabular-nums">
                  {settings.default_low_stock_threshold} units
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>Configuration last synced</span>
              <span className="font-mono">
                {formatBusinessDateTime(settings.updated_at, settings.timezone)}
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Security & Free-Tier Posture Strip (12 cols) */}
        <Card className="lg:col-span-12">
          <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="flex items-start gap-2.5">
              <ShieldCheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div className="text-xs">
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  Row Level Security Enforced
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  All tables verify <code className="font-mono">is_admin()</code>{" "}
                  and ledger mutations run strictly inside atomic RPCs.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <ShieldCheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div className="text-xs">
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  Zero Service-Role Exposure
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Only public publishable/anon credentials and SSR session
                  cookies are used.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <ShieldCheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div className="text-xs">
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  Free-Tier Resource Discipline
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  Bounded queries, zero Storage/Realtime overhead, and Vercel
                  Hobby SSR compatibility.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
