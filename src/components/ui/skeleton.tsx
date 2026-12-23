export interface SkeletonProps {
  className?: string;
}

export function Skeleton({ className = "h-5 w-full" }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={[
        "animate-pulse rounded-lg bg-slate-200/80 dark:bg-slate-800/90",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    />
  );
}
