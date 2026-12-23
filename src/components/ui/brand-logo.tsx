import { VapeLogoIcon } from "@/components/ui/icons";

export interface BrandLogoProps {
  businessName?: string;
  subtitle?: string;
  size?: "md" | "sm";
}

export function BrandLogo({
  businessName = "VAPESTOCK",
  subtitle = "Management Console",
  size = "md",
}: BrandLogoProps) {
  const isSmall = size === "sm";

  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <span
        className={[
          "flex shrink-0 items-center justify-center rounded-xl border border-emerald-500/40 bg-slate-950 text-emerald-400 ring-1 ring-emerald-500/15 transition-all",
          isSmall
            ? "h-7.5 w-7.5 shadow-[0_0_10px_-2px_rgba(16,185,129,0.35)]"
            : "h-8 w-8 shadow-[0_0_12px_-2px_rgba(16,185,129,0.35)] group-hover:border-emerald-400/60 group-hover:shadow-[0_0_14px_-1px_rgba(16,185,129,0.45)]",
        ].join(" ")}
      >
        <VapeLogoIcon className={isSmall ? "h-4 w-4" : "h-4.5 w-4.5"} />
      </span>

      <div className="min-w-0 leading-none">
        <p
          className={[
            "truncate font-extrabold tracking-[0.04em]",
            isSmall ? "text-[13px]" : "text-[13.5px]",
          ].join(" ")}
        >
          {businessName.toUpperCase() === "VAPESTOCK" ? (
            <>
              <span className="text-white">VAPE</span>
              <span className="text-emerald-400">STOCK</span>
            </>
          ) : (
            <span className="text-white">{businessName}</span>
          )}
        </p>
        <p
          className={[
            "truncate font-medium tracking-[0.14em] text-slate-400 uppercase",
            isSmall ? "mt-0.5 text-[8.5px]" : "mt-1 text-[9.5px]",
          ].join(" ")}
        >
          {subtitle}
        </p>
      </div>
    </div>
  );
}
