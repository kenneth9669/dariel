import { calculateRemainingBalance, getUtangPaymentStatus } from "../finance/calculations.ts";
import { getProductStockHealth } from "../inventory/status.ts";
import { calculateGrossProfitMargin, roundMoney } from "../sales/calculations.ts";
import type {
  CustomerPayment,
  Product,
  SaleTransaction,
  SaleTransactionItem,
  StockLoss,
  StockLossType,
} from "../../types/database.ts";

export interface ReportPeriodSummary {
  totalRevenue: number;
  totalCogs: number;
  grossProfit: number;
  grossMarginPct: number;
  transactionCount: number;
  unitsSold: number;
  allSalesCosted: boolean;
  anySalesCosted: boolean;
  cashTxCount: number;
  cashRevenue: number;
  utangTxCount: number;
  utangRevenue: number;
  paymentsCollectedInPeriod: number;
  paymentsCollectedCount: number;
  totalLossesAmount: number;
  totalLossesQty: number;
  lossRecordCount: number;
  allLossesCosted: boolean;
  profitAfterLosses: number;
  isProfitAfterLossesComplete: boolean;
}

export interface PeriodBucketRow {
  periodKey: string; // YYYY-MM-DD or YYYY-MM
  revenue: number;
  cogs: number;
  grossProfit: number;
  txCount: number;
  unitsSold: number;
  lossesAmount: number;
  profitAfterLosses: number;
  allCosted: boolean;
}

export interface BestSellerRow {
  key: string;
  productName: string;
  flavorLabel: string | null;
  unitsSold: number;
  revenue: number;
  cogs: number;
  grossProfit: number;
  marginPct: number;
  hasCompleteCost: boolean;
}

export interface LossByTypeRow {
  lossType: StockLossType;
  recordCount: number;
  unitsLost: number;
  lossAmount: number;
  allCosted: boolean;
}

export interface LossByProductRow {
  key: string;
  productName: string;
  flavorLabel: string | null;
  recordCount: number;
  unitsLost: number;
  lossAmount: number;
  allCosted: boolean;
}

export interface UtangBalancesSnapshot {
  totalOutstanding: number;
  openCount: number;
  overdueBalance: number;
  overdueCount: number;
}

export interface InventoryValuationSnapshot {
  totalValuation: number;
  costedSkuCount: number;
  activeSkuCount: number;
  totalOnHandUnits: number;
  totalAvailableUnits: number;
  outOfStockCount: number;
  lowStockCount: number;
  watchlist: Array<{
    id: string;
    name: string;
    flavor: string | null;
    availableQty: number;
    onHandQty: number;
    threshold: number;
    status: "out_of_stock" | "low_stock";
  }>;
}

export interface BusinessReportData {
  summary: ReportPeriodSummary;
  dailyRows: PeriodBucketRow[];
  monthlyRows: PeriodBucketRow[];
  bestSellers: BestSellerRow[];
  lossesByType: LossByTypeRow[];
  lossesByProduct: LossByProductRow[];
  utangSnapshot: UtangBalancesSnapshot;
  inventorySnapshot: InventoryValuationSnapshot;
}

