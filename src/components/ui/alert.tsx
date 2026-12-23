import type { ReactNode } from "react";

export type AlertVariant = "info" | "success" | "warning" | "error";

export interface AlertProps {
  variant?: AlertVariant;
  title?: string;
  children: ReactNode;
  className?: string;
}

const ALERT_STYLES: Record<AlertVariant, string> = {
  info: "border-sky-200/90 bg-sky-50/70 text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/35 dark:text-sky-200",
  success:
    "border-emerald-200/90 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-emerald-200",
  warning:
    "border-amber-200/90 bg-amber-50/70 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/35 dark:text-amber-200",
  error:
    "border-rose-200/90 bg-rose-50/70 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/35 dark:text-rose-200",
};

export function Alert({
  variant = "info",
  title,
  children,
  className = "",
}: AlertProps) {
  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      className={[
        "rounded-xl border px-3.5 py-2.5 text-[13px]",
        ALERT_STYLES[variant],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {title ? (
        <p className="mb-0.5 text-xs font-semibold tracking-tight">{title}</p>
      ) : null}
      <div className="leading-relaxed opacity-95">{children}</div>
    </div>
  );
}
