import type { BadgeVariant } from "@/components/ui/badge";
import type {
  Product,
  SalePaymentMethod,
  SaleTransaction,
  SaleTransactionItem,
} from "@/types/database";

export interface SaleCartLineInput {
  productId: string;
  quantity: number;
}

export interface ComputedSaleLine {
  productId: string;
  productNameSnapshot: string;
  brandSnapshot: string | null;
  variantSnapshot: string | null;
  skuSnapshot: string | null;
  quantity: number;
  availableQty: number;
  unitSellingPrice: number;
  unitCostPrice: number;
  costRecorded: boolean;
  lineRevenue: number;
  lineCogs: number;
  lineGrossProfit: number;
}

export interface ComputedSaleTotals {
  lines: ComputedSaleLine[];
  itemCount: number;
  totalQuantity: number;
  totalRevenue: number;
  totalCogs: number;
  grossProfit: number;
  grossProfitMargin: number;
  hasCompleteCost: boolean;
  uncostedLineCount: number;
}

export interface CashChangeSummary {
  isSufficient: boolean;
  cashReceived: number;
  changeGiven: number;
  shortfall: number;
}

export interface SalesDashboardSummary {
  todayRevenue: number;
  todayCogs: number;
  todayGrossProfit: number;
  todayMarginPct: number;
  todayTxCount: number;
  todayAllCosted: boolean;
  monthRevenue: number;
  monthCogs: number;
  monthGrossProfit: number;
  monthMarginPct: number;
  monthTxCount: number;
  monthAllCosted: boolean;
}

