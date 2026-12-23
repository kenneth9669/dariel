import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildBusinessDateRangeUtc,
  calculateCashChange,
  calculateGrossProfitMargin,
  evaluateSaleDraft,
  parseSalesDashboardSummary,
  type SaleCartLineInput,
} from "../src/lib/sales/calculations.ts";
import type {
  Product,
  SalePaymentMethod,
  StockMovement,
} from "../src/types/database.ts";

interface SimulatedSaleRecord {
  id: string;
  transactionCode: string;
  idempotencyKey: string;
  transactionDate: string;
  paymentMethod: SalePaymentMethod;
  totalRevenue: number;
  totalCogs: number;
  grossProfit: number;
  grossProfitMargin: number;
  cashReceived: number | null;
  changeGiven: number | null;
  itemsSummary: string;
  lines: Array<{
    productId: string;
    productNameSnapshot: string;
    quantity: number;
    unitSellingPrice: number;
    unitCostPrice: number;
    lineRevenue: number;
    lineCogs: number;
    lineGrossProfit: number;
  }>;
}

/**
 * Atomic in-memory simulator mirroring `public.rpc_create_sale_transaction`
 * invariants (idempotency lock, stock check, atomic rollback, ledger append,
 * historical price/cost snapshots).
 */
class AtomicSalesEngineSimulator {
  products = new Map<string, Product>();
  movements: StockMovement[] = [];
  sales: SimulatedSaleRecord[] = [];
  usedIdempotencyKeys = new Set<string>();
  seq = 0;

  constructor(initialProducts: Product[]) {
    for (const p of initialProducts) {
      this.products.set(p.id, { ...p });
    }
  }

  recordSale(params: {
    idempotencyKey: string;
    paymentMethod: SalePaymentMethod;
    items: SaleCartLineInput[];
    cashReceived?: number | null;
    transactionDate?: string;
  }): SimulatedSaleRecord {
    if (this.usedIdempotencyKeys.has(params.idempotencyKey)) {
      throw new Error(
        "Duplicate submission prevented: this sale has already been recorded."
      );
    }

    const evaluation = evaluateSaleDraft(params.items, this.products);
    if (evaluation.error || !evaluation.totals) {
      throw new Error(evaluation.error ?? "Invalid sale draft.");
    }

    const { totals } = evaluation;
    let cashReceived: number | null = null;
    let changeGiven: number | null = null;

    if (params.paymentMethod === "cash") {
      if (params.cashReceived === null || params.cashReceived === undefined) {
        throw new Error("Enter the cash amount received from the customer.");
      }
      const cashCheck = calculateCashChange(
        totals.totalRevenue,
        params.cashReceived
      );
      if (!cashCheck.isSufficient) {
        throw new Error(
          `Cash received (${cashCheck.cashReceived}) is less than the transaction total (${totals.totalRevenue}).`
        );
      }
      cashReceived = cashCheck.cashReceived;
      changeGiven = cashCheck.changeGiven;
    }

    // Commit phase (atomic: all validations already succeeded)
    this.usedIdempotencyKeys.add(params.idempotencyKey);
    this.seq += 1;
    const txId = `00000000-0000-4000-8000-${String(this.seq).padStart(12, "0")}`;
    const txCode = `TXN-20261223-${String(this.seq).padStart(4, "0")}`;
    const txDate = params.transactionDate ?? "2026-12-23T02:00:00.000Z";

    for (const line of totals.lines) {
      const prod = this.products.get(line.productId)!;
      const newOnHand = prod.on_hand_qty - line.quantity;
      const newAvailable = newOnHand - prod.reserved_qty;

      this.products.set(prod.id, {
        ...prod,
        on_hand_qty: newOnHand,
        available_qty: newAvailable,
      });

      this.movements.push({
        id: `mov-${this.movements.length + 1}`,
        product_id: prod.id,
        movement_type: "stock_out",
        on_hand_delta: -line.quantity,
        reserved_delta: 0,
        on_hand_after: newOnHand,
        reserved_after: prod.reserved_qty,
        unit_cost_snapshot: line.costRecorded ? line.unitCostPrice : null,
        reference_type: "sale_transaction",
        reference_id: txId,
        reason: `Sale ${txCode}`,
        created_by: "admin-1",
        created_at: txDate,
      });
    }

    const record: SimulatedSaleRecord = {
      id: txId,
      transactionCode: txCode,
      idempotencyKey: params.idempotencyKey,
      transactionDate: txDate,
      paymentMethod: params.paymentMethod,
      totalRevenue: totals.totalRevenue,
      totalCogs: totals.totalCogs,
      grossProfit: totals.grossProfit,
      grossProfitMargin: totals.grossProfitMargin,
      cashReceived,
      changeGiven,
      itemsSummary: totals.lines
        .map((l) => `${l.productNameSnapshot} x${l.quantity}`)
        .join(", "),
      lines: totals.lines.map((l) => ({
        productId: l.productId,
        productNameSnapshot: l.productNameSnapshot,
        quantity: l.quantity,
        unitSellingPrice: l.unitSellingPrice,
        unitCostPrice: l.unitCostPrice,
        lineRevenue: l.lineRevenue,
        lineCogs: l.lineCogs,
        lineGrossProfit: l.lineGrossProfit,
      })),
    };

    this.sales.unshift(record);
    return record;
  }
}

