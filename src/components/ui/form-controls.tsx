import type {
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from "react";

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}

export function Select({
  label,
  hint,
  error,
  id,
  className = "",
  children,
  ...props
}: SelectProps) {
  const selectId = id ?? props.name ?? label.toLowerCase().replace(/\s+/g, "-");

  return (
    <div className="space-y-1">
      <label
        htmlFor={selectId}
        className="block text-xs font-semibold tracking-tight text-slate-700 dark:text-slate-300"
      >
        {label}
      </label>
      <select
        id={selectId}
        aria-invalid={Boolean(error)}
        className={[
          "block min-h-10 w-full rounded-lg border px-3 py-2 text-base sm:text-[13px]",
          "bg-white text-slate-900 shadow-2xs dark:bg-slate-950/70 dark:text-slate-100",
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
      >
        {children}
      </select>
      {error ? (
        <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export interface TextareaProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  hint?: string;
  error?: string;
}

export function Textarea({
  label,
  hint,
  error,
  id,
  rows = 2,
  className = "",
  ...props
}: TextareaProps) {
  const textareaId =
    id ?? props.name ?? label.toLowerCase().replace(/\s+/g, "-");

  return (
    <div className="space-y-1">
      <label
        htmlFor={textareaId}
        className="block text-xs font-semibold tracking-tight text-slate-700 dark:text-slate-300"
      >
        {label}
      </label>
      <textarea
        id={textareaId}
        rows={rows}
        aria-invalid={Boolean(error)}
        className={[
          "block w-full rounded-lg border px-3 py-2 text-base sm:text-[13px]",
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
        <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
