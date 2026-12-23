import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  calculateRemainingBalance,
  evaluatePurchaseDraft,
  getUtangPaymentStatus,
  isValidFulfillmentTransition,
  parseBusinessPerformanceSummary,
} from "../src/lib/finance/calculations.ts";
import {
  calculateCashChange,
  evaluateSaleDraft,
  isValidCashPaymentMethod,
  roundMoney,
  type SaleCartLineInput,
} from "../src/lib/sales/calculations.ts";
import type {
  CashPaymentMethod,
  Customer,
  CustomerPayment,
  FulfillmentStatus,
  FulfillmentType,
  Product,
  Purchase,
  PurchaseStatus,
  StockMovement,
} from "../src/types/database.ts";

interface SimSaleTx {
  id: string;
  transactionCode: string;
  idempotencyKey: string;
  customerId: string | null;
  isCredit: boolean;
  totalRevenue: number;
  totalCogs: number;
  grossProfit: number;
  amountPaid: number;
  dueDate: string | null;
  fulfillmentType: FulfillmentType;
  fulfillmentStatus: FulfillmentStatus | null;
  fulfilledAt: string | null;
  hasCompleteCost: boolean;
}

/**
 * Atomic simulator mirroring Milestone 4 RPC invariants (`rpc_create_sale_transaction_v2`,
 * `rpc_record_utang_payment`, `rpc_update_fulfillment_status`, `rpc_create_purchase`,
 * and `rpc_receive_purchase`) plus continuous stock movement ledger reconciliation.
 */
class FinancialSystemSimulator {
  products = new Map<string, Product>();
  customers = new Map<string, Customer>();
  sales = new Map<string, SimSaleTx>();
  payments: CustomerPayment[] = [];
  purchases = new Map<
    string,
    Purchase & {
      items: Array<{ productId: string; quantity: number; unitCost: number }>;
    }
  >();
  movements: StockMovement[] = [];
  usedSaleKeys = new Set<string>();
  usedPaymentKeys = new Set<string>();
  usedPurchaseKeys = new Set<string>();
  usedReceiveKeys = new Set<string>();
  seq = 0;

  constructor(initialProducts: Product[], initialCustomers: Customer[]) {
    for (const p of initialProducts) {
      this.products.set(p.id, { ...p });
      if (p.on_hand_qty > 0 || p.reserved_qty > 0) {
        this.movements.push({
          id: `mov-init-${p.id}`,
          product_id: p.id,
          movement_type: "stock_in",
          on_hand_delta: p.on_hand_qty,
          reserved_delta: p.reserved_qty,
          on_hand_after: p.on_hand_qty,
          reserved_after: p.reserved_qty,
          unit_cost_snapshot: p.unit_cost,
          reference_type: "manual",
          reference_id: null,
          reason: "Initial fixture stock",
          created_by: "admin-1",
          created_at: "2026-12-22T00:00:00.000Z",
        });
      }
    }
    for (const c of initialCustomers) {
      this.customers.set(c.id, { ...c });
    }
  }

