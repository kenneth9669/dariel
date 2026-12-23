"use client";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AlertTriangleIcon } from "@/components/ui/icons";

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-10">
      <Card className="w-full max-w-sm p-5 text-center">
        <div className="mx-auto mb-2.5 flex h-10 w-10 items-center justify-center rounded-lg border border-rose-200/80 bg-rose-50 text-rose-600 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-400">
          <AlertTriangleIcon className="h-5 w-5" />
        </div>
        <h1 className="text-sm font-bold tracking-tight">
          Something interrupted VAPESTOCK
        </h1>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {error.message ||
            "An unexpected error occurred while processing your request."}
        </p>
        {error.digest ? (
          <p className="mt-1.5 font-mono text-[10px] text-slate-400">
            Ref: {error.digest}
          </p>
        ) : null}
        <div className="mt-4">
          <Button onClick={reset} fullWidth>
            Retry Operation
          </Button>
        </div>
      </Card>
    </div>
  );
}
