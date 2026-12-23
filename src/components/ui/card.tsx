import type { HTMLAttributes, ReactNode } from "react";
import { Badge } from "@/components/ui/badge";

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

export function Card({ className = "", children, ...props }: CardProps) {
  return (
    <div
      className={[
        "rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]",
        "dark:border-slate-800/90 dark:bg-slate-900 dark:shadow-none",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({ className = "", children, ...props }: CardProps) {
  return (
    <div
      className={[
        "flex items-center justify-between gap-3 border-b border-slate-100 px-3.5 py-3 sm:px-4 dark:border-slate-800/80",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardContent({ className = "", children, ...props }: CardProps) {
  return (
    <div
      className={["p-3.5 sm:p-4", className].filter(Boolean).join(" ")}
      {...props}
    >
      {children}
    </div>
  );
}

export interface StatCardProps {
  label: string;
  value: string;
  helperText?: string;
  metricKind?: "actual" | "estimated";
  accentTone?: "default" | "emerald" | "amber" | "rose";
  footerSlot?: ReactNode;
}

const ACCENT_VALUE_CLASSES: Record<
  NonNullable<StatCardProps["accentTone"]>,
  string
> = {
  default: "text-slate-900 dark:text-slate-50",
  emerald: "text-emerald-700 dark:text-emerald-400",
  amber: "text-amber-700 dark:text-amber-400",
  rose: "text-rose-700 dark:text-rose-400",
};

export function StatCard({
  label,
  value,
  helperText,
  metricKind,
  accentTone = "default",
  footerSlot,
}: StatCardProps) {
  return (
    <Card className="flex flex-col justify-between p-3.5 sm:p-4">
      <div>
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] font-semibold tracking-[0.05em] text-slate-500 uppercase dark:text-slate-400">
            {label}
          </p>
          {metricKind === "estimated" ? (
            <Badge variant="warning" dot={false}>
              Est.
            </Badge>
          ) : metricKind === "actual" ? (
            <Badge variant="neutral" dot={false}>
              Actual
            </Badge>
          ) : null}
        </div>
        <p
          className={[
            "mt-1.5 text-xl font-bold tracking-tight tabular-nums sm:text-2xl",
            ACCENT_VALUE_CLASSES[accentTone],
          ].join(" ")}
        >
          {value}
        </p>
      </div>

      {footerSlot ? (
        <div className="mt-2.5 border-t border-slate-100 pt-2 dark:border-slate-800/80">
          {footerSlot}
        </div>
      ) : helperText ? (
        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
          {helperText}
        </p>
      ) : null}
    </Card>
  );
}