  createSaleV2(params: {
    idempotencyKey: string;
    items: SaleCartLineInput[];
    paymentMethod: CashPaymentMethod | "credit";
    cashReceived?: number | null;
    customerId?: string | null;
    isCredit?: boolean;
    initialPayment?: number | null;
    dueDate?: string | null;
    fulfillmentType?: FulfillmentType;
  }): SimSaleTx {
    if (this.usedSaleKeys.has(params.idempotencyKey)) {
      throw new Error("Duplicate submission prevented.");
    }
    const isCredit = Boolean(params.isCredit);
    if (isCredit && !params.customerId) {
      throw new Error(
        "A customer must be selected for credit (utang) transactions."
      );
    }

    const evaluation = evaluateSaleDraft(params.items, this.products);
    if (evaluation.error || !evaluation.totals) {
      throw new Error(evaluation.error ?? "Invalid sale draft.");
    }

    const totals = evaluation.totals;
    const amountPaid = isCredit
      ? roundMoney(params.initialPayment ?? 0)
      : totals.totalRevenue;

    if (amountPaid < 0 || amountPaid > totals.totalRevenue) {
      throw new Error("Initial payment out of bounds.");
    }

    if (amountPaid > 0 && !isValidCashPaymentMethod(params.paymentMethod)) {
      throw new Error("Only Cash payments are accepted.");
    }

    if (params.paymentMethod === "cash" && amountPaid > 0) {
      const cashCheck = calculateCashChange(
        amountPaid,
        params.cashReceived ?? -1
      );
      if (!cashCheck.isSufficient) {
        throw new Error("Cash received is less than amount due.");
      }
    }

    const fulfillmentType = params.fulfillmentType ?? "delivery";
    if (fulfillmentType !== "delivery" && fulfillmentType !== "pickup") {
      throw new Error("Select a valid fulfillment type (Delivery or Pickup).");
    }
    const fulfillmentStatus: FulfillmentStatus =
      fulfillmentType === "delivery" ? "To Deliver" : "For Pickup";

    this.usedSaleKeys.add(params.idempotencyKey);
    this.seq += 1;
    const txId = `tx-${this.seq}`;
    const txCode = `TXN-20261223-${String(this.seq).padStart(4, "0")}`;

    for (const line of totals.lines) {
      const prod = this.products.get(line.productId)!;
      const newOnHand = prod.on_hand_qty - line.quantity;
      this.products.set(prod.id, {
        ...prod,
        on_hand_qty: newOnHand,
        available_qty: newOnHand - prod.reserved_qty,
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
        created_at: "2026-12-23T01:00:00.000Z",
      });
    }

    if (params.customerId && amountPaid > 0) {
      this.payments.push({
        id: `pay-${this.payments.length + 1}`,
        payment_code: `PAY-20261223-${String(this.payments.length + 1).padStart(4, "0")}`,
        idempotency_key: params.idempotencyKey,
        transaction_id: txId,
        customer_id: params.customerId,
        payment_kind: "initial_payment",
        amount: amountPaid,
        payment_method:
          params.paymentMethod === "credit" ? "cash" : params.paymentMethod,
        paid_at: "2026-12-23T01:00:00.000Z",
        notes: "Initial payment",
        created_by: "admin-1",
        created_at: "2026-12-23T01:00:00.000Z",
      });
    }

    const tx: SimSaleTx = {
      id: txId,
      transactionCode: txCode,
      idempotencyKey: params.idempotencyKey,
      customerId: params.customerId ?? null,
      isCredit,
      totalRevenue: totals.totalRevenue,
      totalCogs: totals.totalCogs,
      grossProfit: totals.grossProfit,
      amountPaid,
      dueDate: isCredit ? (params.dueDate ?? null) : null,
      fulfillmentType,
      fulfillmentStatus,
      fulfilledAt: null,
      hasCompleteCost: totals.hasCompleteCost,
    };
    this.sales.set(txId, tx);
    return tx;
  }

  recordUtangPayment(params: {
    idempotencyKey: string;
    transactionId: string;
    amount: number;
    paymentMethod: CashPaymentMethod;
  }): { remainingBalance: number } {
    if (this.usedPaymentKeys.has(params.idempotencyKey)) {
      throw new Error(
        "Duplicate payment prevented: this payment has already been recorded."
      );
    }
    const tx = this.sales.get(params.transactionId);
    if (!tx) {
      throw new Error("Transaction not found.");
    }
    if (!tx.customerId) {
      throw new Error("Transaction has no linked customer.");
    }
    const remaining = calculateRemainingBalance(tx.totalRevenue, tx.amountPaid);
    const payAmt = roundMoney(params.amount);
    if (payAmt <= 0) {
      throw new Error("Payment amount must be greater than zero.");
    }
    if (payAmt > remaining) {
      throw new Error(
        `Overpayment prevented: payment (${payAmt}) exceeds remaining balance (${remaining}).`
      );
    }

    this.usedPaymentKeys.add(params.idempotencyKey);
    const newPaid = roundMoney(tx.amountPaid + payAmt);
    tx.amountPaid = newPaid;

    this.payments.push({
      id: `pay-${this.payments.length + 1}`,
      payment_code: `PAY-20261223-${String(this.payments.length + 1).padStart(4, "0")}`,
      idempotency_key: params.idempotencyKey,
      transaction_id: tx.id,
      customer_id: tx.customerId,
      payment_kind: "utang_collection",
      amount: payAmt,
      payment_method: params.paymentMethod,
      paid_at: "2026-12-23T02:00:00.000Z",
      notes: null,
      created_by: "admin-1",
      created_at: "2026-12-23T02:00:00.000Z",
    });

    return {
      remainingBalance: calculateRemainingBalance(tx.totalRevenue, newPaid),
    };
  }

