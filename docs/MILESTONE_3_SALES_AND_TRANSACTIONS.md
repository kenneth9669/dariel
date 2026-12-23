# VAPESTOCK — Milestone 3: Sales & Transaction Management Summary

## Completed Milestone 3 Scope

1. **PostgreSQL Sales Schema, RLS & Atomic RPCs** ([`supabase/migrations/0003_sales_and_transactions.sql`](../supabase/migrations/0003_sales_and_transactions.sql)):
   - `public.sales_transactions`: Stores unique `transaction_code` (`TXN-YYYYMMDD-NNNN`), unique `idempotency_key` (blocks duplicate clicks), `payment_method` (`cash`, `gcash`, `other`), `total_revenue`, `total_cogs`, `gross_profit`, `gross_profit_margin`, `has_complete_cost`, `cash_received`, `change_given`, `item_count`, `total_quantity`, `items_summary`, and trigram GIN search index under single-admin RLS.
   - `public.sales_transaction_items`: Stores immutable historical product metadata (`product_name_snapshot`, `brand_snapshot`, `variant_snapshot`, `sku_snapshot`), `quantity`, `unit_selling_price`, `unit_cost_price`, `cost_recorded`, and generated `line_revenue`, `line_cogs`, and `line_gross_profit`.
   - `public.rpc_create_sale_transaction`: Serializes duplicate-click tokens via `pg_advisory_xact_lock`, locks product rows in deterministic UUID order (`FOR UPDATE`), rejects insufficient `available_qty`, computes revenue/COGS/profit/margin and cash change, deducts `products.on_hand_qty`, appends `'stock_out'` rows to `public.stock_movements`, and logs to `public.activity_logs`.
   - `public.rpc_get_sales_dashboard_summary`: Computes Today's and Current Month's Revenue, COGS, Gross Profit, and Transaction Count in the configured business timezone (`Asia/Manila`) in a single database round-trip.

2. **Sales Domain Utilities & Server Action**:
   - [`src/lib/sales/calculations.ts`](../src/lib/sales/calculations.ts): Shared Revenue, COGS, Gross Profit, Gross Profit Margin (`(Gross Profit / Revenue) * 100`), Cash Change, and timezone date-boundary calculations.
   - [`src/actions/sales.ts`](../src/actions/sales.ts): Server-validated `createSaleAction` invoking `rpc_create_sale_transaction` and revalidating `/sales`, `/products`, `/inventory`, and `/`.

3. **Premium Bento Fintech Sales UI & Dashboard Integration**:
   - **Sales Workspace (`/sales`)**: [`src/app/(app)/sales/page.tsx`](../src/app/(app)/sales/page.tsx), [`src/components/sales/sales-workspace-client.tsx`](../src/components/sales/sales-workspace-client.tsx), [`src/components/sales/new-sale-builder.tsx`](../src/components/sales/new-sale-builder.tsx), [`src/components/sales/sales-history-panel.tsx`](../src/components/sales/sales-history-panel.tsx), and [`src/components/sales/sale-detail-modal.tsx`](../src/components/sales/sale-detail-modal.tsx).
   - **Overview Bento Dashboard (`/`)**: Updated [`src/app/(app)/page.tsx`](../src/app/(app)/page.tsx) and [`src/components/dashboard/overview-bento-client.tsx`](../src/components/dashboard/overview-bento-client.tsx) to display real database values for Today's Revenue, Today's Gross Profit, Today's Transactions, Monthly Revenue, Monthly Gross Profit, and Recent Transactions with receipt detail view.
   - **Navigation**: Added `Sales` (`/sales`) to primary desktop sidebar and mobile bottom navigation ([`src/components/layout/nav-config.ts`](../src/components/layout/nav-config.ts), [`src/components/layout/app-shell.tsx`](../src/components/layout/app-shell.tsx)).