export function getBusinessDateKey(isoDate: string, timezone: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return isoDate.slice(0, 10);
  }
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function buildBusinessReport(params: {
  transactionsInRange: ReadonlyArray<
    SaleTransaction & { items: SaleTransactionItem[] }
  >;
  allOpenCreditTransactions: ReadonlyArray<SaleTransaction>;
  collectionsInRange?: ReadonlyArray<Pick<CustomerPayment, "amount" | "payment_kind">>;
  lossesInRange: ReadonlyArray<StockLoss>;
  products: ReadonlyArray<Product>;
  timezone: string;
  todayYmd: string;
}): BusinessReportData {
  const {
    transactionsInRange,
    allOpenCreditTransactions,
    collectionsInRange = [],
    lossesInRange,
    products,
    timezone,
    todayYmd,
  } = params;

  let totalRevenue = 0;
  let totalCogs = 0;
  let grossProfit = 0;
  let unitsSold = 0;
  let allSalesCosted = true;
  let anySalesCosted = false;

  let cashTxCount = 0;
  let cashRevenue = 0;
  let utangTxCount = 0;
  let utangRevenue = 0;

  const dailyMap = new Map<
    string,
    {
      revenue: number;
      cogs: number;
      grossProfit: number;
      txCount: number;
      unitsSold: number;
      lossesAmount: number;
      allCosted: boolean;
    }
  >();

  const monthlyMap = new Map<
    string,
    {
      revenue: number;
      cogs: number;
      grossProfit: number;
      txCount: number;
      unitsSold: number;
      lossesAmount: number;
      allCosted: boolean;
    }
  >();

  const bestSellerMap = new Map<
    string,
    {
      productName: string;
      flavorLabel: string | null;
      unitsSold: number;
      revenue: number;
      cogs: number;
      grossProfit: number;
      hasCompleteCost: boolean;
    }
  >();

  function getOrCreateBucket(
    map: typeof dailyMap,
    key: string
  ) {
    let bucket = map.get(key);
    if (!bucket) {
      bucket = {
        revenue: 0,
        cogs: 0,
        grossProfit: 0,
        txCount: 0,
        unitsSold: 0,
        lossesAmount: 0,
        allCosted: true,
      };
      map.set(key, bucket);
    }
    return bucket;
  }

  for (const tx of transactionsInRange) {
    if (tx.status !== "confirmed") {
      continue;
    }

    const rev = Number(tx.total_revenue);
    const cogs = Number(tx.total_cogs);
    const gp = Number(tx.gross_profit);
    const qty = Number(tx.total_quantity);
    const txCosted = Boolean(tx.has_complete_cost);

    totalRevenue += rev;
    totalCogs += cogs;
    grossProfit += gp;
    unitsSold += qty;

    if (!txCosted) {
      allSalesCosted = false;
    } else {
      anySalesCosted = true;
    }

    if (tx.is_credit) {
      utangTxCount += 1;
      utangRevenue += rev;
    } else {
      cashTxCount += 1;
      cashRevenue += rev;
    }

    const dayKey = getBusinessDateKey(tx.transaction_date, timezone);
    const monthKey = dayKey.slice(0, 7);

    const dayBucket = getOrCreateBucket(dailyMap, dayKey);
    dayBucket.revenue += rev;
    dayBucket.cogs += cogs;
    dayBucket.grossProfit += gp;
    dayBucket.txCount += 1;
    dayBucket.unitsSold += qty;
    if (!txCosted) {
      dayBucket.allCosted = false;
    }

    const monthBucket = getOrCreateBucket(monthlyMap, monthKey);
    monthBucket.revenue += rev;
    monthBucket.cogs += cogs;
    monthBucket.grossProfit += gp;
    monthBucket.txCount += 1;
    monthBucket.unitsSold += qty;
    if (!txCosted) {
      monthBucket.allCosted = false;
    }

    for (const item of tx.items) {
      const flavorLabel = item.variant_snapshot?.trim() || null;
      const key = `${item.product_name_snapshot.trim().toLowerCase()}::${(flavorLabel ?? "").toLowerCase()}`;
      let entry = bestSellerMap.get(key);
      if (!entry) {
        entry = {
          productName: item.product_name_snapshot,
          flavorLabel,
          unitsSold: 0,
          revenue: 0,
          cogs: 0,
          grossProfit: 0,
          hasCompleteCost: true,
        };
        bestSellerMap.set(key, entry);
      }

      entry.unitsSold += Number(item.quantity);
      entry.revenue += Number(item.line_revenue);
      entry.cogs += Number(item.line_cogs);
      entry.grossProfit += Number(item.line_gross_profit);
      if (!item.cost_recorded) {
        entry.hasCompleteCost = false;
      }
    }
  }

  let totalLossesAmount = 0;
  let totalLossesQty = 0;
  let allLossesCosted = true;

  const lossTypeMap = new Map<
    StockLossType,
    { recordCount: number; unitsLost: number; lossAmount: number; allCosted: boolean }
  >([
    ["damaged", { recordCount: 0, unitsLost: 0, lossAmount: 0, allCosted: true }],
    ["expired", { recordCount: 0, unitsLost: 0, lossAmount: 0, allCosted: true }],
    ["missing", { recordCount: 0, unitsLost: 0, lossAmount: 0, allCosted: true }],
    ["lost", { recordCount: 0, unitsLost: 0, lossAmount: 0, allCosted: true }],
  ]);

  const lossProductMap = new Map<
    string,
    {
      productName: string;
      flavorLabel: string | null;
      recordCount: number;
      unitsLost: number;
      lossAmount: number;
      allCosted: boolean;
    }
  >();

  for (const loss of lossesInRange) {
    const qty = Number(loss.quantity);
    const amount = loss.cost_recorded ? Number(loss.loss_amount) : 0;
    const costed = Boolean(loss.cost_recorded);

    totalLossesQty += qty;
    totalLossesAmount += amount;
    if (!costed) {
      allLossesCosted = false;
    }

    const bucket = lossTypeMap.get(loss.loss_type);
    if (bucket) {
      bucket.recordCount += 1;
      bucket.unitsLost += qty;
      bucket.lossAmount += amount;
      if (!costed) {
        bucket.allCosted = false;
      }
    }

    const flavorLabel = loss.variant_snapshot?.trim() || null;
    const pKey = `${loss.product_name_snapshot.trim().toLowerCase()}::${(flavorLabel ?? "").toLowerCase()}`;
    let pEntry = lossProductMap.get(pKey);
    if (!pEntry) {
      pEntry = {
        productName: loss.product_name_snapshot,
        flavorLabel,
        recordCount: 0,
        unitsLost: 0,
        lossAmount: 0,
        allCosted: true,
      };
      lossProductMap.set(pKey, pEntry);
    }
    pEntry.recordCount += 1;
    pEntry.unitsLost += qty;
    pEntry.lossAmount += amount;
    if (!costed) {
      pEntry.allCosted = false;
    }

    const dayKey = getBusinessDateKey(loss.loss_date, timezone);
    const monthKey = dayKey.slice(0, 7);

    const dayBucket = getOrCreateBucket(dailyMap, dayKey);
    dayBucket.lossesAmount += amount;
    if (!costed) {
      dayBucket.allCosted = false;
    }

    const monthBucket = getOrCreateBucket(monthlyMap, monthKey);
    monthBucket.lossesAmount += amount;
    if (!costed) {
      monthBucket.allCosted = false;
    }
  }

  let paymentsCollectedInPeriod = 0;
  let paymentsCollectedCount = 0;
  for (const pay of collectionsInRange) {
    if (pay.payment_kind === "utang_collection") {
      paymentsCollectedInPeriod += Number(pay.amount);
      paymentsCollectedCount += 1;
    }
  }

  const roundedRevenue = roundMoney(totalRevenue);
  const roundedCogs = roundMoney(totalCogs);
  const roundedGrossProfit = roundMoney(grossProfit);
  const roundedLosses = roundMoney(totalLossesAmount);
  const profitAfterLosses = roundMoney(roundedGrossProfit - roundedLosses);

  const dailyRows: PeriodBucketRow[] = Array.from(dailyMap.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([periodKey, b]) => {
      const rev = roundMoney(b.revenue);
      const gp = roundMoney(b.grossProfit);
      const loss = roundMoney(b.lossesAmount);
      return {
        periodKey,
        revenue: rev,
        cogs: roundMoney(b.cogs),
        grossProfit: gp,
        txCount: b.txCount,
        unitsSold: b.unitsSold,
        lossesAmount: loss,
        profitAfterLosses: roundMoney(gp - loss),
        allCosted: b.allCosted,
      };
    });

  const monthlyRows: PeriodBucketRow[] = Array.from(monthlyMap.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([periodKey, b]) => {
      const rev = roundMoney(b.revenue);
      const gp = roundMoney(b.grossProfit);
      const loss = roundMoney(b.lossesAmount);
      return {
        periodKey,
        revenue: rev,
        cogs: roundMoney(b.cogs),
        grossProfit: gp,
        txCount: b.txCount,
        unitsSold: b.unitsSold,
        lossesAmount: loss,
        profitAfterLosses: roundMoney(gp - loss),
        allCosted: b.allCosted,
      };
    });

  const bestSellers: BestSellerRow[] = Array.from(bestSellerMap.entries())
    .map(([key, e]) => {
      const rev = roundMoney(e.revenue);
      const gp = roundMoney(e.grossProfit);
      return {
        key,
        productName: e.productName,
        flavorLabel: e.flavorLabel,
        unitsSold: e.unitsSold,
        revenue: rev,
        cogs: roundMoney(e.cogs),
        grossProfit: gp,
        marginPct: calculateGrossProfitMargin(rev, gp),
        hasCompleteCost: e.hasCompleteCost,
      };
    })
    .sort((a, b) => b.revenue - a.revenue || b.unitsSold - a.unitsSold);

  const lossesByType: LossByTypeRow[] = Array.from(lossTypeMap.entries()).map(
    ([lossType, b]) => ({
      lossType,
      recordCount: b.recordCount,
      unitsLost: b.unitsLost,
      lossAmount: roundMoney(b.lossAmount),
      allCosted: b.allCosted,
    })
  );

  const lossesByProduct: LossByProductRow[] = Array.from(
    lossProductMap.entries()
  )
    .map(([key, e]) => ({
      key,
      productName: e.productName,
      flavorLabel: e.flavorLabel,
      recordCount: e.recordCount,
      unitsLost: e.unitsLost,
      lossAmount: roundMoney(e.lossAmount),
      allCosted: e.allCosted,
    }))
    .sort((a, b) => b.lossAmount - a.lossAmount || b.unitsLost - a.unitsLost);

  // Point-in-time outstanding & overdue Utang balances
  let totalOutstanding = 0;
  let openCount = 0;
  let overdueBalance = 0;
  let overdueCount = 0;

  for (const tx of allOpenCreditTransactions) {
    if (tx.status !== "confirmed" || !tx.is_credit) {
      continue;
    }
    const remaining = calculateRemainingBalance(
      tx.total_revenue,
      tx.amount_paid
    );
    if (remaining <= 0) {
      continue;
    }
    openCount += 1;
    totalOutstanding += remaining;

    const status = getUtangPaymentStatus({
      totalRevenue: tx.total_revenue,
      amountPaid: tx.amount_paid,
      dueDate: tx.due_date,
      todayYmd,
    });
    if (status === "overdue") {
      overdueCount += 1;
      overdueBalance += remaining;
    }
  }

  // Point-in-time Inventory valuation & low-stock overview
  let totalValuation = 0;
  let costedSkuCount = 0;
  let activeSkuCount = 0;
  let totalOnHandUnits = 0;
  let totalAvailableUnits = 0;
  let outOfStockCount = 0;
  let lowStockCount = 0;
  const watchlist: InventoryValuationSnapshot["watchlist"] = [];

  for (const prod of products) {
    if (!prod.is_active) {
      continue;
    }
    activeSkuCount += 1;
    totalOnHandUnits += prod.on_hand_qty;
    totalAvailableUnits += prod.available_qty;

    if (prod.unit_cost !== null) {
      costedSkuCount += 1;
      totalValuation += prod.on_hand_qty * Number(prod.unit_cost);
    }

    const health = getProductStockHealth(prod);
    if (health === "out_of_stock") {
      outOfStockCount += 1;
      watchlist.push({
        id: prod.id,
        name: prod.name,
        flavor: prod.flavor_or_variant,
        availableQty: prod.available_qty,
        onHandQty: prod.on_hand_qty,
        threshold: prod.low_stock_threshold,
        status: "out_of_stock",
      });
    } else if (health === "low_stock") {
      lowStockCount += 1;
      watchlist.push({
        id: prod.id,
        name: prod.name,
        flavor: prod.flavor_or_variant,
        availableQty: prod.available_qty,
        onHandQty: prod.on_hand_qty,
        threshold: prod.low_stock_threshold,
        status: "low_stock",
      });
    }
  }

  watchlist.sort((a, b) => a.availableQty - b.availableQty || a.name.localeCompare(b.name));

  return {
    summary: {
      totalRevenue: roundedRevenue,
      totalCogs: roundedCogs,
      grossProfit: roundedGrossProfit,
      grossMarginPct: calculateGrossProfitMargin(roundedRevenue, roundedGrossProfit),
      transactionCount: transactionsInRange.filter((t) => t.status === "confirmed").length,
      unitsSold,
      allSalesCosted,
      anySalesCosted,
      cashTxCount,
      cashRevenue: roundMoney(cashRevenue),
      utangTxCount,
      utangRevenue: roundMoney(utangRevenue),
      paymentsCollectedInPeriod: roundMoney(paymentsCollectedInPeriod),
      paymentsCollectedCount,
      totalLossesAmount: roundedLosses,
      totalLossesQty,
      lossRecordCount: lossesInRange.length,
      allLossesCosted,
      profitAfterLosses,
      isProfitAfterLossesComplete: allSalesCosted && allLossesCosted,
    },
    dailyRows,
    monthlyRows,
    bestSellers,
    lossesByType,
    lossesByProduct,
    utangSnapshot: {
      totalOutstanding: roundMoney(totalOutstanding),
      openCount,
      overdueBalance: roundMoney(overdueBalance),
      overdueCount,
    },
    inventorySnapshot: {
      totalValuation: roundMoney(totalValuation),
      costedSkuCount,
      activeSkuCount,
      totalOnHandUnits,
      totalAvailableUnits,
      outOfStockCount,
      lowStockCount,
      watchlist,
    },
  };
}
