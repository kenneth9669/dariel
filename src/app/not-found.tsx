import Link from "next/link";
import { Card } from "@/components/ui/card";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-10">
      <Card className="w-full max-w-sm p-5 text-center">
        <p className="text-[11px] font-semibold tracking-[0.06em] text-slate-400 uppercase">
          404 · Not Found
        </p>
        <h1 className="mt-1 text-base font-bold tracking-tight">
          Route does not exist
        </h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          The page you requested is not available in VAPESTOCK.
        </p>
        <Link
          href="/"
          className="mt-4 inline-flex min-h-10 w-full items-center justify-center rounded-lg bg-slate-900 px-4 py-2 text-[13px] font-semibold text-white hover:bg-slate-800 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
        >
          Return to Overview
        </Link>
      </Card>
    </div>
  );
}
