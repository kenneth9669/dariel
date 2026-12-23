import type { HTMLAttributes, ReactNode } from "react";

export type BadgeVariant =
  | "neutral"
  | "success"
  | "warning"
  | "danger"
  | "info"
  | "accent";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  dot?: boolean;
  children: ReactNode;
}

const BADGE_VARIANTS: Record<BadgeVariant, string> = {
  neutral:
    "bg-slate-100 text-slate-700 ring-slate-200/90 dark:bg-slate-800/90 dark:text-slate-300 dark:ring-slate-700",
  success:
    "bg-emerald-50 text-emerald-800 ring-emerald-200/90 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800/70",
  warning:
    "bg-amber-50 text-amber-800 ring-amber-200/90 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800/70",
  danger:
    "bg-rose-50 text-rose-800 ring-rose-200/90 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-800/70",
  info:
    "bg-sky-50 text-sky-800 ring-sky-200/90 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-800/70",
  accent:
    "bg-indigo-50 text-indigo-800 ring-indigo-200/90 dark:bg-indigo-950/60 dark:text-indigo-300 dark:ring-indigo-800/70",
};

const DOT_VARIANTS: Record<BadgeVariant, string> = {
  neutral: "bg-slate-400 dark:bg-slate-400",
  success: "bg-emerald-500 dark:bg-emerald-400",
  warning: "bg-amber-500 dark:bg-amber-400",
  danger: "bg-rose-500 dark:bg-rose-400",
  info: "bg-sky-500 dark:bg-sky-400",
  accent: "bg-indigo-500 dark:bg-indigo-400",
};

export function Badge({
  variant = "neutral",
  dot = false,
  className = "",
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={[
        "inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-semibold tracking-tight ring-1 ring-inset whitespace-nowrap",
        BADGE_VARIANTS[variant],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...props}
    >
      {dot ? (
        <span
          aria-hidden="true"
          className={["h-1.5 w-1.5 shrink-0 rounded-full", DOT_VARIANTS[variant]].join(
            " "
          )}
        />
      ) : null}
      {children}
    </span>
  );
}
