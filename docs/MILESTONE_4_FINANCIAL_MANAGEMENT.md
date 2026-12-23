# VAPESTOCK — Milestone 4: Financial Tracking & Business Management Summary

## Completed Milestone 4 Scope

1. **PostgreSQL Financial Schema, RLS & Atomic RPCs** ([`supabase/migrations/0004_financial_management.sql`](../supabase/migrations/0004_financial_management.sql)):
   - `public.customers` & `rpc_save_customer`: Searchable customer directory with optional contact number and address.
   - `public.sales_transactions` extensions (preserving all Milestone 3 rows): `customer_id`, `customer_name_snapshot`, `is_credit`, `amount_paid`, `due_date`, `fulfillment_type` (`walk_in`, `delivery`, `pickup`), `fulfillment_status` (`To Deliver`, `Delivered`, `For Pickup`, `Picked Up`), `delivery_address`, `fulfillment_notes`, and `fulfilled_at`.
   - `public.customer_payments` & `rpc_record_utang_payment`: Append-only **Cash-only** payment history (`initial_payment` and `utang_collection`) with `idempotency_key` duplicate-submission lock and strict overpayment prevention (`amount <= total_revenue - amount_paid`). Collections never inflate sales revenue or re-deduct inventory. Historical `gcash` / `other` records remain intact and readable.
   - `rpc_create_sale_transaction_v2`: Unified **Cash-only** Paid & Credit sale creation supporting optional/partial upfront payments, customer requirement on credit sales, and independent **Delivery / Pickup** fulfillment (no new `Walk-in` orders; historical `walk_in` rows remain intact and readable).
   - `rpc_update_fulfillment_status`: Updates `To Deliver` → `Delivered` and `For Pickup` → `Picked Up` with `fulfilled_at` timestamps independently of payment status.
   - `public.suppliers`, `public.purchases`, `public.purchase_items` & `rpc_save_supplier`, `rpc_create_purchase`, `rpc_receive_purchase`: Multi-product supplier purchases where inventory and MWAC `unit_cost` update strictly upon confirmed stock receipt (with `received_idempotency_key` preventing duplicate receiving).
   - `public.stock_losses`, `public.stock_loss_seq` & `rpc_record_stock_loss`: **Stock Adjustments & Lugi Tracking** for unsold `damaged`, `expired`, `missing`, and `lost` write-offs at acquisition cost (`cost_recorded` preserves missing-cost guardrails). Atomically deducts `on_hand_qty` once, prevents negative/below-reserved stock and duplicate submissions (`idempotency_key`), and logs to `stock_movements` (`reference_type = 'stock_loss'`).
   - `rpc_get_business_performance_summary`: Single-roundtrip KPI aggregate for revenue, cost-guardrailed gross profit, outstanding & overdue utang, utang collections, pending deliveries/pickups, purchase costs, costed inventory valuation, and stock losses (`losses_today`, `losses_month`, `losses_count_month`, `losses_all_costed_month` — kept strictly separate from Gross Profit so losses are never double-counted).

2. **Workspaces & UI Modules**:
   - **Customers & Utang (`/customers`)**: Searchable directory, customer totals, transaction history with `Paid` / `Partially Paid` / `Unpaid` / `Overdue` badges, payment history tab, and 1-tap partial/full utang collection modal.
   - **Sales (`/sales`)**: Extended `NewSaleBuilder`, `SalesHistoryPanel`, and `SaleDetailModal` with Paid vs Credit/Utang mode, **Cash-only** payments (with automatic change calculation), customer selector, initial payment & due date, and **Delivery / Pickup** fulfillment (historical `gcash`, `other`, and `walk_in` rows still render cleanly).
   - **Delivery & Pickup (`/fulfillment`)**: Pending and Completed fulfillment queues with independent payment badges and 1-tap `Mark Delivered` / `Mark Picked Up`.
   - **Suppliers & Purchases (`/purchases`)**: Multi-product purchase recording, supplier directory, purchase history, and 1-tap `Receive Stock` integrated with `stock_movements`.
   - **Overview Dashboard (`/`)**: Extended with Outstanding Utang, Overdue Balances, Utang Collections (Today & Month), Pending Deliveries/Pickups, Purchase Costs, Costed Inventory Valuation, and Stock Losses (Lugi) kept separate from Gross Profit.
   - **Inventory & Movements (`/inventory`)**: Added **Record Loss (Lugi)** button, `StockLossModal` (damaged/expired/missing/lost, acquisition cost preview, remaining stock check, duplicate-submission lock), and **Stock Losses (Lugi) History** table/cards.

## Required Supabase Setup Step
Run [`supabase/migrations/0004_financial_management.sql`](../supabase/migrations/0004_financial_management.sql) in the **Supabase SQL Editor** after `0001`, `0002`, and `0003`.

## Manual Verification Checklist
1. **Customer & Credit Sale**: Add a customer on `/customers`, create a partial credit sale on `/sales` (e.g., ₱500 total, ₱200 paid, due date set), verify inventory deducted once and customer balance shows ₱300.
2. **Utang Collection**: Collect ₱100 partial payment then ₱200 full settlement on `/customers`; verify payment history updates, remaining balance reaches ₱0 (`Paid`), and Today's Revenue on `/` does not double-count the collection.
3. **Delivery & Pickup**: Create a Delivery or Pickup order on `/sales`, open `/fulfillment`, mark it `Delivered` / `Picked Up`, and verify completion timestamp and independent payment status.
4. **Suppliers & Purchases**: Add a supplier and create an `Ordered` purchase on `/purchases`, verify stock on `/inventory` is unchanged, then click `Receive Stock` and verify `Stock-In` ledger entry and updated `on_hand_qty` / `unit_cost`.
5. **Stock Adjustments & Lugi Tracking**: On `/inventory`, click **Record Loss (Lugi)**, select a product, pick `Damaged`, `Expired`, `Missing`, or `Lost`, enter quantity and reason, confirm, and verify stock deducts once, a `stock_movements` row is logged, the loss appears in **Stock Losses (Lugi) History** and on the Overview dashboard's **Stock Losses (Lugi)** card, and Gross Profit is unchanged.
