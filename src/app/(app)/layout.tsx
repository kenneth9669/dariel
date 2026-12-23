import type { ReactNode } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { requireAuthenticatedAdmin } from "@/lib/auth/require-admin";

export const dynamic = "force-dynamic";

export default async function ProtectedAppLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { user, profile, settings } = await requireAuthenticatedAdmin();

  return (
    <AppShell
      businessName={settings.business_name}
      adminName={profile.display_name}
      adminEmail={user.email ?? "Administrator"}
      currencyCode={settings.currency_code}
    >
      {children}
    </AppShell>
  );
}