  updateFulfillmentStatus(
    transactionId: string,
    nextStatus: FulfillmentStatus
  ): SimSaleTx {
    const tx = this.sales.get(transactionId);
    if (!tx) {
      throw new Error("Transaction not found.");
    }
    if (!isValidFulfillmentTransition(tx.fulfillmentType, nextStatus)) {
      throw new Error("Invalid fulfillment transition.");
    }
    tx.fulfillmentStatus = nextStatus;
    tx.fulfilledAt =
      nextStatus === "Delivered" || nextStatus === "Picked Up"
        ? "2026-12-23T03:00:00.000Z"
        : null;
    return tx;
  }

  createPurchase(params: {
    idempotencyKey: string;
    items: Array<{ productId: string; quantity: number; unitCost: number }>;
    receiveImmediately?: boolean;
  }): Purchase {
    if (this.usedPurchaseKeys.has(params.idempotencyKey)) {
      throw new Error("Duplicate purchase prevented.");
    }
    const evalRes = evaluatePurchaseDraft(params.items);
    if (evalRes.error) {
      throw new Error(evalRes.error);
    }

    this.usedPurchaseKeys.add(params.idempotencyKey);
    this.seq += 1;
    const poId = `po-${this.seq}`;
    const poCode = `PUR-20261223-${String(this.seq).padStart(4, "0")}`;
    const po: Purchase & {
      items: Array<{ productId: string; quantity: number; unitCost: number }>;
    } = {
      id: poId,
      purchase_code: poCode,
      idempotency_key: params.idempotencyKey,
      supplier_id: "sup-1",
      supplier_name_snapshot: "Metro Vape",
      status: "ordered" as PurchaseStatus,
      purchase_date: "2026-12-23T01:00:00.000Z",
      received_at: null,
      received_idempotency_key: null,
      total_cost: evalRes.totalCost,
      item_count: params.items.length,
      total_quantity: evalRes.totalQuantity,
      items_summary: "Restock",
      notes: null,
      created_by: "admin-1",
      created_at: "2026-12-23T01:00:00.000Z",
      updated_at: "2026-12-23T01:00:00.000Z",
      items: params.items,
    };

    this.purchases.set(poId, po);

    if (params.receiveImmediately) {
      this.receivePurchase(poId, params.idempotencyKey);
    }

    return po;
  }

  receivePurchase(purchaseId: string, idempotencyKey: string) {
    if (this.usedReceiveKeys.has(idempotencyKey)) {
      throw new Error(
        "Duplicate receive prevented: this stock receipt has already been processed."
      );
    }
    const po = this.purchases.get(purchaseId);
    if (!po) {
      throw new Error("Purchase order not found.");
    }
    if (po.status === "received") {
      throw new Error(`Purchase ${po.purchase_code} has already been received.`);
    }

    this.usedReceiveKeys.add(idempotencyKey);

    for (const item of po.items) {
      const prod = this.products.get(item.productId)!;
      const newCost =
        prod.on_hand_qty === 0 || prod.unit_cost === null
          ? roundMoney(item.unitCost)
          : roundMoney(
              (prod.on_hand_qty * prod.unit_cost +
                item.quantity * item.unitCost) /
                (prod.on_hand_qty + item.quantity)
            );
      const newOnHand = prod.on_hand_qty + item.quantity;

      this.products.set(prod.id, {
        ...prod,
        on_hand_qty: newOnHand,
        available_qty: newOnHand - prod.reserved_qty,
        unit_cost: newCost,
      });

      this.movements.push({
        id: `mov-${this.movements.length + 1}`,
        product_id: prod.id,
        movement_type: "stock_in",
        on_hand_delta: item.quantity,
        reserved_delta: 0,
        on_hand_after: newOnHand,
        reserved_after: prod.reserved_qty,
        unit_cost_snapshot: roundMoney(item.unitCost),
        reference_type: "purchase",
        reference_id: po.id,
        reason: `Purchase receipt ${po.purchase_code}`,
        created_by: "admin-1",
        created_at: "2026-12-23T02:00:00.000Z",
      });
    }

    po.status = "received";
    po.received_at = "2026-12-23T02:00:00.000Z";
    po.received_idempotency_key = idempotencyKey;
  }

  verifyLedgerReconciliation() {
    for (const prod of this.products.values()) {
      const sumOnHand = this.movements
        .filter((m) => m.product_id === prod.id)
        .reduce((acc, m) => acc + m.on_hand_delta, 0);
      const sumReserved = this.movements
        .filter((m) => m.product_id === prod.id)
        .reduce((acc, m) => acc + m.reserved_delta, 0);
      assert.equal(prod.on_hand_qty, sumOnHand);
      assert.equal(prod.reserved_qty, sumReserved);
    }
  }
}

