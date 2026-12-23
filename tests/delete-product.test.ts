import assert from "node:assert/strict";
import { describe, it } from "node:test";

interface SimProductRefs {
  id: string;
  name: string;
  onHandQty: number;
  reservedQty: number;
  stockMovements: number;
  salesItems: number;
  stockLosses: number;
  purchaseItems: number;
  fulfillmentOrders: number;
}

describe("Delete Product — Eligibility & Safety Guardrails", () => {
  function attemptDeleteProduct(
    catalog: Map<string, SimProductRefs>,
    productId: string,
    isAdmin: boolean
  ) {
    if (!isAdmin) {
      throw new Error("Unauthorized administrator access.");
    }

    const product = catalog.get(productId);
    if (!product) {
      throw new Error("Product not found.");
    }

    const reasons: string[] = [];
    if (product.onHandQty > 0) {
      reasons.push(`${product.onHandQty} unit(s) currently on hand`);
    }
    if (product.reservedQty > 0) {
      reasons.push(`${product.reservedQty} unit(s) currently reserved`);
    }
    if (product.stockMovements > 0) {
      reasons.push(`${product.stockMovements} stock movement record(s)`);
    }
    if (product.salesItems > 0) {
      reasons.push(`${product.salesItems} sale item record(s)`);
    }
    if (product.stockLosses > 0) {
      reasons.push(`${product.stockLosses} stock loss (lugi) record(s)`);
    }
    if (product.purchaseItems > 0) {
      reasons.push(`${product.purchaseItems} purchase record(s)`);
    }
    if (product.fulfillmentOrders > 0) {
      reasons.push(`${product.fulfillmentOrders} fulfillment order(s)`);
    }

    if (reasons.length > 0) {
      throw new Error(
        `Cannot permanently delete "${product.name}" because it is referenced by: ${reasons.join(", ")}. Archive the product instead to preserve history.`
      );
    }

    catalog.delete(productId);
    return { deleted: true, id: productId, name: product.name };
  }

  it("permanently deletes an unused product and updates catalog count", () => {
    const catalog = new Map<string, SimProductRefs>([
      [
        "prod-unused",
        {
          id: "prod-unused",
          name: "Unused Flavor",
          onHandQty: 0,
          reservedQty: 0,
          stockMovements: 0,
          salesItems: 0,
          stockLosses: 0,
          purchaseItems: 0,
          fulfillmentOrders: 0,
        },
      ],
    ]);

    const res = attemptDeleteProduct(catalog, "prod-unused", true);
    assert.equal(res.deleted, true);
    assert.equal(res.name, "Unused Flavor");
    assert.equal(catalog.size, 0);
  });

  it("blocks deletion when any historical, stock, loss, purchase, or fulfillment reference exists", () => {
    const base: SimProductRefs = {
      id: "p1",
      name: "Sample Disposable",
      onHandQty: 0,
      reservedQty: 0,
      stockMovements: 0,
      salesItems: 0,
      stockLosses: 0,
      purchaseItems: 0,
      fulfillmentOrders: 0,
    };

    const cases: Array<Partial<SimProductRefs> & { expected: RegExp }> = [
      { onHandQty: 3, expected: /currently on hand/ },
      { reservedQty: 1, expected: /currently reserved/ },
      { stockMovements: 2, expected: /stock movement record/ },
      { salesItems: 1, expected: /sale item record/ },
      { stockLosses: 1, expected: /stock loss \(lugi\) record/ },
      { purchaseItems: 1, expected: /purchase record/ },
      { fulfillmentOrders: 1, expected: /fulfillment order/ },
    ];

    for (const c of cases) {
      const catalog = new Map<string, SimProductRefs>([
        ["p1", { ...base, ...c }],
      ]);
      assert.throws(
        () => attemptDeleteProduct(catalog, "p1", true),
        c.expected
      );
      assert.equal(catalog.has("p1"), true);
    }
  });

  it("prevents unauthorized deletion", () => {
    const catalog = new Map<string, SimProductRefs>([
      [
        "prod-unused",
        {
          id: "prod-unused",
          name: "Unused Flavor",
          onHandQty: 0,
          reservedQty: 0,
          stockMovements: 0,
          salesItems: 0,
          stockLosses: 0,
          purchaseItems: 0,
          fulfillmentOrders: 0,
        },
      ],
    ]);

    assert.throws(
      () => attemptDeleteProduct(catalog, "prod-unused", false),
      /Unauthorized administrator access/
    );
    assert.equal(catalog.has("prod-unused"), true);
  });
});
