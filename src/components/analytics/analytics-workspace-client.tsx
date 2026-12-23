"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, StatCard } from "@/components/ui/card";
import {
  AnalyticsIcon,
  InventoryIcon,
  PeopleIcon,
} from "@/components/ui/icons";
import { getStockLossTypeMeta } from "@/lib/finance/calculations";
import { formatCurrency } from "@/lib/format";
import type {
  BusinessReportData,
  PeriodBucketRow,
} from "@/lib/reports/calculations";

export interface AnalyticsWorkspaceClientProps {
  report: BusinessReportData;
  currencyCode: string;
  timezone: string;
  filters: {
    from: string;
    to: string;
  };
  presets: {
    todayYmd: string;
    weekStartYmd: string;
    monthStartYmd: string;
    lastMonthStartYmd: string;
    lastMonthEndYmd: string;
  };
}

function RevenueProfitLineChart({
  rows,
  currencyCode,
}: {
  rows: PeriodBucketRow[];
  currencyCode: string;
}) {
  // Chart chronologically left -> right
  const series = [...rows].reverse();

  if (series.length === 0) {
    return (
      <div className="flex h-48 flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 px-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
        No sales or profit data in the selected date range.
      </div>
    );
  }

  const width = 640;
  const height = 220;
  const padLeft = 56;
  const padRight = 16;
  const padTop = 18;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  let maxVal = 0;
  let minVal = 0;
  for (const r of series) {
    if (r.revenue > maxVal) maxVal = r.revenue;
    if (r.grossProfit > maxVal) maxVal = r.grossProfit;
    if (r.grossProfit < minVal) minVal = r.grossProfit;
  }
  if (maxVal === minVal) {
    maxVal = minVal + 100;
  }
  const range = maxVal - minVal;

  const getX = (idx: number) =>
    series.length === 1
      ? padLeft + plotW / 2
      : padLeft + (idx / (series.length - 1)) * plotW;

  const getY = (val: number) =>
    padTop + plotH - ((val - minVal) / range) * plotH;

  const revPoints = series
    .map((r, i) => `${getX(i).toFixed(1)},${getY(r.revenue).toFixed(1)}`)
    .join(" ");
  const gpPoints = series
    .map((r, i) => `${getX(i).toFixed(1)},${getY(r.grossProfit).toFixed(1)}`)
    .join(" ");

  const firstX = getX(0).toFixed(1);
  const lastX = getX(series.length - 1).toFixed(1);
  const baseY = getY(Math.max(0, minVal)).toFixed(1);
  const revAreaPath = `M ${firstX},${baseY} L ${revPoints} L ${lastX},${baseY} Z`;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
    val: minVal + t * range,
    y: padTop + plotH - t * plotH,
  }));

  const labelStep = Math.max(1, Math.ceil(series.length / 6));

  return (
    <div className="w-full">
      <div className="mb-2 flex flex-wrap items-center gap-4 text-[11px] font-semibold">
        <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
          <span className="h-2 w-2 rounded-full bg-slate-900 dark:bg-slate-200" />
          Revenue
        </span>
        <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          Gross Profit
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-52 w-full overflow-visible"
        role="img"
        aria-label="Revenue and gross profit trend line chart"
      >
        {yTicks.map((tick, i) => (
          <g key={i}>
            <line
              x1={padLeft}
              x2={width - padRight}
              y1={tick.y}
              y2={tick.y}
              className="stroke-slate-200 dark:stroke-slate-800"
              strokeDasharray="3 3"
              strokeWidth={1}
            />
            <text
              x={padLeft - 8}
              y={tick.y + 3.5}
              textAnchor="end"
              className="fill-slate-400 font-mono text-[9.5px]"
            >
              {tick.val >= 1000
                ? `${(tick.val / 1000).toFixed(1)}k`
                : Math.round(tick.val)}
            </text>
          </g>
        ))}

        {/* Soft Revenue Area */}
        {series.length > 1 ? (
          <path
            d={revAreaPath}
            className="fill-slate-900/5 dark:fill-emerald-500/10"
          />
        ) : null}

        {/* Revenue Line */}
        <polyline
          fill="none"
          points={revPoints}
          className="stroke-slate-900 dark:stroke-slate-200"
          strokeWidth={2.25}
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* Gross Profit Line */}
        <polyline
          fill="none"
          points={gpPoints}
          className="stroke-emerald-500"
          strokeWidth={2.25}
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* Data Points */}
        {series.map((r, i) => (
          <g key={r.periodKey}>
            <circle
              cx={getX(i)}
              cy={getY(r.revenue)}
              r={series.length === 1 ? 4.5 : 3}
              className="fill-slate-900 dark:fill-slate-100"
            >
              <title>{`${r.periodKey} — Revenue: ${formatCurrency(r.revenue, currencyCode)}`}</title>
            </circle>
            <circle
              cx={getX(i)}
              cy={getY(r.grossProfit)}
              r={series.length === 1 ? 4.5 : 3}
              className="fill-emerald-500"
            >
              <title>{`${r.periodKey} — Gross Profit: ${formatCurrency(r.grossProfit, currencyCode)}`}</title>
            </circle>
            {i % labelStep === 0 || i === series.length - 1 ? (
              <text
                x={getX(i)}
                y={height - 10}
                textAnchor="middle"
                className="fill-slate-400 font-mono text-[9.5px]"
              >
                {r.periodKey.length === 10 ? r.periodKey.slice(5) : r.periodKey}
              </text>
            ) : null}
          </g>
        ))}
      </svg>
    </div>
  );
}

