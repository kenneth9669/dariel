"use client";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { AlertTriangleIcon } from "@/components/ui/icons";

export default function AppRouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <Card className="mx-auto my-6 max-w-md p-5 text-center">
      <div className="mx-auto mb-2.5 flex h-9 w-9 items-center justify-center rounded-lg border border-rose-200/80 bg-rose-50 text-rose-600 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-400">
        <AlertTriangleIcon className="h-4 w-4" />
      </div>
      <h2 className="text-sm font-bold tracking-tight">
        Unable to load this view
      </h2>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        {error.message || "A temporary issue occurred while fetching data."}
      </p>
      <div className="mt-3.5 flex justify-center">
        <Button onClick={reset} size="md">
          Try Again
        </Button>
      </div>
    </Card>
  );
}
