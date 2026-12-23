import type { BadgeVariant } from "@/components/ui/badge";
import { calculateGrossProfitMargin, roundMoney } from "../sales/calculations.ts";
import type {
  CustomerPayment,
  FulfillmentStatus,
  FulfillmentType,
  Purchase,
  PurchaseItem,
  PurchaseStatus,
  StockLoss,
  StockLossType,
} from "@/types/database";

export type UtangPaymentStatus = "paid" | "partial" | "unpaid" | "overdue";

export interface PurchaseWithItems extends Purchase {
  items: PurchaseItem[];
}

export interface PurchaseLineInput {
  productId: string;
  quantity: number;
  unitCost: number;
}

export interface BusinessPerformanceSummary {
  todayRevenue: number;
  todayCogs: number;
  todayGrossProfit: number;
  todayMarginPct: number;
  todayTxCount: number;
  todayAllCosted: boolean;
  todayAnyCosted: boolean;
  monthRevenue: number;
  monthCogs: number;
  monthGrossProfit: number;
  monthMarginPct: number;
  monthTxCount: number;
  monthAllCosted: boolean;
  monthAnyCosted: boolean;
  totalOutstandingUtang: number;
  openUtangCount: number;
  overdueUtangBalance: number;
  overdueUtangCount: number;
  collectionsToday: number;
  collectionsMonth: number;
  pendingDeliveries: number;
  pendingPickups: number;
  completedDeliveries: number;
  completedPickups: number;
  purchaseCostsMonth: number;
  purchaseCostsAllTime: number;
  pendingPurchasesCount: number;
  inventoryValuation: number;
  costedProductsCount: number;
  activeProductsCount: number;
  lossesToday: number;
  lossesMonth: number;
  lossesCountMonth: number;
  lossesAllCostedMonth: boolean;
  activeLugiQty: number;
  activeLugiAmount: number;
}

/**
 * Returns remaining balance on a transaction (`max(0, totalRevenue - amountPaid)`).
 */
export function calculateRemainingBalance(
  totalRevenue: number,
  amountPaid: number
): number {
  return Math.max(0, roundMoney(Number(totalRevenue) - Number(amountPaid)));
}

/**
 * Evaluates a transaction's payment status (`paid`, `partial`, `unpaid`, or `overdue`)
 * against the business timezone's current YYYY-MM-DD date.
 */
export function getUtangPaymentStatus(params: {
  totalRevenue: number;
  amountPaid: number;
  dueDate: string | null;
  todayYmd: string;
}): UtangPaymentStatus {
  const remaining = calculateRemainingBalance(
    params.totalRevenue,
    params.amountPaid
  );
  if (remaining <= 0) {
    return "paid";
  }
  if (params.dueDate && params.dueDate < params.todayYmd) {
    return "overdue";
  }
  if (Number(params.amountPaid) > 0) {
    return "partial";
  }
  return "unpaid";
}

export function getUtangStatusMeta(status: UtangPaymentStatus): {
  label: string;
  variant: BadgeVariant;
} {
  switch (status) {
    case "paid":
      return { label: "Paid", variant: "success" };
    case "partial":
      return { label: "Partially Paid", variant: "warning" };
    case "unpaid":
      return { label: "Unpaid", variant: "danger" };
    case "overdue":
      return { label: "Overdue", variant: "danger" };
  }
}

export function getFulfillmentTypeLabel(type: FulfillmentType): string {
  switch (type) {
    case "walk_in":
      return "Walk-in";
    case "delivery":
      return "Delivery";
    case "pickup":
      return "Pickup";
  }
}

export function getFulfillmentStatusMeta(status: FulfillmentStatus | null): {
  label: string;
  variant: BadgeVariant;
} {
  switch (status) {
    case "To Deliver":
      return { label: "To Deliver", variant: "warning" };
    case "Delivered":
      return { label: "Delivered", variant: "success" };
    case "For Pickup":
      return { label: "For Pickup", variant: "accent" };
    case "Picked Up":
      return { label: "Picked Up", variant: "success" };
    default:
      return { label: "Walk-in", variant: "neutral" };
  }
}

export function isValidFulfillmentTransition(
  type: FulfillmentType,
  nextStatus: string
): nextStatus is FulfillmentStatus {
  if (type === "delivery") {
    return nextStatus === "To Deliver" || nextStatus === "Delivered";
  }
  if (type === "pickup") {
    return nextStatus === "For Pickup" || nextStatus === "Picked Up";
  }
  return false;
}

export function getPurchaseStatusMeta(status: PurchaseStatus): {
  label: string;
  variant: BadgeVariant;
} {
  switch (status) {
    case "ordered":
      return { label: "Ordered", variant: "warning" };
    case "received":
      return { label: "Received", variant: "success" };
    case "cancelled":
      return { label: "Cancelled", variant: "neutral" };
  }
}