function makeFixture() {
  const products: Product[] = [
    {
      id: "prod-1",
      category_id: "cat-1",
      sku: "RLX-1",
      name: "RELX Pod",
      brand: "RELX",
      flavor_or_variant: "Mint",
      nicotine_strength: "3%",
      selling_price: 250,
      unit_cost: 150,
      on_hand_qty: 10,
      reserved_qty: 0,
      available_qty: 10,
      low_stock_threshold: 3,
      notes: null,
      is_active: true,
      created_at: "2026-12-22T00:00:00.000Z",
      updated_at: "2026-12-22T00:00:00.000Z",
    },
    {
      id: "prod-2",
      category_id: "cat-1",
      sku: "OXV-1",
      name: "OXVA Xlim",
      brand: "OXVA",
      flavor_or_variant: "Black",
      nicotine_strength: null,
      selling_price: 1200,
      unit_cost: null, // Intentionally uncosted to test cost guardrail
      on_hand_qty: 5,
      reserved_qty: 0,
      available_qty: 5,
      low_stock_threshold: 2,
      notes: null,
      is_active: true,
      created_at: "2026-12-22T00:00:00.000Z",
      updated_at: "2026-12-22T00:00:00.000Z",
    },
  ];

  const customers: Customer[] = [
    {
      id: "cust-1",
      name: "Juan Dela Cruz",
      contact_number: "09171234567",
      address: "Makati City",
      notes: null,
      is_active: true,
      created_at: "2026-12-22T00:00:00.000Z",
      updated_at: "2026-12-22T00:00:00.000Z",
    },
  ];

  return new FinancialSystemSimulator(products, customers);
}

