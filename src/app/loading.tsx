import { Skeleton } from "@/components/ui/skeleton";

export default function RootLoading() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-3 px-4 py-10">
      <Skeleton className="h-8 w-28" />
      <Skeleton className="h-60 w-full rounded-xl" />
    </div>
  );
}
