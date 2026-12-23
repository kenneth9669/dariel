import { forwardRef, type InputHTMLAttributes } from "react";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
  error?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, id, className = "", ...props },
  ref
) {
  const inputId = id ?? props.name ?? label.toLowerCase().replace(/\s+/g, "-");

  return (
    <div className="space-y-1">
      <label
        htmlFor={inputId}
        className="block text-xs font-semibold tracking-tight text-slate-700 dark:text-slate-300"
      >
        {label}
      </label>
      <input
        ref={ref}
        id={inputId}
        aria-invalid={Boolean(error)}
        aria-describedby={
          error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined
        }
        className={[
          "block min-h-10 w-full rounded-lg border px-3 py-2 text-base sm:text-[13px]",
          "bg-white text-slate-900 placeholder:text-slate-400 shadow-2xs",
          "dark:bg-slate-950/70 dark:text-slate-100 dark:placeholder:text-slate-500",
          "focus:outline-none focus:ring-2 focus:ring-offset-0",
          error
            ? "border-rose-500 focus:border-rose-500 focus:ring-rose-500/20"
            : "border-slate-200 focus:border-slate-900 focus:ring-slate-900/12 dark:border-slate-800 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20",
          "disabled:cursor-not-allowed disabled:bg-slate-100 disabled:opacity-65 dark:disabled:bg-slate-800/60",
          className,
        ]
          .filter(Boolean)
          .join(" ")}
        {...props}
      />
      {error ? (
        <p
          id={`${inputId}-error`}
          className="text-[11px] font-medium text-rose-600 dark:text-rose-400"
        >
          {error}
        </p>
      ) : hint ? (
        <p
          id={`${inputId}-hint`}
          className="text-[11px] text-slate-500 dark:text-slate-400"
        >
          {hint}
        </p>
      ) : null}
    </div>
  );
});
