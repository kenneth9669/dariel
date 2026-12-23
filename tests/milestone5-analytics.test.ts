import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildBusinessReport } from "../src/lib/reports/calculations.ts";
import type {
  Product,
  SaleTransaction,
  SaleTransactionItem,
  StockLoss,
} from "../src/types/database.ts";

describe("Milestone 5 — Business Reports & Performance Analytics", () => {
  it("computes daily/monthly revenue, gross profit, best sellers, cash vs utang, overdue balances, lugi profit after losses, and inventory valuation", () => {
    const products: Product[] = [
      {
        id: "prod-1",
        category_id: "cat-dispo",
        sku: null,
        name: "Sample Disposable",
        brand: null,
        flavor_or_variant: "Strawberry",
        nicotine_strength: null,
        selling_price: 250,
        unit_cost: 150,
        on_hand_qty: 10,
        reserved_qty: 0,
        available_qty: 10,
        low_stock_threshold: 5,
        notes: null,
        is_active: true,
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
      },
      {
        id: "prod-2",
        category_id: "cat-dispo",
        sku: null,
        name: "Sample Disposable",
        brand: null,
        flavor_or_variant: "Mango",
        nicotine_strength: null,
        selling_price: 300,
        unit_cost: 200,
        on_hand_qty: 2,
        reserved_qty: 0,
        available_qty: 2,
        low_stock_threshold: 5,
        notes: null,
        is_active: true,
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
      },
    ];

    const tx1: SaleTransaction & { items: SaleTransactionItem[] } = {
      id: "tx-1",
      transaction_code: "TXN-1",
      idempotency_key: "k-1",
      transaction_date: "2026-12-20T04:00:00Z",
      status: "confirmed",
      payment_method: "cash",
      total_revenue: 500,
      total_cogs: 300,
      gross_profit: 200,
      gross_profit_margin: 40,
      has_complete_cost: true,
      cash_received: 500,
      change_given: 0,
      item_count: 1,
      total_quantity: 2,
      items_summary: "Sample Disposable (2)",
      notes: null,
      customer_id: null,
      customer_name_snapshot: null,
      is_credit: false,
      amount_paid: 500,
      due_date: null,
      fulfillment_type: "delivery",
      fulfillment_status: "Delivered",
      delivery_address: null,
      fulfillment_notes: null,
      fulfilled_at: "2026-12-20T05:00:00Z",
      created_by: "admin",
      created_at: "2026-12-20T04:00:00Z",
      updated_at: "2026-12-20T04:00:00Z",
      items: [
        {
          id: "item-1",
          transaction_id: "tx-1",
          product_id: "prod-1",
          product_name_snapshot: "Sample Disposable",
          brand_snapshot: null,
          variant_snapshot: "Strawberry",
          sku_snapshot: null,
          quantity: 2,
          unit_selling_price: 250,
          unit_cost_price: 150,
          cost_recorded: true,
          line_revenue: 500,
          line_cogs: 300,
          line_gross_profit: 200,
          created_at: "2026-12-20T04:00:00Z",
        },
      ],
    };

    const tx2: SaleTransaction & { items: SaleTransactionItem[] } = {
      ...tx1,
      id: "tx-2",
      transaction_code: "TXN-2",
      idempotency_key: "k-2",
      transaction_date: "2026-12-23T04:00:00Z",
      payment_method: "credit",
      total_revenue: 900,
      total_cogs: 600,
      gross_profit: 300,
      gross_profit_margin: 33.33,
      cash_received: null,
      change_given: null,
      total_quantity: 3,
      is_credit: true,
      customer_id: "cust-1",
      customer_name_snapshot: "Juan",
      amount_paid: 200,
      due_date: "2026-12-21",
      fulfillment_type: "pickup",
      fulfillment_status: "For Pickup",
      items: [
        {
          id: "item-2",
          transaction_id: "tx-2",
          product_id: "prod-2",
          product_name_snapshot: "Sample Disposable",
          brand_snapshot: null,
          variant_snapshot: "Mango",
          sku_snapshot: null,
          quantity: 3,
          unit_selling_price: 300,
          unit_cost_price: 200,
          cost_recorded: true,
          line_revenue: 900,
          line_cogs: 600,
          line_gross_profit: 300,
          created_at: "2026-12-23T04:00:00Z",
        },
      ],
    };

    const losses: StockLoss[] = [
      {
        id: "loss-1",
        loss_code: "LOSS-1",
        idempotency_key: "lk-1",
        product_id: "prod-1",
        product_name_snapshot: "Sample Disposable",
        variant_snapshot: "Strawberry",
        loss_type: "damaged",
        quantity: 1,
        unit_cost_snapshot: 150,
        cost_recorded: true,
        loss_amount: 150,
        reason: "Leaking pod",
        stock_movement_id: "mov-1",
        loss_date: "2026-12-23T06:00:00Z",
        created_by: "admin",
        created_at: "2026-12-23T06:00:00Z",
      },
    ];

    const report = buildBusinessReport({
      transactionsInRange: [tx1, tx2],
      allOpenCreditTransactions: [tx2],
      collectionsInRange: [
        { amount: 200, payment_kind: "utang_collection" },
        { amount: 500, payment_kind: "initial_payment" },
      ],
      lossesInRange: losses,
      products,
      timezone: "Asia/Manila",
      todayYmd: "2026-12-23",
    });

    // Summary: Revenue 1400, Gross Profit 500, Lugi 150, Profit After Losses 350
    assert.equal(report.summary.totalRevenue, 1400);
    assert.equal(report.summary.grossProfit, 500);
    assert.equal(report.summary.totalLossesAmount, 150);
    assert.equal(report.summary.profitAfterLosses, 350);
    assert.equal(report.summary.isProfitAfterLossesComplete, true);

    // Cash vs Utang
    assert.equal(report.summary.cashRevenue, 500);
    assert.equal(report.summary.cashTxCount, 1);
    assert.equal(report.summary.utangRevenue, 900);
    assert.equal(report.summary.utangTxCount, 1);

    // Best Sellers (Mango 900 > Strawberry 500)
    assert.equal(report.bestSellers[0]?.flavorLabel, "Mango");
    assert.equal(report.bestSellers[0]?.revenue, 900);
    assert.equal(report.bestSellers[1]?.flavorLabel, "Strawberry");

    // Daily & Monthly rollups
    assert.equal(report.dailyRows.length, 2);
    assert.equal(report.monthlyRows.length, 1);
    assert.equal(report.monthlyRows[0]?.profitAfterLosses, 350);

    // Overdue Utang (900 - 200 = 700, due 2026-12-21 < today 2026-12-23)
    assert.equal(report.utangSnapshot.totalOutstanding, 700);
    assert.equal(report.utangSnapshot.overdueBalance, 700);
    assert.equal(report.utangSnapshot.overdueCount, 1);

    // Inventory Valuation (10*150 + 2*200 = 1900) & Low Stock (prod-2 = 2 <= 5)
    assert.equal(report.inventorySnapshot.totalValuation, 1900);
    assert.equal(report.inventorySnapshot.lowStockCount, 1);
    assert.equal(report.inventorySnapshot.watchlist[0]?.flavor, "Mango");

    // Payments collected excludes initial_payment & counts only utang_collection
    assert.equal(report.summary.paymentsCollectedInPeriod, 200);
    assert.equal(report.summary.paymentsCollectedCount, 1);

    // Losses by product grouped cleanly
    assert.equal(report.lossesByProduct.length, 1);
    assert.equal(report.lossesByProduct[0]?.flavorLabel, "Strawberry");
    assert.equal(report.lossesByProduct[0]?.lossAmount, 150);
    assert.equal(report.lossesByProduct[0]?.unitsLost, 1);
  });
});
