import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseBusinessPerformanceSummary } from "../src/lib/finance/calculations.ts";
import { roundMoney } from "../src/lib/sales/calculations.ts";
import type {
  FulfillmentOrderStatus,
  FulfillmentPaymentOption,
} from "../src/types/database.ts";

interface SimOrder {
  id: string;
  fulfillmentType: "delivery" | "pickup";
  paymentOption: FulfillmentPaymentOption;
  customerId: string | null;
  productId: string;
  quantity: number;
  status: FulfillmentOrderStatus;
  saleId: string | null;
}

describe("Milestone 6 — Delivery & Pickup Management", () => {
  it("handles Cash & Utang fulfillment, blocks insufficient stock and duplicate fulfillment, and cancels without deducting stock", () => {
    const stock = new Map<string, { onHand: number; reserved: number; price: number; cost: number }>([
      ["prod-1", { onHand: 5, reserved: 0, price: 250, cost: 150 }],
    ]);
    const orders = new Map<string, SimOrder>();
    const sales: Array<{
      id: string;
      revenue: number;
      cogs: number;
      gp: number;
      isCredit: boolean;
      amountPaid: number;
    }> = [];
    const ledger: Array<{ productId: string; delta: number; reason: string }> = [];

    function createOrder(input: Omit<SimOrder, "status" | "saleId">) {
      if (input.paymentOption === "utang" && !input.customerId) {
        throw new Error("Customer required for Utang fulfillment orders.");
      }
      if (input.quantity <= 0) {
        throw new Error("Quantity must be greater than zero.");
      }
      const order: SimOrder = {
        ...input,
        status: input.fulfillmentType === "delivery" ? "To Deliver" : "For Pickup",
        saleId: null,
      };
      orders.set(order.id, order);
      return order;
    }

    function completeOrder(orderId: string) {
      const order = orders.get(orderId);
      if (!order) {
        throw new Error("Order not found.");
      }
      if (order.status === "Delivered" || order.status === "Picked Up" || order.saleId) {
        throw new Error("This fulfillment order has already been completed.");
      }
      if (order.status === "Cancelled") {
        throw new Error("Cancelled fulfillment orders cannot be fulfilled.");
      }
      const prod = stock.get(order.productId)!;
      const available = prod.onHand - prod.reserved;
      if (available < order.quantity) {
        throw new Error("Insufficient available stock.");
      }

      prod.onHand -= order.quantity;
      ledger.push({
        productId: order.productId,
        delta: -order.quantity,
        reason: `Fulfilled ${order.id}`,
      });

      const revenue = roundMoney(order.quantity * prod.price);
      const cogs = roundMoney(order.quantity * prod.cost);
      const gp = roundMoney(revenue - cogs);
      const saleId = `sale-${sales.length + 1}`;
      sales.push({
        id: saleId,
        revenue,
        cogs,
        gp,
        isCredit: order.paymentOption === "utang",
        amountPaid: order.paymentOption === "cash" ? revenue : 0,
      });

      order.saleId = saleId;
      order.status = order.fulfillmentType === "delivery" ? "Delivered" : "Picked Up";
      return { order, saleId, revenue, gp };
    }

    function cancelOrder(orderId: string) {
      const order = orders.get(orderId);
      if (!order) {
        throw new Error("Order not found.");
      }
      if (order.status === "Delivered" || order.status === "Picked Up" || order.saleId) {
        throw new Error("Completed fulfillment orders cannot be cancelled.");
      }
      order.status = "Cancelled";
    }

    // 1. Utang requires customer
    assert.throws(
      () =>
        createOrder({
          id: "ord-bad",
          fulfillmentType: "delivery",
          paymentOption: "utang",
          customerId: null,
          productId: "prod-1",
          quantity: 1,
        }),
      /Customer required/
    );

    // 2. Cash delivery order does NOT deduct stock yet
    const o1 = createOrder({
      id: "ord-1",
      fulfillmentType: "delivery",
      paymentOption: "cash",
      customerId: "cust-1",
      productId: "prod-1",
      quantity: 2,
    });
    assert.equal(o1.status, "To Deliver");
    assert.equal(stock.get("prod-1")?.onHand, 5);
    assert.equal(sales.length, 0);

    // 3. Complete cash delivery -> deducts 2, creates Cash sale (500 rev, 200 GP)
    const r1 = completeOrder("ord-1");
    assert.equal(r1.order.status, "Delivered");
    assert.equal(stock.get("prod-1")?.onHand, 3);
    assert.equal(r1.revenue, 500);
    assert.equal(r1.gp, 200);
    assert.equal(sales[0]?.isCredit, false);
    assert.equal(sales[0]?.amountPaid, 500);

    // 4. Duplicate fulfillment prevented
    assert.throws(() => completeOrder("ord-1"), /already been completed/);

    // 5. Utang pickup order -> deducts 2, creates credit sale (500 rev, 0 paid)
    createOrder({
      id: "ord-2",
      fulfillmentType: "pickup",
      paymentOption: "utang",
      customerId: "cust-1",
      productId: "prod-1",
      quantity: 2,
    });
    const r2 = completeOrder("ord-2");
    assert.equal(r2.order.status, "Picked Up");
    assert.equal(stock.get("prod-1")?.onHand, 1);
    assert.equal(sales[1]?.isCredit, true);
    assert.equal(sales[1]?.amountPaid, 0);

    // 6. Insufficient stock prevented (1 avail, 3 requested)
    createOrder({
      id: "ord-3",
      fulfillmentType: "delivery",
      paymentOption: "cash",
      customerId: "cust-1",
      productId: "prod-1",
      quantity: 3,
    });
    assert.throws(() => completeOrder("ord-3"), /Insufficient available stock/);
    assert.equal(stock.get("prod-1")?.onHand, 1);

    // 7. Cancel pending order -> zero stock deduction, cannot be fulfilled later
    cancelOrder("ord-3");
    assert.equal(orders.get("ord-3")?.status, "Cancelled");
    assert.equal(stock.get("prod-1")?.onHand, 1);
    assert.equal(sales.length, 2);
    assert.throws(() => completeOrder("ord-3"), /Cancelled fulfillment orders/);

    // 8. Dashboard performance summary parses completed deliveries & pickups
    const summary = parseBusinessPerformanceSummary({
      pending_deliveries: 0,
      pending_pickups: 0,
      completed_deliveries: 1,
      completed_pickups: 1,
    });
    assert.equal(summary.completedDeliveries, 1);
    assert.equal(summary.completedPickups, 1);
    assert.equal(ledger.length, 2);
  });
});
