"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="flex min-h-screen items-center justify-center bg-slate-950 p-4 font-sans text-slate-100">
        <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 text-center">
          <h1 className="text-lg font-semibold">Critical Application Error</h1>
          <p className="mt-2 text-sm text-slate-400">
            {error.message || "Unable to render the application shell."}
          </p>
          <button
            type="button"
            onClick={reset}
            className="mt-5 w-full rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400"
          >
            Reload VAPESTOCK
          </button>
        </div>
      </body>
    </html>
  );
}
