# VAPESTOCK — Milestone 2: Product Catalog & Inventory Ledger Summary

## Completed Milestone 2 Scope

1. **PostgreSQL Schema, RLS, Reconciliation View & Atomic RPCs** ([`supabase/migrations/0002_catalog_and_inventory_ledger.sql`](../supabase/migrations/0002_catalog_and_inventory_ledger.sql)):
   - `public.product_categories`: Normalized categories with case-insensitive unique index, starter vape category seeds, and single-admin RLS.
   - `public.products`: Master vape catalog (name, brand, flavor/variant, nicotine strength, SKU, selling price, nullable MWAC `unit_cost`, low-stock threshold, `is_active`, and row-locked `on_hand_qty`, `reserved_qty`, generated `available_qty = on_hand_qty - reserved_qty`) with strict `CHECK (on_hand_qty >= 0 AND reserved_qty >= 0 AND on_hand_qty >= reserved_qty)` and zero image columns.
   - `public.stock_movements`: Append-only dual-delta ledger tracking `on_hand_delta`, `reserved_delta`, post-mutation snapshots, cost snapshots, reference types, and mandatory reasons.
   - `public.activity_logs`: Append-only operational audit trail populated atomically inside mutation RPCs.
   - `public.v_inventory_reconciliation`: `security_invoker = true` SQL view verifying zero drift between `products` balances and `SUM(stock_movements)` deltas.
   - Atomic `SECURITY DEFINER` RPCs gated by `public.is_admin()` with direct PostgREST `INSERT`/`UPDATE`/`DELETE` blocked on ledger-backed tables:
     - `public.rpc_save_category`
     - `public.rpc_save_product` (logs explicit `stock_in` movement when opening stock > 0 on creation; never overwrites stock balances on edit)
     - `public.rpc_adjust_inventory` (row-locks product `FOR UPDATE`, prevents negative physical/available stock, updates MWAC on costed `stock_in`, and appends `stock_movements` + `activity_logs`)

2. **Server Actions & Domain Utilities**:
   - [`src/actions/products.ts`](../src/actions/products.ts): Server-validated `saveProductAction` and `saveCategoryAction`.
   - [`src/actions/inventory.ts`](../src/actions/inventory.ts): Server-validated `adjustInventoryAction` supporting `stock_in`, `adjustment` (`+`/`-`), `damaged` (`-`), and `missing` (`-`).
   - [`src/lib/inventory/status.ts`](../src/lib/inventory/status.ts): Stock health classification (`Available`, `Low Stock`, `Out of Stock`, `Archived`), movement badge metadata, row normalization, and graceful missing-migration detection.

3. **Mobile-First UI Modules & Navigation**:
   - **Products (`/products`)**: [`src/app/(app)/products/page.tsx`](../src/app/(app)/products/page.tsx), [`src/components/products/products-catalog-client.tsx`](../src/components/products/products-catalog-client.tsx), [`src/components/products/product-form-modal.tsx`](../src/components/products/product-form-modal.tsx), and [`src/components/products/category-manager-modal.tsx`](../src/components/products/category-manager-modal.tsx).
   - **Inventory & Stock Ledger (`/inventory`)**: [`src/app/(app)/inventory/page.tsx`](../src/app/(app)/inventory/page.tsx), [`src/components/inventory/inventory-workspace-client.tsx`](../src/components/inventory/inventory-workspace-client.tsx), and [`src/components/inventory/stock-adjustment-modal.tsx`](../src/components/inventory/stock-adjustment-modal.tsx) with live balance preview and reconciliation status badge.
   - **Navigation & Overview**: Promoted `Products` and `Inventory` to active primary navigation across desktop sidebar, mobile bottom tab bar, and drawer ([`src/components/layout/nav-config.ts`](../src/components/layout/nav-config.ts), [`src/components/layout/app-shell.tsx`](../src/components/layout/app-shell.tsx)) and updated [`src/app/(app)/page.tsx`](../src/app/(app)/page.tsx).
   - **Milestone 1 Preserved**: All Milestone 1 authentication, single-admin RLS checks, and Remember Me session persistence remain untouched and functional.

## Required Supabase Setup Step for Milestone 2
Run [`supabase/migrations/0002_catalog_and_inventory_ledger.sql`](../supabase/migrations/0002_catalog_and_inventory_ledger.sql) in the Supabase SQL Editor (after `0001_foundation_auth_and_settings.sql`). Until applied, `/`, `/products`, and `/inventory` display a clear non-crashing migration reminder banner.


---

## Pre-Milestone 3 UI Redesign: Premium Bento Fintech

Before starting Milestone 3, VAPESTOCK's interface was refined into a **Premium Bento Fintech** layout while preserving the existing Slate + Emerald (+ semantic status) color palette and all Milestone 1 & 2 business logic, database schemas, RLS policies, and authentication (including Remember Me):

- **Typography & Primitives**: Configured crisp fintech sans/mono font stacks, `tabular-nums` metric alignment, uppercase micro-kickers, moderately rounded corners (`rounded-xl` bento tiles, `rounded-lg` controls, `rounded-md` dot-indicator status badges), subtle hairline borders, soft elevation shadows, and recessed `.bento-inset` data wells.
- **Overview Bento Dashboard (`/`)**: Redesigned with [`src/components/dashboard/overview-bento-client.tsx`](../src/components/dashboard/overview-bento-client.tsx) into a 12-column responsive bento grid displaying real inventory KPIs (Available/On-Hand/Reserved stock, Active SKUs, Restock Alerts, and guardrailed Estimated Costed Stock Value), Recent Stock Movements, Low-Stock Watchlist with inline 1-tap `Adjust`, Category Stock Breakdown bars, and reserved modular bento slots for Milestones 3–6.
- **Compact Navigation & Reachable Primary Actions**: Slimmed desktop sidebar (`w-56`) with collapsible roadmap preview, refined mobile top/bottom bars, and placed 1-tap `Categories`, `Adjust Stock`, and `Add Product` triggers directly on Overview, Products, and Inventory headers, paired with a side-by-side Watchlist + Ledger bento split on `/inventory`.