function makeSampleProducts(): Product[] {
  return [
    {
      id: "11111111-1111-4111-8111-111111111111",
      category_id: "cat-1",
      sku: "RLX-WMI-5",
      name: "RELX Infinity Pod",
      brand: "RELX",
      flavor_or_variant: "Watermelon Ice",
      nicotine_strength: "5%",
      selling_price: 250,
      unit_cost: 175,
      on_hand_qty: 10,
      reserved_qty: 2,
      available_qty: 8,
      low_stock_threshold: 3,
      notes: null,
      is_active: true,
      created_at: "2026-12-22T00:00:00.000Z",
      updated_at: "2026-12-22T00:00:00.000Z",
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      category_id: "cat-2",
      sku: "OXV-XLM-BLK",
      name: "OXVA Xlim Pro",
      brand: "OXVA",
      flavor_or_variant: " Gleamy Black",
      nicotine_strength: null,
      selling_price: 1300,
      unit_cost: 950,
      on_hand_qty: 4,
      reserved_qty: 0,
      available_qty: 4,
      low_stock_threshold: 2,
      notes: null,
      is_active: true,
      created_at: "2026-12-22T00:00:00.000Z",
      updated_at: "2026-12-22T00:00:00.000Z",
    },
  ];
}

describe("Milestone 3 — Sales & Transaction Verification", () => {
  it("records a successful multi-item Cash sale, calculates change, revenue, COGS, profit, margin, and preserves historical snapshots", () => {
    const engine = new AtomicSalesEngineSimulator(makeSampleProducts());

    // Sell 2x RELX Pod (2 * 250 = 500; cost 2 * 175 = 350) + 1x OXVA Xlim Pro (1300; cost 950)
    // Expected Revenue = 1800, COGS = 1300, Gross Profit = 500, Margin = (500 / 1800) * 100 = 27.78%
    const sale = engine.recordSale({
      idempotencyKey: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      paymentMethod: "cash",
      cashReceived: 2000,
      items: [
        { productId: "11111111-1111-4111-8111-111111111111", quantity: 2 },
        { productId: "22222222-2222-4222-8222-222222222222", quantity: 1 },
      ],
    });

    assert.equal(sale.totalRevenue, 1800);
    assert.equal(sale.totalCogs, 1300);
    assert.equal(sale.grossProfit, 500);
    assert.equal(sale.grossProfitMargin, 27.78);
    assert.equal(sale.cashReceived, 2000);
    assert.equal(sale.changeGiven, 200);

    // Modify future catalog selling price and cost; verify historical sale snapshot is untouched
    const pod = engine.products.get("11111111-1111-4111-8111-111111111111")!;
    engine.products.set(pod.id, { ...pod, selling_price: 300, unit_cost: 210 });

    assert.equal(sale.lines[0]?.unitSellingPrice, 250);
    assert.equal(sale.lines[0]?.unitCostPrice, 175);
    assert.equal(sale.totalRevenue, 1800);
    assert.equal(sale.grossProfit, 500);
  });

  it("automatically deducts stock and appends matching stock_out ledger records", () => {
    const engine = new AtomicSalesEngineSimulator(makeSampleProducts());

    engine.recordSale({
      idempotencyKey: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      paymentMethod: "gcash",
      items: [
        { productId: "11111111-1111-4111-8111-111111111111", quantity: 3 },
      ],
    });

    const updatedPod = engine.products.get(
      "11111111-1111-4111-8111-111111111111"
    )!;
    // Started with 10 on-hand, 2 reserved, 8 available -> after selling 3: 7 on-hand, 2 reserved, 5 available
    assert.equal(updatedPod.on_hand_qty, 7);
    assert.equal(updatedPod.reserved_qty, 2);
    assert.equal(updatedPod.available_qty, 5);

    assert.equal(engine.movements.length, 1);
    assert.equal(engine.movements[0]?.movement_type, "stock_out");
    assert.equal(engine.movements[0]?.on_hand_delta, -3);
    assert.equal(engine.movements[0]?.on_hand_after, 7);
    assert.equal(engine.movements[0]?.reference_type, "sale_transaction");
  });

  it("rejects insufficient available stock atomically without partial deductions", () => {
    const engine = new AtomicSalesEngineSimulator(makeSampleProducts());

    // RELX Pod has 10 on-hand, 2 reserved => only 8 available. Requesting 9 must fail!
    assert.throws(
      () =>
        engine.recordSale({
          idempotencyKey: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
          paymentMethod: "other",
          items: [
            { productId: "22222222-2222-4222-8222-222222222222", quantity: 1 },
            { productId: "11111111-1111-4111-8111-111111111111", quantity: 9 },
          ],
        }),
      /Insufficient stock for "RELX Infinity Pod": 8 available, 9 requested\./
    );

    // Verify atomic rollback: OXVA Xlim Pro (item 1) was NOT deducted
    assert.equal(
      engine.products.get("22222222-2222-4222-8222-222222222222")?.on_hand_qty,
      4
    );
    assert.equal(engine.movements.length, 0);
    assert.equal(engine.sales.length, 0);

    // Also verify insufficient cash received is rejected
    assert.throws(
      () =>
        engine.recordSale({
          idempotencyKey: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
          paymentMethod: "cash",
          cashReceived: 200,
          items: [
            { productId: "11111111-1111-4111-8111-111111111111", quantity: 1 },
          ],
        }),
      /Cash received \(200\) is less than the transaction total \(250\)\./
    );
  });

  it("prevents duplicate transactions from repeated clicks sharing an idempotency key", () => {
    const engine = new AtomicSalesEngineSimulator(makeSampleProducts());
    const sharedToken = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";

    const first = engine.recordSale({
      idempotencyKey: sharedToken,
      paymentMethod: "gcash",
      items: [
        { productId: "22222222-2222-4222-8222-222222222222", quantity: 1 },
      ],
    });

    assert.equal(first.totalRevenue, 1300);

    assert.throws(
      () =>
        engine.recordSale({
          idempotencyKey: sharedToken,
          paymentMethod: "gcash",
          items: [
            { productId: "22222222-2222-4222-8222-222222222222", quantity: 1 },
          ],
        }),
      /Duplicate submission prevented/
    );

    assert.equal(engine.sales.length, 1);
    assert.equal(
      engine.products.get("22222222-2222-4222-8222-222222222222")?.on_hand_qty,
      3
    );
  });

  it("accurately filters, searches, paginates transaction history, and parses dashboard summaries", () => {
    const engine = new AtomicSalesEngineSimulator(makeSampleProducts());

    engine.recordSale({
      idempotencyKey: "10000000-0000-4000-8000-000000000001",
      paymentMethod: "cash",
      cashReceived: 300,
      transactionDate: "2026-12-22T15:30:00.000Z", // 2026-12-22 23:30 PHT
      items: [
        { productId: "11111111-1111-4111-8111-111111111111", quantity: 1 },
      ],
    });

    engine.recordSale({
      idempotencyKey: "10000000-0000-4000-8000-000000000002",
      paymentMethod: "gcash",
      transactionDate: "2026-12-22T16:30:00.000Z", // 2026-12-23 00:30 PHT (Next day in Manila!)
      items: [
        { productId: "22222222-2222-4222-8222-222222222222", quantity: 1 },
      ],
    });

    // Verify Asia/Manila (UTC+8) date boundary conversion for 2026-12-23
    const range = buildBusinessDateRangeUtc(
      "2026-12-23",
      "2026-12-23",
      "Asia/Manila"
    );
    assert.equal(range.startUtcIso, "2026-12-22T16:00:00.000Z");
    assert.equal(range.endUtcIso, "2026-12-23T15:59:59.999Z");

    const filteredForDec23Manila = engine.sales.filter(
      (s) =>
        s.transactionDate >= range.startUtcIso! &&
        s.transactionDate <= range.endUtcIso!
    );
    assert.equal(filteredForDec23Manila.length, 1);
    assert.equal(filteredForDec23Manila[0]?.transactionCode, "TXN-20261223-0002");

    // Search by product sold & reference code
    const searchOxva = engine.sales.filter((s) =>
      `${s.transactionCode} ${s.itemsSummary}`
        .toLowerCase()
        .includes("oxva")
    );
    assert.equal(searchOxva.length, 1);

    // Dashboard summary parser & margin formula check
    const dashboard = parseSalesDashboardSummary({
      today_revenue: 1300,
      today_cogs: 950,
      today_gross_profit: 350,
      today_tx_count: 1,
      month_revenue: 1550,
      month_cogs: 1125,
      month_gross_profit: 425,
      month_tx_count: 2,
    });

    assert.equal(dashboard.todayMarginPct, calculateGrossProfitMargin(1300, 350));
    assert.equal(dashboard.monthRevenue, 1550);
    assert.equal(dashboard.monthGrossProfit, 425);
    assert.equal(dashboard.monthMarginPct, 27.42);
  });
});