function CashUtangDonutChart({
  cashRevenue,
  utangRevenue,
  cashCount,
  utangCount,
  currencyCode,
}: {
  cashRevenue: number;
  utangRevenue: number;
  cashCount: number;
  utangCount: number;
  currencyCode: string;
}) {
  const total = cashRevenue + utangRevenue;
  const cashPct = total > 0 ? Math.round((cashRevenue / total) * 100) : 0;
  const utangPct = total > 0 ? Math.max(0, 100 - cashPct) : 0;

  const size = 148;
  const stroke = 20;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const cashDash = total > 0 ? (cashRevenue / total) * circumference : 0;
  const utangDash = total > 0 ? (utangRevenue / total) * circumference : 0;

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="relative flex shrink-0 items-center justify-center">
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90"
          role="img"
          aria-label="Cash versus Utang sales donut chart"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            strokeWidth={stroke}
            className="stroke-slate-200 dark:stroke-slate-800"
          />
          {total > 0 ? (
            <>
              <circle
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                strokeWidth={stroke}
                strokeDasharray={`${cashDash} ${circumference}`}
                className="stroke-emerald-500 transition-all"
              />
              <circle
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                strokeWidth={stroke}
                strokeDasharray={`${utangDash} ${circumference}`}
                strokeDashoffset={-cashDash}
                className="stroke-amber-400 transition-all"
              />
            </>
          ) : null}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center tabular-nums">
          <span className="text-[10px] font-semibold tracking-wide text-slate-400 uppercase">
            Total
          </span>
          <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
            {total >= 1000
              ? `${(total / 1000).toFixed(1)}k`
              : formatCurrency(total, currencyCode)}
          </span>
        </div>
      </div>

      <div className="w-full flex-1 space-y-2.5 tabular-nums">
        <div className="bento-inset flex items-center justify-between p-2.5">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                Cash Sales
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                {cashCount} tx · {cashPct}%
              </div>
            </div>
          </div>
          <div className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-400">
            {formatCurrency(cashRevenue, currencyCode)}
          </div>
        </div>

        <div className="bento-inset flex items-center justify-between p-2.5">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                Utang Sales
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                {utangCount} tx · {utangPct}%
              </div>
            </div>
          </div>
          <div className="font-mono text-xs font-bold text-amber-700 dark:text-amber-400">
            {formatCurrency(utangRevenue, currencyCode)}
          </div>
        </div>
      </div>
    </div>
  );
}

