"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { signOutAction } from "@/actions/auth";
import {
  MOBILE_BAR_NAV_ITEMS,
  PLANNED_MODULE_ITEMS,
  PRIMARY_NAV_ITEMS,
} from "@/components/layout/nav-config";
import { Badge } from "@/components/ui/badge";
import {
  CloseIcon,
  LogOutIcon,
  MenuIcon,
  SettingsIcon,
  ShieldCheckIcon,
  VapeLogoIcon,
} from "@/components/ui/icons";

export interface AppShellProps {
  businessName: string;
  adminName: string;
  adminEmail: string;
  currencyCode: string;
  children: ReactNode;
}

export function AppShell({
  businessName,
  adminName: _adminName,
  adminEmail: _adminEmail,
  currencyCode: _currencyCode,
  children,
}: AppShellProps) {
  void _adminName;
  void _adminEmail;
  void _currencyCode;
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [roadmapExpanded, setRoadmapExpanded] = useState(false);

  function isActiveRoute(href: string): boolean {
    if (href === "/") {
      return pathname === "/";
    }
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  return (
    <div className="min-h-dvh bg-slate-100/70 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Compact Desktop Sidebar (w-56) */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-56 flex-col border-r border-slate-200/90 bg-white lg:flex dark:border-slate-800/90 dark:bg-slate-900">
        <div className="bg-slate-900 dark:bg-slate-950/90">
          <div className="flex h-13.5 items-center justify-between px-3.5">
            <Link
              href="/"
              className="group flex min-w-0 items-center gap-2.5 focus:outline-none"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-emerald-500/40 bg-slate-950 text-emerald-400 shadow-[0_0_12px_-2px_rgba(16,185,129,0.35)] ring-1 ring-emerald-500/15 transition-all group-hover:border-emerald-400/60 group-hover:shadow-[0_0_14px_-1px_rgba(16,185,129,0.45)]">
                <VapeLogoIcon className="h-4.5 w-4.5" />
              </span>
              <div className="min-w-0 leading-none">
                <p className="truncate text-[13.5px] font-extrabold tracking-[0.04em]">
                  {businessName.toUpperCase() === "VAPESTOCK" ? (
                    <>
                      <span className="text-white">VAPE</span>
                      <span className="text-emerald-400">STOCK</span>
                    </>
                  ) : (
                    <span className="text-white">{businessName}</span>
                  )}
                </p>
                <p className="mt-1 truncate text-[9.5px] font-medium tracking-[0.14em] text-slate-400 uppercase">
                  Management Console
                </p>
              </div>
            </Link>
          </div>
          <div
            aria-hidden="true"
            className="h-px w-full bg-gradient-to-r from-emerald-500/70 via-emerald-400/35 to-transparent"
          />
        </div>

        <nav
          aria-label="Primary navigation"
          className="flex-1 space-y-4 overflow-y-auto px-2.5 py-3"
        >
          <div className="space-y-0.5">
            <p className="px-2.5 pb-1 text-[10px] font-semibold tracking-[0.07em] text-slate-400 uppercase">
              Workspace
            </p>
            {PRIMARY_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = isActiveRoute(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={[
                    "flex min-h-9 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition-colors",
                    active
                      ? "bg-slate-900 text-white shadow-2xs dark:bg-emerald-500 dark:text-slate-950 dark:font-semibold"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-slate-100",
                  ].join(" ")}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </div>

          <div className="border-t border-slate-100 pt-3 dark:border-slate-800/80">
            <button
              type="button"
              onClick={() => setRoadmapExpanded((prev) => !prev)}
              aria-expanded={roadmapExpanded}
              className="flex w-full cursor-pointer items-center justify-between rounded-lg px-2.5 py-1 text-[10px] font-semibold tracking-[0.07em] text-slate-400 uppercase hover:text-slate-600 dark:hover:text-slate-300"
            >
              <span>Roadmap ({PLANNED_MODULE_ITEMS.length})</span>
              <span className="font-mono text-[10px]">
                {roadmapExpanded ? "−" : "+"}
              </span>
            </button>

            {roadmapExpanded ? (
              <div className="mt-1 space-y-0.5">
                {PLANNED_MODULE_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.href}
                      aria-disabled="true"
                      className="flex min-h-8 items-center justify-between rounded-lg px-2.5 py-1 text-xs text-slate-400 select-none dark:text-slate-500"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.milestoneTag ? (
                        <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                          {item.milestoneTag}
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        </nav>

        <div className="border-t border-slate-200/80 p-3 dark:border-slate-800/80">
          <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/90 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-400">
                <ShieldCheckIcon className="h-4 w-4" />
              </div>
              <div className="min-w-0 leading-tight">
                <p className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                  Administrator
                </p>
                <p className="truncate text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                  System Admin
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 pt-0.5">
              <Link
                href="/settings"
                title="Settings & Security"
                className="inline-flex h-7.5 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <SettingsIcon className="h-3.5 w-3.5" />
                <span>Settings</span>
              </Link>
              <form action={signOutAction}>
                <button
                  type="submit"
                  title="Sign Out"
                  aria-label="Sign Out"
                  className="inline-flex h-7.5 w-full cursor-pointer items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-rose-900/60 dark:hover:bg-rose-950/40 dark:hover:text-rose-300"
                >
                  <LogOutIcon className="h-3.5 w-3.5" />
                  <span>Logout</span>
                </button>
              </form>
            </div>
          </div>
        </div>
      </aside>

      {/* Compact Mobile Top Header */}
      <header className="sticky top-0 z-20 bg-slate-900/95 backdrop-blur-xs lg:hidden dark:bg-slate-950/95">
        <div className="flex h-12 items-center justify-between px-3.5">
          <Link href="/" className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-xl border border-emerald-500/40 bg-slate-950 text-emerald-400 shadow-[0_0_10px_-2px_rgba(16,185,129,0.35)] ring-1 ring-emerald-500/15">
              <VapeLogoIcon className="h-4 w-4" />
            </span>
            <div className="min-w-0 leading-none">
              <p className="truncate text-[13px] font-extrabold tracking-[0.04em]">
                {businessName.toUpperCase() === "VAPESTOCK" ? (
                  <>
                    <span className="text-white">VAPE</span>
                    <span className="text-emerald-400">STOCK</span>
                  </>
                ) : (
                  <span className="text-white">{businessName}</span>
                )}
              </p>
              <p className="mt-0.5 truncate text-[8.5px] font-medium tracking-[0.14em] text-slate-400 uppercase">
                Management Console
              </p>
            </div>
          </Link>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation menu"
            className="inline-flex h-8.5 w-8.5 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-800/80 text-slate-200 active:bg-slate-700"
          >
            <MenuIcon className="h-4 w-4" />
          </button>
        </div>
        <div
          aria-hidden="true"
          className="h-px w-full bg-gradient-to-r from-emerald-500/70 via-emerald-400/35 to-transparent"
        />
      </header>

      {/* Mobile Navigation Drawer */}
      {drawerOpen ? (
        <div
          className="fixed inset-0 z-40 lg:hidden"
          role="dialog"
          aria-modal="true"
        >
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={() => setDrawerOpen(false)}
          />
          <div className="fixed inset-y-0 right-0 flex w-72 max-w-[84vw] flex-col border-l border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex h-12 items-center justify-between border-b border-slate-200/80 px-4 dark:border-slate-800">
              <p className="text-xs font-bold tracking-wide uppercase text-slate-700 dark:text-slate-200">
                Workspace Menu
              </p>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close navigation menu"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-3">
              <div className="space-y-0.5">
                <p className="px-2.5 pb-1 text-[10px] font-semibold tracking-[0.07em] text-slate-400 uppercase">
                  Active Modules
                </p>
                {PRIMARY_NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = isActiveRoute(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setDrawerOpen(false)}
                      className={[
                        "flex min-h-10 items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium",
                        active
                          ? "bg-slate-900 text-white dark:bg-emerald-500 dark:text-slate-950 dark:font-semibold"
                          : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800",
                      ].join(" ")}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </div>

              <div className="space-y-0.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                <p className="px-2.5 pb-1 text-[10px] font-semibold tracking-[0.07em] text-slate-400 uppercase">
                  Scheduled Roadmap
                </p>
                {PLANNED_MODULE_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.href}
                      className="flex min-h-9 items-center justify-between rounded-lg px-2.5 py-1.5 text-xs text-slate-400 dark:text-slate-500"
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span>{item.label}</span>
                      </span>
                      {item.milestoneTag ? (
                        <Badge variant="neutral">{item.milestoneTag}</Badge>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-slate-200/80 p-3 dark:border-slate-800">
              <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/90 p-2.5 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-400">
                    <ShieldCheckIcon className="h-4.5 w-4.5" />
                  </div>
                  <div className="min-w-0 leading-tight">
                    <p className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                      Administrator
                    </p>
                    <p className="truncate text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                      System Admin
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <Link
                    href="/settings"
                    onClick={() => setDrawerOpen(false)}
                    className="flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <SettingsIcon className="h-3.5 w-3.5" />
                    <span>Settings</span>
                  </Link>
                  <form action={signOutAction}>
                    <button
                      type="submit"
                      className="flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-rose-900/60 dark:hover:bg-rose-950/40 dark:hover:text-rose-300"
                    >
                      <LogOutIcon className="h-3.5 w-3.5" />
                      <span>Logout</span>
                    </button>
                  </form>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Main Content Area */}
      <div className="lg:pl-56">
        <main className="mx-auto max-w-7xl px-3.5 pt-3.5 pb-22 sm:px-5 lg:px-7 lg:py-5">
          {children}
        </main>
      </div>

      {/* Compact Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile quick navigation"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200/90 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xs lg:hidden dark:border-slate-800/90 dark:bg-slate-900/95"
      >
        <div className="grid grid-cols-5 gap-0.5 px-1.5 py-1">
          {MOBILE_BAR_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = isActiveRoute(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={[
                  "flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-[10px] font-semibold transition-colors",
                  active
                    ? "bg-slate-900/6 text-slate-900 dark:bg-emerald-500/12 dark:text-emerald-400"
                    : "text-slate-500 active:bg-slate-100 dark:text-slate-400 dark:active:bg-slate-800",
                ].join(" ")}
              >
                <Icon className="h-4.5 w-4.5" />
                <span className="truncate">{item.shortLabel ?? item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className={[
              "flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-[10px] font-semibold transition-colors",
              isActiveRoute("/settings")
                ? "bg-slate-900/6 text-slate-900 dark:bg-emerald-500/12 dark:text-emerald-400"
                : "text-slate-500 active:bg-slate-100 dark:text-slate-400 dark:active:bg-slate-800",
            ].join(" ")}
          >
            <MenuIcon className="h-4.5 w-4.5" />
            <span>More</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