export function evaluatePurchaseDraft(
  lines: ReadonlyArray<PurchaseLineInput>
): { totalCost: number; totalQuantity: number; error: string | null } {
  if (lines.length === 0) {
    return {
      totalCost: 0,
      totalQuantity: 0,
      error: "Add at least one product to record a purchase.",
    };
  }

  let totalCost = 0;
  let totalQuantity = 0;

  for (const line of lines) {
    if (!line.productId?.trim()) {
      return {
        totalCost: 0,
        totalQuantity: 0,
        error: "Each purchase item must reference a product.",
      };
    }
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
      return {
        totalCost: 0,
        totalQuantity: 0,
        error: "Purchase quantity must be a positive whole number.",
      };
    }
    if (!Number.isFinite(line.unitCost) || line.unitCost < 0) {
      return {
        totalCost: 0,
        totalQuantity: 0,
        error: "Unit acquisition cost must be 0 or greater.",
      };
    }
    totalCost = roundMoney(totalCost + roundMoney(line.quantity * line.unitCost));
    totalQuantity += line.quantity;
  }

  return { totalCost, totalQuantity, error: null };
}

export function normalizeCustomerPaymentRow(
  raw: CustomerPayment
): CustomerPayment {
  return {
    ...raw,
    amount: Number(raw.amount),
  };
}

export function normalizePurchaseRow(
  raw: Purchase,
  rawItems: PurchaseItem[] = []
): PurchaseWithItems {
  return {
    ...raw,
    total_cost: Number(raw.total_cost),
    item_count: Number(raw.item_count),
    total_quantity: Number(raw.total_quantity),
    items: rawItems.map((item) => ({
      ...item,
      quantity: Number(item.quantity),
      unit_cost: Number(item.unit_cost),
      line_total: Number(item.line_total),
    })),
  };
}

export function parseBusinessPerformanceSummary(
  raw: unknown
): BusinessPerformanceSummary {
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
    todayAnyCosted:
      typeof obj.today_any_costed === "boolean" ? obj.today_any_costed : false,
    monthRevenue,
    monthCogs,
    monthGrossProfit,
    monthMarginPct: calculateGrossProfitMargin(monthRevenue, monthGrossProfit),
    monthTxCount: Number(obj.month_tx_count ?? 0),
    monthAllCosted:
      typeof obj.month_all_costed === "boolean" ? obj.month_all_costed : true,
    monthAnyCosted:
      typeof obj.month_any_costed === "boolean" ? obj.month_any_costed : false,
    totalOutstandingUtang: Number(obj.total_outstanding_utang ?? 0),
    openUtangCount: Number(obj.open_utang_count ?? 0),
    overdueUtangBalance: Number(obj.overdue_utang_balance ?? 0),
    overdueUtangCount: Number(obj.overdue_utang_count ?? 0),
    collectionsToday: Number(obj.collections_today ?? 0),
    collectionsMonth: Number(obj.collections_month ?? 0),
    pendingDeliveries: Number(obj.pending_deliveries ?? 0),
    pendingPickups: Number(obj.pending_pickups ?? 0),
    completedDeliveries: Number(obj.completed_deliveries ?? 0),
    completedPickups: Number(obj.completed_pickups ?? 0),
    purchaseCostsMonth: Number(obj.purchase_costs_month ?? 0),
    purchaseCostsAllTime: Number(obj.purchase_costs_all_time ?? 0),
    pendingPurchasesCount: Number(obj.pending_purchases_count ?? 0),
    inventoryValuation: Number(obj.inventory_valuation ?? 0),
    costedProductsCount: Number(obj.costed_products_count ?? 0),
    activeProductsCount: Number(obj.active_products_count ?? 0),
    lossesToday: Number(obj.losses_today ?? 0),
    lossesMonth: Number(obj.losses_month ?? 0),
    lossesCountMonth: Number(obj.losses_count_month ?? 0),
    lossesAllCostedMonth:
      typeof obj.losses_all_costed_month === "boolean"
        ? obj.losses_all_costed_month
        : true,
    activeLugiQty: Number(obj.active_lugi_qty ?? 0),
    activeLugiAmount: Number(obj.active_lugi_amount ?? 0),
  };
}

export function getStockLossTypeMeta(type: StockLossType): {
  label: string;
  variant: BadgeVariant;
} {
  switch (type) {
    case "damaged":
      return { label: "Damaged", variant: "danger" };
    case "expired":
      return { label: "Expired", variant: "warning" };
    case "missing":
      return { label: "Missing", variant: "danger" };
    case "lost":
      return { label: "Lost", variant: "danger" };
  }
}

export function normalizeStockLossRow(raw: StockLoss): StockLoss {
  return {
    ...raw,
    quantity: Number(raw.quantity),
    unit_cost_snapshot:
      raw.unit_cost_snapshot === null ? null : Number(raw.unit_cost_snapshot),
    loss_amount: Number(raw.loss_amount),
  };
}

export function getTodayBusinessYmd(timezone: string = "Asia/Manila"): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