export function AnalyticsWorkspaceClient({
  report,
  currencyCode,
  timezone,
  filters,
  presets,
}: AnalyticsWorkspaceClientProps) {
  const router = useRouter();
  const [isNavigating, startTransition] = useTransition();

  const [fromInput, setFromInput] = useState<string>(filters.from);
  const [toInput, setToInput] = useState<string>(filters.to);
  const [periodTab, setPeriodTab] = useState<"daily" | "monthly">("daily");

  const {
    summary,
    dailyRows,
    monthlyRows,
    bestSellers,
    lossesByType,
    lossesByProduct,
    utangSnapshot,
    inventorySnapshot,
  } = report;

  function applyRange(from: string, to: string) {
    setFromInput(from);
    setToInput(to);
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    const qs = params.toString();
    startTransition(() => {
      router.push(qs ? `/analytics?${qs}` : "/analytics");
    });
  }

  const activePeriodRows = periodTab === "daily" ? dailyRows : monthlyRows;

  let maxBestSellerRevenue = 0;
  for (const item of bestSellers) {
    if (item.revenue > maxBestSellerRevenue) {
      maxBestSellerRevenue = item.revenue;
    }
  }

  let maxLossAmount = 0;
  for (const l of lossesByProduct) {
    if (l.lossAmount > maxLossAmount) {
      maxLossAmount = l.lossAmount;
    }
  }

  const isPresetActive = (from: string, to: string) =>
    filters.from === from && filters.to === to;

  return (
    <div className="space-y-3.5">
      {/* Compact Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold tracking-[0.05em] text-slate-500 uppercase dark:text-slate-400">
              Visual Performance Dashboard · {timezone}
            </span>
            <Badge variant="info">
              Period: {filters.from || "Start"} → {filters.to || "Today"}
            </Badge>
          </div>
          <h1 className="mt-0.5 text-lg font-bold tracking-tight sm:text-xl">
            Reports &amp; Analytics
          </h1>
        </div>
      </div>

      {/* Date-Range Filter Bar (Default: This Month, Asia/Manila) */}
      <Card className="p-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            applyRange(fromInput, toInput);
          }}
          className="space-y-2.5"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                {
                  label: "Today",
                  from: presets.todayYmd,
                  to: presets.todayYmd,
                },
                {
                  label: "This Week",
                  from: presets.weekStartYmd,
                  to: presets.todayYmd,
                },
                {
                  label: "This Month",
                  from: presets.monthStartYmd,
                  to: presets.todayYmd,
                },
                {
                  label: "Last Month",
                  from: presets.lastMonthStartYmd,
                  to: presets.lastMonthEndYmd,
                },
              ] as const
            ).map((preset) => {
              const active = isPresetActive(preset.from, preset.to);
              return (
                <button
                  key={preset.label}
                  type="button"
                  disabled={isNavigating}
                  onClick={() => applyRange(preset.from, preset.to)}
                  className={[
                    "cursor-pointer rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors",
                    active
                      ? "border-slate-900 bg-slate-900 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-slate-950"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200",
                  ].join(" ")}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-end">
            <div className="sm:col-span-4">
              <label
                htmlFor="analytics-from"
                className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300"
              >
                Custom From
              </label>
              <input
                id="analytics-from"
                type="date"
                value={fromInput}
                onChange={(e) => setFromInput(e.target.value)}
                className="block min-h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-800 dark:bg-slate-950"
              />
            </div>

            <div className="sm:col-span-4">
              <label
                htmlFor="analytics-to"
                className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300"
              >
                Custom To
              </label>
              <input
                id="analytics-to"
                type="date"
                value={toInput}
                onChange={(e) => setToInput(e.target.value)}
                className="block min-h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-800 dark:bg-slate-950"
              />
            </div>

            <div className="sm:col-span-4">
              <Button
                type="submit"
                size="sm"
                fullWidth
                isLoading={isNavigating}
              >
                Apply Date Range
              </Button>
            </div>
          </div>
        </form>
      </Card>

      {/* 1. Prominent Financial KPI Cards */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Total Revenue"
          value={formatCurrency(summary.totalRevenue, currencyCode)}
          metricKind="actual"
          helperText={`${summary.transactionCount} sale(s) · ${summary.unitsSold} unit(s)`}
        />

        <StatCard
          label="Gross Profit"
          value={
            summary.transactionCount > 0 && !summary.anySalesCosted
              ? "Cost Unset"
              : formatCurrency(summary.grossProfit, currencyCode)
          }
          metricKind={summary.allSalesCosted ? "actual" : "estimated"}
          accentTone={summary.grossProfit >= 0 ? "emerald" : "rose"}
          helperText="Before inventory losses"
        />

        <StatCard
          label="Profit After Lugi"
          value={formatCurrency(summary.profitAfterLosses, currencyCode)}
          metricKind={
            summary.isProfitAfterLossesComplete ? "actual" : "estimated"
          }
          accentTone={summary.profitAfterLosses >= 0 ? "emerald" : "rose"}
          helperText={`After ${formatCurrency(summary.totalLossesAmount, currencyCode)} lugi`}
        />

        <StatCard
          label="Gross Profit Margin"
          value={
            summary.transactionCount > 0 && !summary.anySalesCosted
              ? "—"
              : `${summary.grossMarginPct.toFixed(1)}%`
          }
          metricKind={summary.allSalesCosted ? "actual" : "estimated"}
          accentTone={summary.grossMarginPct >= 0 ? "emerald" : "rose"}
          helperText="Gross Profit ÷ Revenue"
        />
      </section>

      {/* 2. Revenue & Profit Line Chart + 3. Cash vs Utang Donut Chart */}
      <section className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <div className="flex items-center gap-2">
              <AnalyticsIcon className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              <h2 className="text-sm font-bold tracking-tight">
                Revenue &amp; Gross Profit Trend
              </h2>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-800 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => setPeriodTab("daily")}
                className={[
                  "cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors",
                  periodTab === "daily"
                    ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                    : "text-slate-500 hover:text-slate-800 dark:text-slate-400",
                ].join(" ")}
              >
                Daily
              </button>
              <button
                type="button"
                onClick={() => setPeriodTab("monthly")}
                className={[
                  "cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors",
                  periodTab === "monthly"
                    ? "bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100"
                    : "text-slate-500 hover:text-slate-800 dark:text-slate-400",
                ].join(" ")}
              >
                Monthly
              </button>
            </div>
          </CardHeader>
          <CardContent>
            <RevenueProfitLineChart
              rows={activePeriodRows}
              currencyCode={currencyCode}
            />
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <h2 className="text-sm font-bold tracking-tight">
              Sales Breakdown
            </h2>
            <Badge variant="neutral">Period</Badge>
          </CardHeader>
          <CardContent>
            <CashUtangDonutChart
              cashRevenue={summary.cashRevenue}
              utangRevenue={summary.utangRevenue}
              cashCount={summary.cashTxCount}
              utangCount={summary.utangTxCount}
              currencyCode={currencyCode}
            />
          </CardContent>
        </Card>
      </section>

      {/* 4. Best-Selling Products & Flavors + 5. Utang Overview */}
      <section className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <h2 className="text-sm font-bold tracking-tight">
              Best-Selling Products &amp; Flavors
            </h2>
            <Badge variant="neutral">Period</Badge>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {bestSellers.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                No product sales recorded in this date range.
              </div>
            ) : (
              bestSellers.slice(0, 8).map((item, idx) => {
                const barPct =
                  maxBestSellerRevenue > 0
                    ? Math.max(
                        4,
                        Math.round((item.revenue / maxBestSellerRevenue) * 100)
                      )
                    : 0;
                return (
                  <div key={item.key} className="space-y-1 text-xs tabular-nums">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 truncate">
                        <span className="mr-1.5 font-mono text-[11px] text-slate-400">
                          {idx + 1}.
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {item.productName}
                        </span>
                        {item.flavorLabel ? (
                          <span className="ml-1 text-slate-500 dark:text-slate-400">
                            · {item.flavorLabel}
                          </span>
                        ) : null}
                      </div>
                      <div className="shrink-0 text-right">
                        <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                          {formatCurrency(item.revenue, currencyCode)}
                        </span>
                        <span className="ml-2 text-[11px] text-slate-500 dark:text-slate-400">
                          {item.unitsSold} sold
                        </span>
                      </div>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-all"
                        style={{ width: `${barPct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <div className="flex items-center gap-2">
              <PeopleIcon className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              <h2 className="text-sm font-bold tracking-tight">
                Utang Overview
              </h2>
            </div>
            <Link
              href="/customers"
              className="text-xs font-semibold text-slate-600 hover:underline dark:text-emerald-400"
            >
              Manage →
            </Link>
          </CardHeader>
          <CardContent className="space-y-2.5 tabular-nums">
            <div className="bento-inset flex items-center justify-between p-3">
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Outstanding Balance
                  </span>
                  <Badge variant="info">Current</Badge>
                </div>
                <div className="text-[11px] text-slate-400">
                  {utangSnapshot.openCount} open credit order(s)
                </div>
              </div>
              <div className="font-mono text-base font-bold text-slate-900 dark:text-slate-100">
                {formatCurrency(utangSnapshot.totalOutstanding, currencyCode)}
              </div>
            </div>

            <div className="bento-inset flex items-center justify-between p-3">
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                    Overdue Balance
                  </span>
                  <Badge variant="danger">Current</Badge>
                </div>
                <div className="text-[11px] text-slate-400">
                  {utangSnapshot.overdueCount} past due date
                </div>
              </div>
              <div className="font-mono text-base font-bold text-rose-700 dark:text-rose-400">
                {formatCurrency(utangSnapshot.overdueBalance, currencyCode)}
              </div>
            </div>

            <div className="bento-inset flex items-center justify-between p-3">
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    Payments Collected
                  </span>
                  <Badge variant="neutral">Period</Badge>
                </div>
                <div className="text-[11px] text-slate-400">
                  {summary.paymentsCollectedCount} collection(s)
                </div>
              </div>
              <div className="font-mono text-base font-bold text-emerald-700 dark:text-emerald-400">
                {formatCurrency(
                  summary.paymentsCollectedInPeriod,
                  currencyCode
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      </section>

      {/* 6. Inventory Health (Current) + 7. Lugi Analytics (Historical Period) */}
      <section className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardHeader>
            <div className="flex items-center gap-2">
              <InventoryIcon className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              <h2 className="text-sm font-bold tracking-tight">
                Inventory Health
              </h2>
            </div>
            <Badge variant="info">Current Snapshot</Badge>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5 tabular-nums">
              <div className="bento-inset p-3">
                <div className="text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                  Cost Valuation
                </div>
                <div className="mt-1 font-mono text-sm font-bold">
                  {inventorySnapshot.costedSkuCount === 0
                    ? "Cost Unset"
                    : formatCurrency(
                        inventorySnapshot.totalValuation,
                        currencyCode
                      )}
                </div>
                <div className="text-[10px] text-slate-400">
                  {inventorySnapshot.costedSkuCount}/
                  {inventorySnapshot.activeSkuCount} SKUs costed
                </div>
              </div>

              <div className="bento-inset p-3">
                <div className="text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                  Available Units
                </div>
                <div className="mt-1 font-mono text-sm font-bold text-emerald-700 dark:text-emerald-400">
                  {inventorySnapshot.totalAvailableUnits}
                </div>
                <div className="text-[10px] text-slate-400">
                  {inventorySnapshot.totalOnHandUnits} on hand
                </div>
              </div>

              <div className="bento-inset p-3">
                <div className="text-[10px] font-semibold text-amber-600 uppercase dark:text-amber-400">
                  Low-Stock Products
                </div>
                <div className="mt-1 font-mono text-sm font-bold text-amber-700 dark:text-amber-400">
                  {inventorySnapshot.lowStockCount}
                </div>
              </div>

              <div className="bento-inset p-3">
                <div className="text-[10px] font-semibold text-rose-600 uppercase dark:text-rose-400">
                  Out-of-Stock Products
                </div>
                <div className="mt-1 font-mono text-sm font-bold text-rose-700 dark:text-rose-400">
                  {inventorySnapshot.outOfStockCount}
                </div>
              </div>
            </div>

            {inventorySnapshot.watchlist.length > 0 ? (
              <div className="max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200/80 dark:divide-slate-800/80 dark:border-slate-800">
                {inventorySnapshot.watchlist.slice(0, 8).map((w) => (
                  <div
                    key={w.id}
                    className="flex items-center justify-between px-3 py-1.5 text-xs tabular-nums"
                  >
                    <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                      {w.name}
                      {w.flavor ? ` · ${w.flavor}` : ""}
                    </span>
                    <Badge
                      variant={
                        w.status === "out_of_stock" ? "danger" : "warning"
                      }
                    >
                      {w.availableQty} avail
                    </Badge>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                All active products are above their low-stock threshold.
              </p>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader>
            <h2 className="text-sm font-bold tracking-tight">Lugi Analytics</h2>
            <div className="flex items-center gap-2">
              <Badge variant="neutral">Historical Period</Badge>
              <Link
                href="/inventory#stock-losses"
                className="text-xs font-semibold text-slate-600 hover:underline dark:text-emerald-400"
              >
                History →
              </Link>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-3 gap-2.5 tabular-nums">
              <div className="bento-inset p-2.5">
                <div className="text-[10px] font-semibold text-rose-600 uppercase dark:text-rose-400">
                  Total Losses
                </div>
                <div className="mt-0.5 font-mono text-sm font-bold text-rose-700 dark:text-rose-400">
                  {formatCurrency(summary.totalLossesAmount, currencyCode)}
                </div>
              </div>
              <div className="bento-inset p-2.5">
                <div className="text-[10px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                  Units Lost
                </div>
                <div className="mt-0.5 font-mono text-sm font-bold">
                  {summary.totalLossesQty}
                </div>
              </div>
              <div className="bento-inset p-2.5">
                <div className="text-[10px] font-semibold text-emerald-600 uppercase dark:text-emerald-400">
                  Profit After Lugi
                </div>
                <div
                  className={`mt-0.5 font-mono text-sm font-bold ${
                    summary.profitAfterLosses >= 0
                      ? "text-emerald-700 dark:text-emerald-400"
                      : "text-rose-700 dark:text-rose-400"
                  }`}
                >
                  {formatCurrency(summary.profitAfterLosses, currencyCode)}
                </div>
              </div>
            </div>

            {lossesByProduct.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 px-4 py-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                No historical inventory losses (lugi) in this date range.
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold text-slate-500 uppercase dark:text-slate-400">
                  Losses by Product
                </p>
                {lossesByProduct.slice(0, 6).map((item) => {
                  const pct =
                    maxLossAmount > 0
                      ? Math.max(
                          4,
                          Math.round((item.lossAmount / maxLossAmount) * 100)
                        )
                      : 0;
                  return (
                    <div key={item.key} className="space-y-1 text-xs tabular-nums">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                          {item.productName}
                          {item.flavorLabel ? ` · ${item.flavorLabel}` : ""}
                        </span>
                        <span className="shrink-0">
                          <strong className="font-mono text-rose-700 dark:text-rose-400">
                            {formatCurrency(item.lossAmount, currencyCode)}
                          </strong>
                          <span className="ml-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                            ({item.unitsLost}u)
                          </span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className="h-full rounded-full bg-rose-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <p className="text-[11px] text-slate-400">
              Active Lugi resets when a product&apos;s stock reaches zero, while
              past loss records remain preserved here and in Profit After Lugi.
            </p>
          </CardContent>
        </Card>
      </section>

      {/* Expandable Detailed Breakdowns (keeps default scrolling minimal) */}
      <details className="bento-surface group overflow-hidden">
        <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-xs font-bold text-slate-800 hover:bg-slate-50 dark:text-slate-100 dark:hover:bg-slate-800/40">
          <span>
            Detailed {periodTab === "daily" ? "Daily" : "Monthly"} Table &amp;
            Loss Breakdown by Type
          </span>
          <span className="font-mono text-slate-400 group-open:rotate-180 transition-transform">
            ▾
          </span>
        </summary>
        <div className="space-y-4 border-t border-slate-200/80 p-4 dark:border-slate-800">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {lossesByType.map((entry) => {
              const meta = getStockLossTypeMeta(entry.lossType);
              return (
                <div
                  key={entry.lossType}
                  className="bento-inset flex items-center justify-between p-2.5 text-xs tabular-nums"
                >
                  <Badge variant={meta.variant} dot>
                    {meta.label}
                  </Badge>
                  <span className="font-mono font-bold text-rose-700 dark:text-rose-400">
                    {formatCurrency(entry.lossAmount, currencyCode)}
                  </span>
                </div>
              );
            })}
          </div>

          {activePeriodRows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12px]">
                <thead className="border-b border-slate-200/80 bg-slate-50/80 text-[10px] font-semibold tracking-[0.05em] text-slate-500 uppercase dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2">
                      {periodTab === "daily" ? "Date" : "Month"}
                    </th>
                    <th className="px-3 py-2 text-right">Sales</th>
                    <th className="px-3 py-2 text-right">Revenue</th>
                    <th className="px-3 py-2 text-right">Gross Profit</th>
                    <th className="px-3 py-2 text-right">Lugi</th>
                    <th className="px-3 py-2 text-right">Profit After Lugi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800/80">
                  {activePeriodRows.map((row) => (
                    <tr key={row.periodKey}>
                      <td className="px-3 py-2 font-mono font-semibold">
                        {row.periodKey}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-600 dark:text-slate-300">
                        {row.txCount} ({row.unitsSold}u)
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold">
                        {formatCurrency(row.revenue, currencyCode)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-emerald-700 dark:text-emerald-400">
                        {formatCurrency(row.grossProfit, currencyCode)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-rose-700 dark:text-rose-400">
                        {row.lossesAmount > 0
                          ? `-${formatCurrency(row.lossesAmount, currencyCode)}`
                          : formatCurrency(0, currencyCode)}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-mono font-bold ${
                          row.profitAfterLosses >= 0
                            ? "text-emerald-700 dark:text-emerald-400"
                            : "text-rose-700 dark:text-rose-400"
                        }`}
                      >
                        {formatCurrency(row.profitAfterLosses, currencyCode)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      </details>
    </div>
  );
}