export interface SaleTransactionWithItems extends SaleTransaction {
  items: SaleTransactionItem[];
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Calculates gross profit margin: `(Gross Profit / Revenue) * 100`, rounded to 2 decimals.
 */
export function calculateGrossProfitMargin(
  totalRevenue: number,
  grossProfit: number
): number {
  if (totalRevenue <= 0) {
    return 0;
  }
  return roundMoney((grossProfit / totalRevenue) * 100);
}

/**
 * Consolidates duplicate product entries in a draft cart while preserving first-seen order.
 */
export function consolidateCartInputs(
  inputs: ReadonlyArray<SaleCartLineInput>
): SaleCartLineInput[] {
  const map = new Map<string, number>();

  for (const entry of inputs) {
    const id = entry.productId.trim();
    if (!id || !Number.isInteger(entry.quantity) || entry.quantity <= 0) {
      continue;
    }
    map.set(id, (map.get(id) ?? 0) + entry.quantity);
  }

  return Array.from(map.entries()).map(([productId, quantity]) => ({
    productId,
    quantity,
  }));
}

/**
 * Computes line-level and transaction-level Revenue, COGS, Gross Profit, and
 * Gross Profit Margin using historical product snapshots, and validates stock availability.
 */
export function evaluateSaleDraft(
  rawInputs: ReadonlyArray<SaleCartLineInput>,
  catalogById: ReadonlyMap<string, Product>
): { totals: ComputedSaleTotals | null; error: string | null } {
  if (rawInputs.length === 0) {
    return {
      totals: null,
      error: "Add at least one product to record a sale.",
    };
  }

  for (const raw of rawInputs) {
    if (
      !raw.productId?.trim() ||
      !Number.isInteger(raw.quantity) ||
      raw.quantity <= 0
    ) {
      return {
        totals: null,
        error:
          "Each sale line item must specify a valid product and positive whole quantity.",
      };
    }
  }

  const consolidated = consolidateCartInputs(rawInputs);
  if (consolidated.length === 0) {
    return {
      totals: null,
      error: "Add at least one product to record a sale.",
    };
  }

  const lines: ComputedSaleLine[] = [];
  let totalRevenue = 0;
  let totalCogs = 0;
  let totalQuantity = 0;
  let uncostedLineCount = 0;

  for (const entry of consolidated) {
    const product = catalogById.get(entry.productId);
    if (!product) {
      return {
        totals: null,
        error: "Selected product was not found in the catalog.",
      };
    }

    if (!product.is_active) {
      return {
        totals: null,
        error: `Product "${product.name}" is archived and cannot be sold.`,
      };
    }

    if (product.available_qty < entry.quantity) {
      return {
        totals: null,
        error: `Insufficient stock for "${product.name}": ${product.available_qty} available, ${entry.quantity} requested.`,
      };
    }

    const unitSellingPrice = roundMoney(Number(product.selling_price));
    const costRecorded = product.unit_cost !== null;
    const unitCostPrice = costRecorded
      ? roundMoney(Number(product.unit_cost))
      : 0;

    if (!costRecorded) {
      uncostedLineCount += 1;
    }

    const lineRevenue = roundMoney(unitSellingPrice * entry.quantity);
    const lineCogs = roundMoney(unitCostPrice * entry.quantity);
    const lineGrossProfit = roundMoney(lineRevenue - lineCogs);

    const variantParts = [
      product.flavor_or_variant?.trim(),
      product.nicotine_strength?.trim(),
    ].filter((part): part is string => Boolean(part));

    lines.push({
      productId: product.id,
      productNameSnapshot: product.name,
      brandSnapshot: product.brand,
      variantSnapshot:
        variantParts.length > 0 ? variantParts.join(" · ") : null,
      skuSnapshot: product.sku,
      quantity: entry.quantity,
      availableQty: product.available_qty,
      unitSellingPrice,
      unitCostPrice,
      costRecorded,
      lineRevenue,
      lineCogs,
      lineGrossProfit,
    });

    totalRevenue = roundMoney(totalRevenue + lineRevenue);
    totalCogs = roundMoney(totalCogs + lineCogs);
    totalQuantity += entry.quantity;
  }

  const grossProfit = roundMoney(totalRevenue - totalCogs);
  const grossProfitMargin = calculateGrossProfitMargin(
    totalRevenue,
    grossProfit
  );

  return {
    totals: {
      lines,
      itemCount: lines.length,
      totalQuantity,
      totalRevenue,
      totalCogs,
      grossProfit,
      grossProfitMargin,
      hasCompleteCost: uncostedLineCount === 0,
      uncostedLineCount,
    },
    error: null,
  };
}

/**
 * Evaluates cash received vs. transaction total for Cash payments.
 */
export function calculateCashChange(
  totalRevenue: number,
  rawCashReceived: number | string
): CashChangeSummary {
  const parsed =
    typeof rawCashReceived === "number"
      ? rawCashReceived
      : Number(String(rawCashReceived).trim());

  if (!Number.isFinite(parsed) || parsed < 0) {
    return {
      isSufficient: false,
      cashReceived: 0,
      changeGiven: 0,
      shortfall: roundMoney(totalRevenue),
    };
  }

  const cashReceived = roundMoney(parsed);
  if (cashReceived < totalRevenue) {
    return {
      isSufficient: false,
      cashReceived,
      changeGiven: 0,
      shortfall: roundMoney(totalRevenue - cashReceived),
    };
  }

  return {
    isSufficient: true,
    cashReceived,
    changeGiven: roundMoney(cashReceived - totalRevenue),
    shortfall: 0,
  };
}

export function getPaymentMethodMeta(method: SalePaymentMethod): {
  label: string;
  variant: BadgeVariant;
} {
  switch (method) {
    case "cash":
      return { label: "Cash", variant: "success" };
    case "gcash":
      return { label: "GCash", variant: "info" };
    case "other":
      return { label: "Other", variant: "neutral" };
    case "credit":
      return { label: "Credit", variant: "warning" };
  }
}

export function isValidPaymentMethod(
  value: string
): value is SalePaymentMethod {
  return (
    value === "cash" ||
    value === "gcash" ||
    value === "other" ||
    value === "credit"
  );
}

export function isValidCashPaymentMethod(value: string): value is "cash" {
  return value === "cash";
}

export function normalizeSaleTransactionRow(
  raw: SaleTransaction,
  rawItems: SaleTransactionItem[] = []
): SaleTransactionWithItems {
  return {
    ...raw,
    total_revenue: Number(raw.total_revenue),
    total_cogs: Number(raw.total_cogs),
    gross_profit: Number(raw.gross_profit),
    gross_profit_margin: Number(raw.gross_profit_margin),
    cash_received:
      raw.cash_received === null ? null : Number(raw.cash_received),
    change_given: raw.change_given === null ? null : Number(raw.change_given),
    amount_paid:
      raw.amount_paid === undefined || raw.amount_paid === null
        ? Number(raw.total_revenue)
        : Number(raw.amount_paid),
    is_credit: Boolean(raw.is_credit),
    fulfillment_type: raw.fulfillment_type ?? "walk_in",
    fulfillment_status: raw.fulfillment_status ?? null,
    item_count: Number(raw.item_count),
    total_quantity: Number(raw.total_quantity),
    items: rawItems.map((item) => ({
      ...item,
      quantity: Number(item.quantity),
      unit_selling_price: Number(item.unit_selling_price),
      unit_cost_price: Number(item.unit_cost_price),
      line_revenue: Number(item.line_revenue),
      line_cogs: Number(item.line_cogs),
      line_gross_profit: Number(item.line_gross_profit),
    })),
  };
}

export function parseSalesDashboardSummary(
  raw: unknown
): SalesDashboardSummary {
  const obj =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};