describe("Milestone 4 — Financial Tracking & Business Management", () => {
  it("requires a customer for credit sales, handles partial & full payments, prevents overpayment and duplicate payments", () => {
    const sim = makeFixture();

    // Credit sale without customer must fail
    assert.throws(
      () =>
        sim.createSaleV2({
          idempotencyKey: "k-fail-no-cust",
          items: [{ productId: "prod-1", quantity: 2 }],
          paymentMethod: "credit",
          isCredit: true,
        }),
      /customer must be selected/
    );

    // Create partial credit sale: 4x RELX Pod = 1000 revenue, 600 COGS, 400 GP; 300 initial cash paid
    const tx = sim.createSaleV2({
      idempotencyKey: "k-sale-credit-1",
      items: [{ productId: "prod-1", quantity: 4 }],
      paymentMethod: "cash",
      cashReceived: 500,
      customerId: "cust-1",
      isCredit: true,
      initialPayment: 300,
      dueDate: "2026-12-20",
    });

    assert.equal(tx.totalRevenue, 1000);
    assert.equal(tx.amountPaid, 300);
    assert.equal(calculateRemainingBalance(tx.totalRevenue, tx.amountPaid), 700);
    assert.equal(
      getUtangPaymentStatus({
        totalRevenue: tx.totalRevenue,
        amountPaid: tx.amountPaid,
        dueDate: tx.dueDate,
        todayYmd: "2026-12-23",
      }),
      "overdue"
    );

    // Cash-only validation guard
    assert.equal(isValidCashPaymentMethod("cash"), true);
    assert.equal(isValidCashPaymentMethod("gcash"), false);
    assert.equal(isValidCashPaymentMethod("other"), false);

    // Partial payment of 200 (remaining becomes 500)
    const p1 = sim.recordUtangPayment({
      idempotencyKey: "k-pay-1",
      transactionId: tx.id,
      amount: 200,
      paymentMethod: "cash",
    });
    assert.equal(p1.remainingBalance, 500);

    // Duplicate payment with same idempotency key must be rejected
    assert.throws(
      () =>
        sim.recordUtangPayment({
          idempotencyKey: "k-pay-1",
          transactionId: tx.id,
          amount: 200,
          paymentMethod: "cash",
        }),
      /Duplicate payment prevented/
    );

    // Overpayment of 600 when remaining is 500 must be rejected
    assert.throws(
      () =>
        sim.recordUtangPayment({
          idempotencyKey: "k-pay-over",
          transactionId: tx.id,
          amount: 600,
          paymentMethod: "cash",
        }),
      /Overpayment prevented/
    );

    // Full settlement of remaining 500 -> Paid, 0 remaining, revenue & stock unchanged
    const p2 = sim.recordUtangPayment({
      idempotencyKey: "k-pay-2",
      transactionId: tx.id,
      amount: 500,
      paymentMethod: "cash",
    });
    assert.equal(p2.remainingBalance, 0);
    assert.equal(
      getUtangPaymentStatus({
        totalRevenue: tx.totalRevenue,
        amountPaid: tx.amountPaid,
        dueDate: tx.dueDate,
        todayYmd: "2026-12-23",
      }),
      "paid"
    );
    assert.equal(tx.totalRevenue, 1000);
    assert.equal(sim.products.get("prod-1")?.on_hand_qty, 6);
    sim.verifyLedgerReconciliation();
  });

  it("tracks Delivery and Pickup statuses independently of payment status", () => {
    const sim = makeFixture();

    // Unpaid credit delivery order
    const deliveryTx = sim.createSaleV2({
      idempotencyKey: "k-del-1",
      items: [{ productId: "prod-1", quantity: 1 }],
      paymentMethod: "credit",
      customerId: "cust-1",
      isCredit: true,
      initialPayment: 0,
      fulfillmentType: "delivery",
    });

    assert.equal(deliveryTx.fulfillmentStatus, "To Deliver");
    sim.updateFulfillmentStatus(deliveryTx.id, "Delivered");
    assert.equal(deliveryTx.fulfillmentStatus, "Delivered");
    assert.ok(deliveryTx.fulfilledAt);
    // Payment remains unpaid
    assert.equal(deliveryTx.amountPaid, 0);

    // Walk-in is rejected for new sales
    assert.throws(
      () =>
        sim.createSaleV2({
          idempotencyKey: "k-walkin-rejected",
          items: [{ productId: "prod-1", quantity: 1 }],
          paymentMethod: "cash",
          cashReceived: 250,
          fulfillmentType: "walk_in",
        }),
      /Delivery or Pickup/
    );

    // Paid pickup order (Cash only)
    const pickupTx = sim.createSaleV2({
      idempotencyKey: "k-pick-1",
      items: [{ productId: "prod-1", quantity: 1 }],
      paymentMethod: "cash",
      cashReceived: 300,
      customerId: "cust-1",
      isCredit: false,
      fulfillmentType: "pickup",
    });

    assert.equal(pickupTx.fulfillmentStatus, "For Pickup");
    assert.equal(pickupTx.amountPaid, 250);
    sim.updateFulfillmentStatus(pickupTx.id, "Picked Up");
    assert.equal(pickupTx.fulfillmentStatus, "Picked Up");
    sim.verifyLedgerReconciliation();
  });

  it("keeps ordered purchases out of stock until received, updates MWAC, prevents duplicate receiving, and reconciles ledger", () => {
    const sim = makeFixture();

    // Ordered purchase does NOT increase stock yet
    const po = sim.createPurchase({
      idempotencyKey: "k-po-1",
      items: [{ productId: "prod-1", quantity: 10, unitCost: 170 }],
      receiveImmediately: false,
    });
    assert.equal(po.status, "ordered");
    assert.equal(sim.products.get("prod-1")?.on_hand_qty, 10);

    // Receive stock: (10 * 150 + 10 * 170) / 20 = 160 MWAC
    sim.receivePurchase(po.id, "k-rec-1");
    assert.equal(sim.products.get("prod-1")?.on_hand_qty, 20);
    assert.equal(sim.products.get("prod-1")?.unit_cost, 160);

    // Duplicate receive prevented
    assert.throws(
      () => sim.receivePurchase(po.id, "k-rec-1"),
      /Duplicate receive prevented/
    );
    assert.throws(
      () => sim.receivePurchase(po.id, "k-rec-2"),
      /already been received/
    );

    // Receiving uncosted product (prod-2) initializes its unit_cost without treating prior cost as 0
    sim.createPurchase({
      idempotencyKey: "k-po-2",
      items: [{ productId: "prod-2", quantity: 5, unitCost: 850 }],
      receiveImmediately: true,
    });
    assert.equal(sim.products.get("prod-2")?.on_hand_qty, 10);
    // Notice: if prior 5 units had NULL cost, wait: in fixture prod-2 has on_hand_qty = 5 and unit_cost = null -> MWAC sets to 850
    assert.equal(sim.products.get("prod-2")?.unit_cost, 850);

    sim.verifyLedgerReconciliation();
  });

  it("preserves missing-cost guardrails on sales and parses business performance dashboard summary accurately", () => {
    const sim = makeFixture();

    // Sell uncosted prod-2 (selling_price 1200, unit_cost null)
    const uncostedSale = sim.createSaleV2({
      idempotencyKey: "k-uncosted-1",
      items: [{ productId: "prod-2", quantity: 1 }],
      paymentMethod: "cash",
      cashReceived: 1200,
    });

    assert.equal(uncostedSale.hasCompleteCost, false);
    assert.equal(uncostedSale.totalRevenue, 1200);

    const summary = parseBusinessPerformanceSummary({
      today_revenue: 2200,
      today_cogs: 600,
      today_gross_profit: 1600,
      today_tx_count: 2,
      today_all_costed: false,
      today_any_costed: true,
      month_revenue: 5000,
      month_cogs: 3000,
      month_gross_profit: 2000,
      month_tx_count: 5,
      month_all_costed: true,
      month_any_costed: true,
      total_outstanding_utang: 700,
      open_utang_count: 1,
      overdue_utang_balance: 700,
      overdue_utang_count: 1,
      collections_today: 200,
      collections_month: 500,
      pending_deliveries: 2,
      pending_pickups: 1,
      purchase_costs_month: 1700,
      purchase_costs_all_time: 4200,
      pending_purchases_count: 1,
      inventory_valuation: 3200,
      costed_products_count: 1,
      active_products_count: 2,
      losses_today: 150,
      losses_month: 450,
      losses_count_month: 2,
      losses_all_costed_month: true,
      active_lugi_qty: 1,
      active_lugi_amount: 150,
    });

    assert.equal(summary.todayRevenue, 2200);
    assert.equal(summary.todayAllCosted, false);
    assert.equal(summary.totalOutstandingUtang, 700);
    assert.equal(summary.overdueUtangBalance, 700);
    assert.equal(summary.collectionsToday, 200);
    assert.equal(summary.collectionsMonth, 500);
    assert.equal(summary.pendingDeliveries, 2);
    assert.equal(summary.pendingPickups, 1);
    assert.equal(summary.purchaseCostsMonth, 1700);
    assert.equal(summary.inventoryValuation, 3200);
    assert.equal(summary.costedProductsCount, 1);
    assert.equal(summary.activeProductsCount, 2);
    assert.equal(summary.lossesToday, 150);
    assert.equal(summary.lossesMonth, 450);
    assert.equal(summary.lossesCountMonth, 2);
    assert.equal(summary.lossesAllCostedMonth, true);
    assert.equal(summary.activeLugiQty, 1);
    assert.equal(summary.activeLugiAmount, 150);
  });

  it("records damaged, expired, missing, and lost stock losses (lugi) at acquisition cost without double-counting gross profit", () => {
    const sim = makeFixture();
    const seenLossKeys = new Set<string>();
    const recordedLosses: Array<{
      lossType: "damaged" | "expired" | "missing" | "lost";
      quantity: number;
      unitCostSnapshot: number | null;
      costRecorded: boolean;
      lossAmount: number;
    }> = [];

    function recordStockLoss(input: {
      idempotencyKey: string;
      productId: string;
      lossType: "damaged" | "expired" | "missing" | "lost";
      quantity: number;
      reason: string;
      unitCostOverride?: number | null;
    }) {
      if (seenLossKeys.has(input.idempotencyKey)) {
        throw new Error("Duplicate stock loss submission prevented");
      }
      if (!Number.isInteger(input.quantity) || input.quantity <= 0) {
        throw new Error("Quantity must be positive");
      }
      if (input.reason.trim().length < 3) {
        throw new Error("Reason is required");
      }
      const prod = sim.products.get(input.productId);
      if (!prod) {
        throw new Error("Product not found");
      }
      const available = prod.on_hand_qty - prod.reserved_qty;
      if (input.quantity > available) {
        throw new Error(
          "Insufficient available stock; cannot create negative stock or deduct reserved units"
        );
      }

      const effectiveCost =
        input.unitCostOverride !== undefined && input.unitCostOverride !== null
          ? input.unitCostOverride
          : prod.unit_cost;
      const costRecorded = effectiveCost !== null;
      const lossAmount = costRecorded
        ? roundMoney(input.quantity * Number(effectiveCost))
        : 0;

      prod.on_hand_qty -= input.quantity;
      prod.available_qty = prod.on_hand_qty - prod.reserved_qty;

      sim.movements.push({
        id: `mov-loss-${sim.movements.length + 1}`,
        product_id: prod.id,
        movement_type: input.lossType,
        on_hand_delta: -input.quantity,
        reserved_delta: 0,
        on_hand_after: prod.on_hand_qty,
        reserved_after: prod.reserved_qty,
        unit_cost_snapshot: effectiveCost,
        reference_type: "stock_loss",
        reference_id: input.idempotencyKey,
        reason: input.reason,
        created_by: "admin-1",
        created_at: new Date().toISOString(),
      });

      seenLossKeys.add(input.idempotencyKey);
      const record = {
        lossType: input.lossType,
        quantity: input.quantity,
        unitCostSnapshot: effectiveCost,
        costRecorded,
        lossAmount,
      };
      recordedLosses.push(record);
      return record;
    }

    // First make a normal sale: 2x prod-1 (SP 250, Cost 150) => Revenue 500, COGS 300, GP 200
    const sale = sim.createSaleV2({
      idempotencyKey: "k-sale-before-loss",
      items: [{ productId: "prod-1", quantity: 2 }],
      paymentMethod: "cash",
      cashReceived: 500,
    });
    assert.equal(sale.totalRevenue, 500);
    assert.equal(sale.grossProfit, 200);
    assert.equal(sim.products.get("prod-1")?.on_hand_qty, 8);

    // Record damaged, expired, missing, lost write-offs at acquisition cost (150 each)
    const l1 = recordStockLoss({
      idempotencyKey: "k-loss-1",
      productId: "prod-1",
      lossType: "damaged",
      quantity: 1,
      reason: "Leaking pod",
    });
    assert.equal(l1.lossAmount, 150);
    assert.equal(l1.costRecorded, true);

    // Duplicate submission prevented
    assert.throws(
      () =>
        recordStockLoss({
          idempotencyKey: "k-loss-1",
          productId: "prod-1",
          lossType: "damaged",
          quantity: 1,
          reason: "Leaking pod",
        }),
      /Duplicate stock loss/
    );

    const l2 = recordStockLoss({
      idempotencyKey: "k-loss-2",
      productId: "prod-1",
      lossType: "expired",
      quantity: 1,
      reason: "Expired batch",
    });
    const l3 = recordStockLoss({
      idempotencyKey: "k-loss-3",
      productId: "prod-1",
      lossType: "missing",
      quantity: 1,
      reason: "Audit shortage",
    });
    const l4 = recordStockLoss({
      idempotencyKey: "k-loss-4",
      productId: "prod-1",
      lossType: "lost",
      quantity: 1,
      reason: "Misplaced unit",
    });
    assert.equal(l2.lossAmount + l3.lossAmount + l4.lossAmount, 450);

    // Remaining stock is 4 (8 - 4). Simulate 2 reserved units => only 2 available.
    const prod1 = sim.products.get("prod-1")!;
    prod1.reserved_qty = 2;
    prod1.available_qty = 2;
    assert.throws(
      () =>
        recordStockLoss({
          idempotencyKey: "k-loss-too-many",
          productId: "prod-1",
          lossType: "damaged",
          quantity: 3,
          reason: "Exceeds available stock",
        }),
      /Insufficient available stock/
    );
    // Restore reserved for reconciliation helper
    prod1.reserved_qty = 0;
    prod1.available_qty = 4;

    // Missing acquisition cost on prod-2 is never treated as a fake 0 costed loss
    const uncostedLoss = recordStockLoss({
      idempotencyKey: "k-loss-uncosted",
      productId: "prod-2",
      lossType: "damaged",
      quantity: 1,
      reason: "Broken device no cost",
    });
    assert.equal(uncostedLoss.costRecorded, false);
    assert.equal(uncostedLoss.unitCostSnapshot, null);

    // Gross profit on the sold items remains untouched (200)
    assert.equal(sale.grossProfit, 200);
    // Total costed losses = 150 * 4 = 600
    const totalCostedLosses = recordedLosses
      .filter((l) => l.costRecorded)
      .reduce((acc, l) => acc + l.lossAmount, 0);
    assert.equal(totalCostedLosses, 600);

    sim.verifyLedgerReconciliation();
  });

  it("resets active Lugi counter when stock hits zero while preserving historical losses and ledger entries", () => {
    const state = {
      onHandQty: 5,
      unitCost: 150,
      activeLugiCycleId: 1,
      activeLugiQty: 0,
      activeLugiAmount: 0,
      historicalLosses: [] as Array<{ qty: number; amount: number }>,
      ledgerCount: 1,
    };

    function recordLoss(qty: number) {
      if (qty > state.onHandQty) {
        throw new Error("Insufficient stock");
      }
      const amount = roundMoney(qty * state.unitCost);
      state.historicalLosses.push({ qty, amount });
      state.ledgerCount += 1;
      const oldQty = state.onHandQty;
      state.onHandQty -= qty;

      if (state.onHandQty === 0 && oldQty > 0) {
        // Trigger resets active Lugi counter immediately
        state.activeLugiQty = 0;
        state.activeLugiAmount = 0;
      } else {
        state.activeLugiQty += qty;
        state.activeLugiAmount = roundMoney(state.activeLugiAmount + amount);
      }
    }

    function restock(qty: number) {
      const oldQty = state.onHandQty;
      state.onHandQty += qty;
      state.ledgerCount += 1;
      if (oldQty === 0 && state.onHandQty > 0) {
        // New active loss cycle starts fresh; damaged stock is never restored
        state.activeLugiCycleId += 1;
        state.activeLugiQty = 0;
        state.activeLugiAmount = 0;
      }
    }

    // Lose 2 units while stock remains (5 -> 3): active Lugi = 2 units / 300
    recordLoss(2);
    assert.equal(state.onHandQty, 3);
    assert.equal(state.activeLugiQty, 2);
    assert.equal(state.activeLugiAmount, 300);

    // Lose remaining 3 units (3 -> 0): active Lugi resets to 0
    recordLoss(3);
    assert.equal(state.onHandQty, 0);
    assert.equal(state.activeLugiQty, 0);
    assert.equal(state.activeLugiAmount, 0);

    // Historical records & ledger entries are strictly preserved
    assert.equal(state.historicalLosses.length, 2);
    assert.equal(
      state.historicalLosses.reduce((sum, l) => sum + l.amount, 0),
      750
    );
    assert.equal(state.ledgerCount, 3);

    // Restock 10 units -> new active cycle #2 starts with 0 active Lugi
    restock(10);
    assert.equal(state.onHandQty, 10);
    assert.equal(state.activeLugiCycleId, 2);
    assert.equal(state.activeLugiQty, 0);
    assert.equal(state.activeLugiAmount, 0);

    // Next loss counts only in cycle #2
    recordLoss(1);
    assert.equal(state.activeLugiQty, 1);
    assert.equal(state.activeLugiAmount, 150);
    assert.equal(
      state.historicalLosses.reduce((sum, l) => sum + l.amount, 0),
      900
    );
  });

  it("supports simplified multi-flavor product creation with Dispo, Battery, and Pods categories only", () => {
    const allowedCategories = new Set(["Dispo", "Battery", "Pods"]);

    function validateSimpleProduct(input: {
      category: string;
      name: string;
      flavors: Array<{ flavor: string; quantity: number }>;
    }) {
      if (!allowedCategories.has(input.category)) {
        throw new Error("Select a valid category: Dispo, Battery, or Pods.");
      }
      if (!input.name.trim()) {
        throw new Error("Product name is required.");
      }
      if (input.flavors.length === 0) {
        throw new Error("Add at least one flavor with a quantity.");
      }
      let totalQty = 0;
      for (const f of input.flavors) {
        if (!f.flavor.trim()) {
          throw new Error("Every flavor row must have a flavor name.");
        }
        if (!Number.isInteger(f.quantity) || f.quantity < 0) {
          throw new Error("Flavor quantity must be a non-negative integer.");
        }
        totalQty += f.quantity;
      }
      return {
        category: input.category,
        name: input.name.trim(),
        createdCount: input.flavors.length,
        totalQuantity: totalQty,
      };
    }

    const result = validateSimpleProduct({
      category: "Dispo",
      name: "Sample Disposable",
      flavors: [
        { flavor: "Strawberry", quantity: 10 },
        { flavor: "Mango", quantity: 15 },
        { flavor: "Grape", quantity: 5 },
      ],
    });
    assert.equal(result.createdCount, 3);
    assert.equal(result.totalQuantity, 30);

    assert.equal(allowedCategories.has("Battery"), true);
    assert.equal(allowedCategories.has("Pods"), true);

    assert.throws(
      () =>
        validateSimpleProduct({
          category: "Mods",
          name: "Legacy Mod",
          flavors: [{ flavor: "Black", quantity: 2 }],
        }),
      /Dispo, Battery, or Pods/
    );
  });
});