  const todayRevenue = Number(obj.today_revenue ?? 0);
  const todayCogs = Number(obj.today_cogs ?? 0);
  const todayGrossProfit = Number(obj.today_gross_profit ?? 0);
  const monthRevenue = Number(obj.month_revenue ?? 0);
  const monthCogs = Number(obj.month_cogs ?? 0);
  const monthGrossProfit = Number(obj.month_gross_profit ?? 0);

  return {
    todayRevenue,
    todayCogs,
    todayGrossProfit,
    todayMarginPct: calculateGrossProfitMargin(todayRevenue, todayGrossProfit),
    todayTxCount: Number(obj.today_tx_count ?? 0),
    todayAllCosted:
      typeof obj.today_all_costed === "boolean" ? obj.today_all_costed : true,
    monthRevenue,
    monthCogs,
    monthGrossProfit,
    monthMarginPct: calculateGrossProfitMargin(monthRevenue, monthGrossProfit),
    monthTxCount: Number(obj.month_tx_count ?? 0),
    monthAllCosted:
      typeof obj.month_all_costed === "boolean" ? obj.month_all_costed : true,
  };
}

/**
 * Converts a YYYY-MM-DD local business date into UTC start/end ISO strings
 * for indexed `TIMESTAMPTZ` range queries (defaults to `Asia/Manila` UTC+8).
 */
export function buildBusinessDateRangeUtc(
  fromDateStr?: string,
  toDateStr?: string,
  timezone: string = "Asia/Manila"
): { startUtcIso: string | null; endUtcIso: string | null } {
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;

  function localWallTimeToUtcIso(
    ymd: string,
    endOfDay: boolean
  ): string | null {
    if (!datePattern.test(ymd)) {
      return null;
    }

    const parts = ymd.split("-").map(Number);
    const year = parts[0] ?? 1970;
    const month = parts[1] ?? 1;
    const day = parts[2] ?? 1;

    // Fast exact path for Asia/Manila (fixed UTC+08:00, no DST)
    if (timezone === "Asia/Manila") {
      const utcMs = endOfDay
        ? Date.UTC(year, month - 1, day, 23, 59, 59, 999) - 8 * 3600 * 1000
        : Date.UTC(year, month - 1, day, 0, 0, 0, 0) - 8 * 3600 * 1000;
      return new Date(utcMs).toISOString();
    }

    // General IANA timezone offset resolver via Intl.DateTimeFormat
    const approxUtc = new Date(
      Date.UTC(
        year,
        month - 1,
        day,
        endOfDay ? 23 : 0,
        endOfDay ? 59 : 0,
        endOfDay ? 59 : 0,
        endOfDay ? 999 : 0
      )
    );
    const tzDate = new Date(
      approxUtc.toLocaleString("en-US", { timeZone: timezone })
    );
    const utcDate = new Date(
      approxUtc.toLocaleString("en-US", { timeZone: "UTC" })
    );
    const offsetMs = tzDate.getTime() - utcDate.getTime();
    return new Date(approxUtc.getTime() - offsetMs).toISOString();
  }

  return {
    startUtcIso: fromDateStr ? localWallTimeToUtcIso(fromDateStr, false) : null,
    endUtcIso: toDateStr ? localWallTimeToUtcIso(toDateStr, true) : null,
  };
}
