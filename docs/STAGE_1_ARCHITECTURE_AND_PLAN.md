# VAPESTOCK — Stage 1: Database Architecture & Development Plan

> [!IMPORTANT]
> **Authoritative Stage 1 Specification**: This document defines the complete PostgreSQL schema, inventory and financial workflows, analytics definitions, Supabase Row Level Security (RLS) model, and implementation roadmap for **VAPESTOCK**. All development milestones must strictly adhere to `.agent/skills/vapestock/SKILL.md` and this architecture without introducing excluded features.

---

## 1. Architectural Principles & Free-Tier Strategy

VAPESTOCK operates as a **single-administrator, mobile-first, PWA-friendly personal vape inventory and financial management application** deployed on **Vercel Hobby** and backed by **Supabase Free** (PostgreSQL + Auth + RLS).

### Core Engineering Decisions
1. **PostgreSQL as the Invariant Engine**: Stock non-negativity, reservation limits, valid fulfillment state combinations, and non-negative monetary constraints are enforced via PostgreSQL `CHECK` constraints, `GENERATED ALWAYS` columns, foreign keys, and row-locked (`FOR UPDATE`) atomic PL/pgSQL RPC functions.
2. **Dual-Delta Immutable Inventory Ledger**: Physical `on_hand_qty` and `reserved_qty` are locked and updated exclusively inside atomic RPCs that simultaneously append an immutable `stock_movements` record tracking both `on_hand_delta` and `reserved_delta`. `available_qty` is a stored generated column (`on_hand_qty - reserved_qty`).
3. **Append-Only Financial Traceability**: Neither `sales_transactions`, `payments`, `purchases`, nor `stock_movements` can be hard-deleted. Mistakes are resolved through traceable cancellations or offsetting reversal entries (`payment_reversal`, `reversal_in`, `reversal_out`).
4. **3NF Financial Normalization**: Dynamic balances (`paid_amount`, `outstanding_balance`, `credit_issued`, `payment_status`) are computed via indexed SQL views rather than mutable denormalized counters, eliminating balance drift.
5. **Free-Tier Efficiency**:
   - Zero Supabase Storage usage (no product images).
   - Zero Supabase Realtime subscriptions (Server Components + targeted revalidation after Server Actions).
   - Zero Supabase Edge Functions or external paid APIs.
   - Consolidated read views and single-roundtrip global search RPC to minimize Vercel-to-Supabase database queries.
   - Timezone standardized to `TIMESTAMPTZ` (UTC storage) with explicit `Asia/Manila` (`UTC+8`) business-day bucketing for reporting.

---

## 2. Complete PostgreSQL Database Schema

All primary keys use `UUID` (`DEFAULT gen_random_uuid()`). All monetary amounts use `NUMERIC(12,2)` (exact fixed-point arithmetic; never `FLOAT`/`REAL`). Quantities use `INTEGER` (discrete sellable vape units).

### 2.1 `admin_profiles`
Authorizes the single administrator for RLS enforcement and stores operator metadata. Structured so additional admins could be authorized in a future upgrade without rewriting RLS policies.

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `user_id` | `UUID` | `NOT NULL` | — | **PK**, **FK** → `auth.users(id)` `ON DELETE CASCADE` |
| `display_name` | `TEXT` | `NOT NULL` | `'Administrator'` | `CHECK (char_length(trim(display_name)) > 0)` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | Record creation timestamp |

### 2.2 `app_settings`
Singleton operational settings table (constrained to at most one row).

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `singleton_key` | `BOOLEAN` | `NOT NULL` | `true` | **PK**, `CHECK (singleton_key = true)` (guarantees 1 row) |
| `business_name` | `TEXT` | `NOT NULL` | `'VAPESTOCK'` | `CHECK (char_length(trim(business_name)) > 0)` |
| `currency_code` | `TEXT` | `NOT NULL` | `'PHP'` | `CHECK (char_length(currency_code) = 3)` |
| `timezone` | `TEXT` | `NOT NULL` | `'Asia/Manila'` | Business reporting timezone |
| `default_low_stock_threshold` | `INTEGER` | `NOT NULL` | `5` | `CHECK (default_low_stock_threshold >= 0)` |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | Auto-updated via trigger |

### 2.3 `performance_targets`
Monthly personal business goals supporting **Feature Group 13 (Personal Performance Tracking)**.

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `NOT NULL` | `gen_random_uuid()` | **PK** |
| `period_month` | `DATE` | `NOT NULL` | — | **UNIQUE**, `CHECK (EXTRACT(DAY FROM period_month) = 1)` (first day of month, e.g., `2026-12-01`) |
| `sales_target` | `NUMERIC(12,2)` | `NOT NULL` | `0.00` | `CHECK (sales_target >= 0)` |
| `collection_target` | `NUMERIC(12,2)` | `NOT NULL` | `0.00` | `CHECK (collection_target >= 0)` |
| `gross_profit_target` | `NUMERIC(12,2)` | `NULL` | `NULL` | `CHECK (gross_profit_target IS NULL OR gross_profit_target >= 0)` |
| `notes` | `TEXT` | `NULL` | `NULL` | Personal operational notes for the month |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | — |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | — |

### 2.4 `product_categories`
Normalized product categories (e.g., Disposables, Closed Pods, E-Liquids, Devices, Coils & Accessories).

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `NOT NULL` | `gen_random_uuid()` | **PK** |
| `name` | `TEXT` | `NOT NULL` | — | `CHECK (char_length(trim(name)) > 0)` |
| `sort_order` | `INTEGER` | `NOT NULL` | `0` | Display ordering |
| `is_active` | `BOOLEAN` | `NOT NULL` | `true` | Soft archive flag |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | — |

- **Unique Index**: `CREATE UNIQUE INDEX uq_product_categories_name_ci ON product_categories (lower(trim(name)));`

### 2.5 `products`
Master product catalog combined 1:1 with row-lockable current stock balances (`on_hand_qty`, `reserved_qty`, generated `available_qty`). Contains **no image fields** per project exclusions.

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `NOT NULL` | `gen_random_uuid()` | **PK** |
| `category_id` | `UUID` | `NULL` | `NULL` | **FK** → `product_categories(id)` `ON DELETE SET NULL` |
| `sku` | `TEXT` | `NULL` | `NULL` | Optional internal code/barcode |
| `name` | `TEXT` | `NOT NULL` | — | Product model/line name (`CHECK (char_length(trim(name)) > 0)`) |
| `brand` | `TEXT` | `NULL` | `NULL` | Manufacturer/brand (e.g., RELX, OXVA, Geekvape) |
| `flavor_or_variant` | `TEXT` | `NULL` | `NULL` | Flavor, color, or resistance (e.g., Watermelon Ice, 0.6Ω) |
| `nicotine_strength` | `TEXT` | `NULL` | `NULL` | e.g., `3%`, `5%`, `3mg`, `30mg`, `0mg` |
| `selling_price` | `NUMERIC(12,2)` | `NOT NULL` | `0.00` | Default unit selling price; `CHECK (selling_price >= 0)` |
| `unit_cost` | `NUMERIC(12,2)` | `NULL` | `NULL` | Moving Weighted Average Cost (MWAC); `NULL` if unknown (`CHECK (unit_cost IS NULL OR unit_cost >= 0)`) |
| `on_hand_qty` | `INTEGER` | `NOT NULL` | `0` | Physical stock in possession; mutated **only** via inventory RPCs |
| `reserved_qty` | `INTEGER` | `NOT NULL` | `0` | Allocated to pending fulfillment; mutated **only** via inventory RPCs |
| `available_qty` | `INTEGER` | `NOT NULL` | *Generated* | `GENERATED ALWAYS AS (on_hand_qty - reserved_qty) STORED` |
| `low_stock_threshold` | `INTEGER` | `NOT NULL` | `5` | `CHECK (low_stock_threshold >= 0)` |
| `notes` | `TEXT` | `NULL` | `NULL` | Text notes |
| `is_active` | `BOOLEAN` | `NOT NULL` | `true` | Soft archive flag (`CHECK (is_active = true OR reserved_qty = 0)`) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | — |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | — |

- **Critical Table Constraints**:
  - `chk_products_non_negative_stock`: `CHECK (on_hand_qty >= 0 AND reserved_qty >= 0)`
  - `chk_products_reserved_lte_on_hand`: `CHECK (on_hand_qty >= reserved_qty)` (guarantees `available_qty >= 0` at all times)
- **Unique & Search Indexes**:
  - `CREATE UNIQUE INDEX uq_products_sku_ci ON products (lower(trim(sku))) WHERE sku IS NOT NULL;`
  - `CREATE INDEX idx_products_category_active ON products (category_id, is_active);`
  - `CREATE INDEX idx_products_low_stock ON products (available_qty, low_stock_threshold) WHERE is_active = true;`
  - Trigram GIN index (`pg_trgm`) on `(coalesce(name,'') || ' ' || coalesce(brand,'') || ' ' || coalesce(flavor_or_variant,'') || ' ' || coalesce(sku,''))` for fast global search.

### 2.6 `people`
Unified directory for customers (buyers, utang holders, fulfillment recipients) and suppliers.

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `NOT NULL` | `gen_random_uuid()` | **PK** |
| `role_type` | `TEXT` | `NOT NULL` | `'customer'` | `CHECK (role_type IN ('customer', 'supplier', 'both'))` |
| `full_name` | `TEXT` | `NOT NULL` | — | `CHECK (char_length(trim(full_name)) > 0)` |
| `nickname` | `TEXT` | `NULL` | `NULL` | Alias / social handle for quick lookup |
| `phone` | `TEXT` | `NULL` | `NULL` | Contact phone number |
| `address_notes` | `TEXT` | `NULL` | `NULL` | Delivery address / meetup landmark notes (no GPS) |
| `notes` | `TEXT` | `NULL` | `NULL` | General payment/relationship notes |
| `is_active` | `BOOLEAN` | `NOT NULL` | `true` | Soft archive flag |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | — |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | — |

- **Indexes**:
  - `CREATE INDEX idx_people_role_active ON people (role_type, is_active);`
  - Trigram GIN index on `(full_name || ' ' || coalesce(nickname,'') || ' ' || coalesce(phone,''))`.

### 2.7 `purchases`
Restock / procurement order headers. Stock increases **only** when `status` transitions to `'received'`.

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `NOT NULL` | `gen_random_uuid()` | **PK** |
| `purchase_code` | `TEXT` | `NOT NULL` | — | **UNIQUE** (e.g., `PUR-20261223-0001`) |
| `supplier_id` | `UUID` | `NULL` | `NULL` | **FK** → `people(id)` `ON DELETE RESTRICT` |
| `status` | `TEXT` | `NOT NULL` | `'draft'` | `CHECK (status IN ('draft', 'ordered', 'received', 'cancelled', 'reversed'))` |
| `purchase_date` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | Order/entry date |
| `additional_cost` | `NUMERIC(12,2)` | `NOT NULL` | `0.00` | Supplier shipping/handling fee directly tied to procurement (`CHECK (additional_cost >= 0)`) |
| `received_at` | `TIMESTAMPTZ` | `NULL` | `NULL` | Set when receipt is confirmed |
| `cancelled_at` | `TIMESTAMPTZ` | `NULL` | `NULL` | Set if cancelled prior to receipt |
| `reversed_at` | `TIMESTAMPTZ` | `NULL` | `NULL` | Set if a received purchase is reversed |
| `status_reason` | `TEXT` | `NULL` | `NULL` | Required when `status IN ('cancelled', 'reversed')` |
| `notes` | `TEXT` | `NULL` | `NULL` | Supplier invoice ref / notes |
| `created_by` | `UUID` | `NOT NULL` | — | **FK** → `auth.users(id)` `ON DELETE RESTRICT` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | — |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | — |

- **Table Constraints**:
  - `chk_purchases_received_ts`: `CHECK ((status NOT IN ('received', 'reversed')) OR received_at IS NOT NULL)`
  - `chk_purchases_reason`: `CHECK ((status NOT IN ('cancelled', 'reversed')) OR (status_reason IS NOT NULL AND char_length(trim(status_reason)) > 0))`
- **Indexes**:
  - `CREATE INDEX idx_purchases_status_date ON purchases (status, purchase_date DESC);`
  - `CREATE INDEX idx_purchases_supplier ON purchases (supplier_id) WHERE supplier_id IS NOT NULL;`

### 2.8 `purchase_items`
Line items belonging to a purchase (`1:N` from `purchases`).

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `NOT NULL` | `gen_random_uuid()` | **PK** |
| `purchase_id` | `UUID` | `NOT NULL` | — | **FK** → `purchases(id)` `ON DELETE CASCADE` (cascade applies only if parent could ever be cleaned in draft; `DELETE` on `purchases` is blocked by RLS) |
| `product_id` | `UUID` | `NOT NULL` | — | **FK** → `products(id)` `ON DELETE RESTRICT` |
| `quantity` | `INTEGER` | `NOT NULL` | — | `CHECK (quantity > 0)` |
| `unit_cost` | `NUMERIC(12,2)` | `NOT NULL` | — | `CHECK (unit_cost >= 0)` |
| `line_total` | `NUMERIC(12,2)` | `NOT NULL` | *Generated* | `GENERATED ALWAYS AS (quantity * unit_cost) STORED` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | — |

- **Unique Constraint**: `UNIQUE (purchase_id, product_id)` (consolidates duplicate products per purchase order).
- **Index**: `CREATE INDEX idx_purchase_items_product ON purchase_items (product_id);`

### 2.9 `sales_transactions`
Unified header for fully paid sales, partial-payment sales, and 100% credit (utang) sales, with independent optional fulfillment state.

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `NOT NULL` | `gen_random_uuid()` | **PK** |
| `transaction_code` | `TEXT` | `NOT NULL` | — | **UNIQUE** (e.g., `TXN-20261223-0001`) |
| `person_id` | `UUID` | `NULL` | `NULL` | **FK** → `people(id)` `ON DELETE RESTRICT`; **required** if credit > 0 or `fulfillment_type <> 'none'` |
| `transaction_date` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | Effective business timestamp of the sale |
| `status` | `TEXT` | `NOT NULL` | `'confirmed'` | `CHECK (status IN ('confirmed', 'cancelled', 'reversed'))` |
| `subtotal_amount` | `NUMERIC(12,2)` | `NOT NULL` | — | Sum of line totals locked at creation (`CHECK (subtotal_amount >= 0)`) |
| `discount_amount` | `NUMERIC(12,2)` | `NOT NULL` | `0.00` | Transaction-level discount (`CHECK (discount_amount >= 0 AND subtotal_amount >= discount_amount)`) |
| `total_amount` | `NUMERIC(12,2)` | `NOT NULL` | *Generated* | `GENERATED ALWAYS AS (subtotal_amount - discount_amount) STORED` |
| `fulfillment_type` | `TEXT` | `NOT NULL` | `'none'` | `CHECK (fulfillment_type IN ('none', 'delivery', 'pickup'))` |
| `fulfillment_status` | `TEXT` | `NULL` | `NULL` | Validated by `chk_fulfillment_type_status` |
| `fulfillment_notes` | `TEXT` | `NULL` | `NULL` | Delivery landmark / pickup schedule notes |
| `fulfilled_at` | `TIMESTAMPTZ` | `NULL` | `NULL` | Populated when marked `'Delivered'` or `'Picked Up'` |
| `due_date` | `DATE` | `NULL` | `NULL` | Optional agreed utang due date for tracking overdue balances |
| `replaces_transaction_id` | `UUID` | `NULL` | `NULL` | **FK** → `sales_transactions(id)` `ON DELETE RESTRICT` (optional link when re-entering a reversed sale) |
| `void_reason` | `TEXT` | `NULL` | `NULL` | Required when `status IN ('cancelled', 'reversed')` |
| `voided_at` | `TIMESTAMPTZ` | `NULL` | `NULL` | Timestamp of cancellation or reversal |
| `notes` | `TEXT` | `NULL` | `NULL` | General transaction remarks |
| `created_by` | `UUID` | `NOT NULL` | — | **FK** → `auth.users(id)` `ON DELETE RESTRICT` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | — |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | — |

- **Critical Table Constraints**:
  - `chk_fulfillment_type_status`:
    ```sql
    CHECK (
      (fulfillment_type = 'none' AND fulfillment_status IS NULL) OR
      (fulfillment_type = 'delivery' AND fulfillment_status IN ('To Deliver', 'Delivered')) OR
      (fulfillment_type = 'pickup' AND fulfillment_status IN ('For Pickup', 'Picked Up'))
    )
    ```
  - `chk_fulfillment_requires_person`: `CHECK (fulfillment_type = 'none' OR person_id IS NOT NULL)`
  - `chk_void_metadata`: `CHECK ((status = 'confirmed' AND voided_at IS NULL) OR (status IN ('cancelled', 'reversed') AND voided_at IS NOT NULL AND void_reason IS NOT NULL AND char_length(trim(void_reason)) > 0))`
- **Indexes**:
  - `CREATE INDEX idx_sales_tx_status_date ON sales_transactions (status, transaction_date DESC);`
  - `CREATE INDEX idx_sales_tx_person_status ON sales_transactions (person_id, status) WHERE person_id IS NOT NULL;`
  - `CREATE INDEX idx_sales_tx_fulfillment_pending ON sales_transactions (fulfillment_type, fulfillment_status, transaction_date ASC) WHERE status = 'confirmed' AND fulfillment_status IN ('To Deliver', 'For Pickup');`

### 2.10 `sales_transaction_items`
Immutable line items of a confirmed sales transaction (`1:N` from `sales_transactions`).

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `NOT NULL` | `gen_random_uuid()` | **PK** |
| `transaction_id` | `UUID` | `NOT NULL` | — | **FK** → `sales_transactions(id)` `ON DELETE RESTRICT` |
| `product_id` | `UUID` | `NOT NULL` | — | **FK** → `products(id)` `ON DELETE RESTRICT` |
| `product_name_snapshot` | `TEXT` | `NOT NULL` | — | Preserves historical product display label even if renamed later |
| `quantity` | `INTEGER` | `NOT NULL` | — | `CHECK (quantity > 0)` |
| `unit_selling_price` | `NUMERIC(12,2)` | `NOT NULL` | — | Actual unit price charged (`CHECK (unit_selling_price >= 0)`) |
| `unit_cost_snapshot` | `NUMERIC(12,2)` | `NULL` | `NULL` | Snapshot of `products.unit_cost` at confirmation; `NULL` if product cost was unrecorded (`CHECK (unit_cost_snapshot IS NULL OR unit_cost_snapshot >= 0)`) |
| `line_total` | `NUMERIC(12,2)` | `NOT NULL` | *Generated* | `GENERATED ALWAYS AS (quantity * unit_selling_price) STORED` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | — |

- **Unique Constraint**: `UNIQUE (transaction_id, product_id)`
- **Index**: `CREATE INDEX idx_sales_tx_items_product ON sales_transaction_items (product_id);`

### 2.11 `payments`
Append-only ledger of all upfront cash payments, subsequent utang collections, and traceable payment reversals. Strictly normalized (3NF: `person_id` is derived via `transaction_id`).

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `NOT NULL` | `gen_random_uuid()` | **PK** |
| `payment_code` | `TEXT` | `NOT NULL` | — | **UNIQUE** (e.g., `PAY-20261223-0001`) |
| `transaction_id` | `UUID` | `NOT NULL` | — | **FK** → `sales_transactions(id)` `ON DELETE RESTRICT` |
| `payment_kind` | `TEXT` | `NOT NULL` | — | `CHECK (payment_kind IN ('initial_payment', 'utang_collection', 'payment_reversal'))` |
| `amount` | `NUMERIC(12,2)` | `NOT NULL` | — | Positive for payments, negative for reversals (validated by `chk_payments_signed_amount`) |
| `payment_method` | `TEXT` | `NOT NULL` | `'cash'` | `CHECK (payment_method IN ('cash', 'gcash', 'maya', 'bank_transfer', 'other'))` |
| `paid_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | Actual payment/reversal date & time |
| `reverses_payment_id` | `UUID` | `NULL` | `NULL` | **UNIQUE**, **FK** → `payments(id)` `ON DELETE RESTRICT` (prevents double-reversing the same payment) |
| `reversed_at` | `TIMESTAMPTZ` | `NULL` | `NULL` | Populated on the *original* payment row when reversed |
| `reversal_reason` | `TEXT` | `NULL` | `NULL` | Mandatory reason for reversal |
| `notes` | `TEXT` | `NULL` | `NULL` | Reference number / remarks |
| `created_by` | `UUID` | `NOT NULL` | — | **FK** → `auth.users(id)` `ON DELETE RESTRICT` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | — |

- **Critical Table Constraints**:
  - `chk_payments_signed_amount`:
    ```sql
    CHECK (
      (payment_kind IN ('initial_payment', 'utang_collection') AND amount > 0 AND reverses_payment_id IS NULL) OR
      (payment_kind = 'payment_reversal' AND amount < 0 AND reverses_payment_id IS NOT NULL AND reversal_reason IS NOT NULL AND char_length(trim(reversal_reason)) > 0)
    )
    ```
- **Indexes**:
  - `CREATE INDEX idx_payments_tx_id ON payments (transaction_id);`
  - `CREATE INDEX idx_payments_paid_at_kind ON payments (paid_at DESC, payment_kind);`

### 2.12 `stock_movements`
Immutable dual-delta inventory ledger recording every single change to physical on-hand stock or reserved stock.

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `NOT NULL` | `gen_random_uuid()` | **PK** |
| `product_id` | `UUID` | `NOT NULL` | — | **FK** → `products(id)` `ON DELETE RESTRICT` |
| `movement_type` | `TEXT` | `NOT NULL` | — | `CHECK (movement_type IN ('stock_in', 'stock_out', 'reservation_allocated', 'reservation_released', 'reversal_in', 'reversal_out', 'adjustment', 'damaged', 'missing'))` |
| `on_hand_delta` | `INTEGER` | `NOT NULL` | `0` | Signed change applied to `products.on_hand_qty` |
| `reserved_delta` | `INTEGER` | `NOT NULL` | `0` | Signed change applied to `products.reserved_qty` |
| `on_hand_after` | `INTEGER` | `NOT NULL` | — | Snapshot of `on_hand_qty` immediately after mutation (`CHECK (on_hand_after >= 0)`) |
| `reserved_after` | `INTEGER` | `NOT NULL` | — | Snapshot of `reserved_qty` immediately after mutation (`CHECK (reserved_after >= 0 AND on_hand_after >= reserved_after)`) |
| `unit_cost_snapshot` | `NUMERIC(12,2)` | `NULL` | `NULL` | Unit cost associated with movement (`CHECK (unit_cost_snapshot IS NULL OR unit_cost_snapshot >= 0)`) |
| `reference_type` | `TEXT` | `NOT NULL` | — | `CHECK (reference_type IN ('purchase', 'sale_transaction', 'manual'))` |
| `reference_id` | `UUID` | `NULL` | `NULL` | UUID of linked `purchases.id` or `sales_transactions.id` (`NULL` only for `'manual'`) |
| `reason` | `TEXT` | `NULL` | `NULL` | Mandatory for `'adjustment'`, `'damaged'`, `'missing'`, `'reversal_in'`, `'reversal_out'` |
| `created_by` | `UUID` | `NOT NULL` | — | **FK** → `auth.users(id)` `ON DELETE RESTRICT` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | — |

- **Critical Table Constraints**:
  - `chk_stock_movements_nonzero`: `CHECK (on_hand_delta <> 0 OR reserved_delta <> 0)`
  - `chk_stock_movements_deltas_by_type`:
    ```sql
    CHECK (
      (movement_type IN ('stock_in', 'reversal_in') AND on_hand_delta > 0 AND reserved_delta = 0) OR
      (movement_type = 'stock_out' AND on_hand_delta < 0 AND (reserved_delta = 0 OR reserved_delta = on_hand_delta)) OR
      (movement_type = 'reservation_allocated' AND on_hand_delta = 0 AND reserved_delta > 0) OR
      (movement_type = 'reservation_released' AND on_hand_delta = 0 AND reserved_delta < 0) OR
      (movement_type IN ('reversal_out', 'damaged', 'missing') AND on_hand_delta < 0 AND reserved_delta = 0) OR
      (movement_type = 'adjustment' AND on_hand_delta <> 0 AND reserved_delta = 0)
    )
    ```
  - `chk_stock_movements_reason`: `CHECK ((movement_type NOT IN ('adjustment', 'damaged', 'missing', 'reversal_in', 'reversal_out')) OR (reason IS NOT NULL AND char_length(trim(reason)) > 0))`
- **Indexes**:
  - `CREATE INDEX idx_stock_movements_product_date ON stock_movements (product_id, created_at DESC);`
  - `CREATE INDEX idx_stock_movements_type_date ON stock_movements (movement_type, created_at DESC);`
  - `CREATE INDEX idx_stock_movements_ref ON stock_movements (reference_type, reference_id) WHERE reference_id IS NOT NULL;`

### 2.13 `activity_logs`
Immutable audit trail powering **Feature Group 15 (Activity History)**.

| Column | Type | Nullable | Default | Constraints / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `UUID` | `NOT NULL` | `gen_random_uuid()` | **PK** |
| `actor_id` | `UUID` | `NOT NULL` | — | **FK** → `auth.users(id)` `ON DELETE RESTRICT` |
| `entity_type` | `TEXT` | `NOT NULL` | — | `CHECK (entity_type IN ('product', 'category', 'inventory', 'person', 'purchase', 'sale_transaction', 'payment', 'fulfillment', 'target', 'settings'))` |
| `entity_id` | `UUID` | `NULL` | `NULL` | Target record UUID |
| `action` | `TEXT` | `NOT NULL` | — | Machine-readable event key (e.g., `sale.confirmed`, `fulfillment.delivered`, `payment.collected`) |
| `summary` | `TEXT` | `NOT NULL` | — | Concise human-readable log sentence |
| `metadata` | `JSONB` | `NOT NULL` | `'{}'::jsonb` | Compact structured context (codes, amounts, status transitions) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | `now()` | — |

- **Indexes**:
  - `CREATE INDEX idx_activity_logs_created_at ON activity_logs (created_at DESC);`
  - `CREATE INDEX idx_activity_logs_entity ON activity_logs (entity_type, entity_id, created_at DESC);`

### 2.14 Derived Analytical & Operational SQL Views
Defined with `WITH (security_invoker = true)` (PostgreSQL 15+ standard in Supabase) so RLS on underlying tables is always respected:

1. **`v_transaction_financials`**:
   Joins `sales_transactions` with aggregated `payments` (matching reversals to their original payment's `payment_kind` via `reverses_payment_id`) and `sales_transaction_items` cost coverage:
   - `net_initial_cash_paid`: Net non-reversed `initial_payment` sum.
   - `net_utang_collected`: Net non-reversed `utang_collection` sum.
   - `net_total_paid`: `net_initial_cash_paid + net_utang_collected`.
   - `credit_issued`: For `status = 'confirmed'`, `GREATEST(total_amount - net_initial_cash_paid, 0)`; else `0`.
   - `outstanding_balance`: For `status = 'confirmed'`, `GREATEST(total_amount - net_total_paid, 0)`; else `0`.
   - `payment_status`: `'void'` if `status IN ('cancelled', 'reversed')`; `'paid'` if `outstanding_balance = 0`; `'partial'` if `net_total_paid > 0 AND outstanding_balance > 0`; `'unpaid'` if `net_total_paid = 0 AND outstanding_balance > 0`.
   - `is_fully_costed`: `BOOL_AND(unit_cost_snapshot IS NOT NULL)` across items.
   - `estimated_cogs`: `CASE WHEN BOOL_AND(unit_cost_snapshot IS NOT NULL) THEN SUM(quantity * unit_cost_snapshot) ELSE NULL END`.
2. **`v_person_utang_summary`**:
   Aggregates `v_transaction_financials` per `people.id`: total confirmed transactions, lifetime purchase value, total credit issued, total utang collected, current `outstanding_utang`, count of open utang transactions, and earliest unpaid `due_date` / `transaction_date`.
3. **`v_inventory_reconciliation`**:
   Compares `products.on_hand_qty` vs `COALESCE(SUM(stock_movements.on_hand_delta), 0)` and `products.reserved_qty` vs `COALESCE(SUM(stock_movements.reserved_delta), 0)` for continuous integrity verification.

---

## 3. Entity Relationship Diagram (ERD)

```mermaid
erDiagram
    ADMIN_PROFILES {
        uuid user_id PK
        text display_name
        timestamptz created_at
    }
    APP_SETTINGS {
        boolean singleton_key PK
        text business_name
        text currency_code
        text timezone
        integer default_low_stock_threshold
        timestamptz updated_at
    }
    PERFORMANCE_TARGETS {
        uuid id PK
        date period_month UK
        numeric sales_target
        numeric collection_target
        numeric gross_profit_target
        text notes
    }
    PRODUCT_CATEGORIES {
        uuid id PK
        text name UK
        integer sort_order
        boolean is_active
    }
    PRODUCTS {
        uuid id PK
        uuid category_id FK
        text sku UK
        text name
        text brand
        text flavor_or_variant
        text nicotine_strength
        numeric selling_price
        numeric unit_cost
        integer on_hand_qty
        integer reserved_qty
        integer available_qty
        integer low_stock_threshold
        boolean is_active
    }
    PEOPLE {
        uuid id PK
        text role_type
        text full_name
        text nickname
        text phone
        text address_notes
        boolean is_active
    }
    PURCHASES {
        uuid id PK
        text purchase_code UK
        uuid supplier_id FK
        text status
        timestamptz purchase_date
        numeric additional_cost
        timestamptz received_at
        text status_reason
        uuid created_by FK
    }
    PURCHASE_ITEMS {
        uuid id PK
        uuid purchase_id FK
        uuid product_id FK
        integer quantity
        numeric unit_cost
        numeric line_total
    }
    SALES_TRANSACTIONS {
        uuid id PK
        text transaction_code UK
        uuid person_id FK
        timestamptz transaction_date
        text status
        numeric subtotal_amount
        numeric discount_amount
        numeric total_amount
        text fulfillment_type
        text fulfillment_status
        timestamptz fulfilled_at
        date due_date
        uuid replaces_transaction_id FK
        text void_reason
        uuid created_by FK
    }
    SALES_TRANSACTION_ITEMS {
        uuid id PK
        uuid transaction_id FK
        uuid product_id FK
        text product_name_snapshot
        integer quantity
        numeric unit_selling_price
        numeric unit_cost_snapshot
        numeric line_total
    }
    PAYMENTS {
        uuid id PK
        text payment_code UK
        uuid transaction_id FK
        text payment_kind
        numeric amount
        text payment_method
        timestamptz paid_at
        uuid reverses_payment_id FK
        timestamptz reversed_at
        text reversal_reason
        uuid created_by FK
    }
    STOCK_MOVEMENTS {
        uuid id PK
        uuid product_id FK
        text movement_type
        integer on_hand_delta
        integer reserved_delta
        integer on_hand_after
        integer reserved_after
        numeric unit_cost_snapshot
        text reference_type
        uuid reference_id
        text reason
        uuid created_by FK
    }
    ACTIVITY_LOGS {
        uuid id PK
        uuid actor_id FK
        text entity_type
        uuid entity_id
        text action
        text summary
        jsonb metadata
        timestamptz created_at
    }

    PRODUCT_CATEGORIES ||--o{ PRODUCTS : "categorizes"
    PRODUCTS ||--o{ PURCHASE_ITEMS : "ordered in"
    PRODUCTS ||--o{ SALES_TRANSACTION_ITEMS : "sold in"
    PRODUCTS ||--o{ STOCK_MOVEMENTS : "tracks ledger for"
    PEOPLE ||--o{ PURCHASES : "supplies"
    PEOPLE ||--o{ SALES_TRANSACTIONS : "buys or owes on"
    PURCHASES ||--|{ PURCHASE_ITEMS : "contains"
    SALES_TRANSACTIONS ||--|{ SALES_TRANSACTION_ITEMS : "contains"
    SALES_TRANSACTIONS ||--o{ PAYMENTS : "settled by"
    SALES_TRANSACTIONS |o--o| SALES_TRANSACTIONS : "replaces"
    PAYMENTS |o--o| PAYMENTS : "reverses"
```

### Cardinality Summary
- `product_categories` **1 : 0..N** `products` (optional category assignment).
- `products` **1 : 0..N** `stock_movements`, `purchase_items`, `sales_transaction_items` (`ON DELETE RESTRICT` prevents deleting any product with historical records).
- `people` **1 : 0..N** `sales_transactions` and `purchases` (`ON DELETE RESTRICT` preserves financial accountability).
- `purchases` **1 : 1..N** `purchase_items` (enforced by atomic creation/update RPC).
- `sales_transactions` **1 : 1..N** `sales_transaction_items` and **1 : 0..N** `payments`.
- `payments` **0..1 : 0..1** `payments` via `reverses_payment_id` (`UNIQUE` self-reference ensures at most one reversal per payment).

---

## 4. Inventory & Financial Transaction Flows

### 4.1 Dual-Delta Inventory Accounting Matrix
Every stock mutation runs inside an atomic PL/pgSQL RPC that locks affected `products` rows in deterministic UUID order (`ORDER BY product_id FOR UPDATE` to prevent deadlocks), checks invariants, updates `products`, and inserts into `stock_movements`:

| Event / RPC | `movement_type` | `on_hand_delta` | `reserved_delta` | Effect on `available_qty` | Pre-Condition Check |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Purchase Receipt Confirmed** | `stock_in` | `+Q` | `0` | `+Q` | Purchase is `draft` or `ordered` |
| **Immediate Sale Confirmed** (`fulfillment_type = 'none'`) | `stock_out` | `-Q` | `0` | `-Q` | `available_qty >= Q` |
| **Pending-Fulfillment Sale Confirmed** (`To Deliver` / `For Pickup`) | `reservation_allocated` | `0` | `+Q` | `-Q` | `available_qty >= Q` |
| **Fulfillment Completed** (`Delivered` / `Picked Up`) | `stock_out` | `-Q` | `-Q` | `0` *(already deducted on reserve)* | `reserved_qty >= Q` & `on_hand_qty >= Q` |
| **Pending-Fulfillment Sale Cancelled** | `reservation_released` | `0` | `-Q` | `+Q` | Fulfillment still `To Deliver` / `For Pickup` |
| **Completed Sale Reversed (Restocked)** | `reversal_in` | `+Q` | `0` | `+Q` | Sale was `confirmed` & items physically deducted |
| **Received Purchase Reversed** | `reversal_out` | `-Q` | `0` | `-Q` | `available_qty >= Q` (cannot undercut active reservations) |
| **Manual Stock Count Gain / Loss** | `adjustment` | `+Q` or `-Q` | `0` | `+Q` or `-Q` | `available_qty + delta >= 0` & mandatory reason |
| **Damaged Stock Write-Off** | `damaged` | `-Q` | `0` | `-Q` | `available_qty >= Q` & mandatory reason |
| **Missing Stock Write-Off** | `missing` | `-Q` | `0` | `-Q` | `available_qty >= Q` & mandatory reason |

> [!TIP]
> **Continuous Ledger Reconciliation**: At any instant, for every product:
> $$\text{on\_hand\_qty} = \sum \text{on\_hand\_delta}, \quad \text{reserved\_qty} = \sum \text{reserved\_delta}, \quad \text{available\_qty} = \sum (\text{on\_hand\_delta} - \text{reserved\_delta})$$

### 4.2 Unified Sales, Inventory, Payment & Fulfillment Workflow

```mermaid
flowchart TD
    Start["Admin Submits Sale Transaction"] --> Lock["RPC Locks Product Rows (FOR UPDATE)"]
    Lock --> CheckAvail{"available_qty >= qty AND valid person rules?"}
    CheckAvail -- "No" --> Reject["Rollback & Return Clear Validation Error"]
    CheckAvail -- "Yes" --> CreateTx["Insert sales_transactions & sales_transaction_items (with unit_cost_snapshot)"]
    
    CreateTx --> CheckPay{"Initial Payment > 0?"}
    CheckPay -- "Yes (Full or Partial)" --> LogInitPay["Insert payments (kind = 'initial_payment')"]
    CheckPay -- "No (100% Utang)" --> CheckPerson["Require person_id IS NOT NULL"]
    LogInitPay --> CheckFulfill
    CheckPerson --> CheckFulfill

    CheckFulfill{"fulfillment_type?"}
    CheckFulfill -- "'none'" --> DeductNow["Update on_hand_qty (-Q) & Log 'stock_out'"]
    CheckFulfill -- "'delivery' or 'pickup'" --> ReserveNow["Update reserved_qty (+Q) & Log 'reservation_allocated'"]

    ReserveNow --> PendingState["Status: 'To Deliver' or 'For Pickup'"]
    PendingState -- "Fulfillment Completed" --> CompleteFulfill["RPC: Deduct on_hand_qty (-Q), Release reserved_qty (-Q), Log 'stock_out', Set 'Delivered' / 'Picked Up'"]
    PendingState -- "Cancelled Before Fulfillment" --> CancelTx["RPC: Release reserved_qty (-Q), Log 'reservation_released', Offset Any Payments, Set status = 'cancelled'"]

    DeductNow --> ActiveLifecycle["Active Confirmed Sale"]
    CompleteFulfill --> ActiveLifecycle

    ActiveLifecycle -- "Balance > 0 & Customer Pays" --> CollectUtang["RPC: Lock Tx, Verify amount <= outstanding_balance, Insert payments (kind = 'utang_collection')"]
    ActiveLifecycle -- "Post-Deduction Error / Return" --> ReverseTx["RPC: Offset Active Payments, Log 'reversal_in' (if restocked), Set status = 'reversed'"]
```

### 4.3 Purchase Lifecycle & Moving Weighted Average Cost (MWAC) Flow

```mermaid
stateDiagram-v2
    [*] --> draft: Create Draft Purchase (No Stock Impact)
    [*] --> ordered: Log Supplier Order (No Stock Impact)
    draft --> ordered: Mark Ordered (No Stock Impact)
    draft --> cancelled: Cancel (Reason Required)
    ordered --> cancelled: Cancel (Reason Required)
    draft --> received: Confirm Stock Receipt (rpc_confirm_purchase_receipt)
    ordered --> received: Confirm Stock Receipt (rpc_confirm_purchase_receipt)
    received --> reversed: Reverse Erroneous Receipt (rpc_reverse_purchase_receipt)
```

When `rpc_confirm_purchase_receipt(p_purchase_id)` executes:
1. Locks the `purchases` row (`FOR UPDATE`) and verifies `status IN ('draft', 'ordered')`.
2. Locks all referenced `products` rows (`ORDER BY product_id FOR UPDATE`).
3. Updates each product's Moving Weighted Average Cost (`unit_cost`) **before** incrementing `on_hand_qty` (allocating any `purchases.additional_cost` proportionally across items by line value, or directly using `purchase_items.unit_cost` when `additional_cost = 0`):
   - If `old_on_hand_qty = 0` or `old_unit_cost IS NULL`:
     $$\text{new\_unit\_cost} = \text{effective\_purchase\_unit\_cost}$$
   - If `old_on_hand_qty > 0` and `old_unit_cost IS NOT NULL`:
     $$\text{new\_unit\_cost} = \text{ROUND}\left(\frac{(\text{old\_on\_hand\_qty} \times \text{old\_unit\_cost}) + (\text{received\_qty} \times \text{effective\_purchase\_unit\_cost})}{\text{old\_on\_hand\_qty} + \text{received\_qty}}, 2\right)$$
4. Increments `products.on_hand_qty` by `received_qty` and appends a `stock_in` row to `stock_movements`.
5. Sets `purchases.status = 'received'`, `received_at = now()`, and appends an `activity_logs` entry.

### 4.4 Independence of Payment and Fulfillment States
Payment state and fulfillment state operate on **completely separate axes**:
- **Payment Axis** (derived from `sales_transactions.total_amount` and `payments`): `unpaid` ↔ `partial` ↔ `paid` (or `void`).
- **Fulfillment Axis** (stored on `sales_transactions`):
  - None: `fulfillment_type = 'none', fulfillment_status = NULL`
  - Delivery: `To Deliver` → `Delivered`
  - Pickup: `For Pickup` → `Picked Up`
- Completing a delivery (`To Deliver` → `Delivered`) **never** marks an unpaid transaction as paid and **never** alters sales revenue or COGS. Recording an utang collection (`utang_collection`) **never** alters `fulfillment_status` or `stock_movements`.

---

## 5. Business Analytics & Calculation Definitions

All period-based analytics filter timestamps converted to the configured business timezone (`Asia/Manila`, `UTC+8`):
`(timestamp_col AT TIME ZONE 'Asia/Manila')::date BETWEEN p_start_date AND p_end_date`.

### 5.1 Actual vs. Estimated Classification Matrix

| Metric | Classification | Exact Definition / Formula | Period Attribution Timestamp |
| :--- | :--- | :--- | :--- |
| **Total Sales (Gross Confirmed Sales)** | **Actual** | $$\sum_{t \in \text{Confirmed}(P)} t.\text{total\_amount}$$ | `sales_transactions.transaction_date` |
| **Initial Cash Received** | **Actual** | $$\sum_{p \in \text{Payments}(P)} p.\text{amount} \quad \text{where } \text{effective\_kind}(p) = \text{'initial\_payment'}$$ | `payments.paid_at` |
| **Credit Issued (New Utang)** | **Actual** | $$\sum_{t \in \text{Confirmed}(P)} \max\big(0,\; t.\text{total\_amount} - \text{net\_initial\_cash}(t)\big)$$ | `sales_transactions.transaction_date` |
| **Utang Collections** | **Actual** | $$\sum_{p \in \text{Payments}(P)} p.\text{amount} \quad \text{where } \text{effective\_kind}(p) = \text{'utang\_collection'}$$ *(Never added to Total Sales)* | `payments.paid_at` |
| **Total Cash Received (Total Cash Inflow)** | **Actual** | $$\text{Initial Cash Received}(P) + \text{Utang Collections}(P)$$ | `payments.paid_at` |
| **Outstanding Utang (Point-in-Time)** | **Actual** | $$\sum_{t \in \text{All Confirmed}} \max\big(0,\; t.\text{total\_amount} - \text{net\_total\_paid}(t)\big)$$ | Current open balance snapshot |
| **Confirmed Purchase Costs** | **Actual** | $$\sum_{po \in \text{Received}(P)} \left(po.\text{additional\_cost} + \sum_{i \in po} i.\text{line\_total}\right)$$ | `purchases.received_at` |
| **Cost of Goods Sold (COGS)** | **Estimated** *(MWAC snapshot)* | $$\sum_{i \in \text{CostedConfirmedItems}(P)} (i.\text{quantity} \times i.\text{unit\_cost\_snapshot})$$ | `sales_transactions.transaction_date` |
| **Estimated Gross Profit** | **Estimated** *(Guardrailed)* | $$\text{Cost-Supported Net Sales}(P) - \text{Estimated COGS}(P)$$ | `sales_transactions.transaction_date` |
| **Inventory Valuation (On-Hand / Available)** | **Estimated** *(MWAC)* | $$\sum_{pr \in \text{CostedProducts}} (pr.\text{on\_hand\_qty} \times pr.\text{unit\_cost})$$ | Current stock snapshot |
| **Best-Selling Products** | **Actual** *(Units & Revenue)* / **Estimated** *(Profit)* | Ranked by $\sum i.\text{quantity}$ (Units Sold) and net allocated line revenue across `status = 'confirmed'` transactions in period $P$ | `sales_transactions.transaction_date` |
| **Business Transaction Trends** | **Actual** | Daily/Weekly/Monthly time-series of: Transaction Count, Total Sales, Initial Cash, Credit Issued, Utang Collections, and Purchase Costs | Respective event dates in `Asia/Manila` |

> [!WARNING]
> **Profitability Guardrail Rules**:
> 1. **Discount Allocation for Partial Cost Coverage**: When a transaction has a header `discount_amount > 0`, line-level net revenue is allocated proportionally: $\text{line\_net\_revenue} = i.\text{line\_total} \times \frac{t.\text{total\_amount}}{t.\text{subtotal\_amount}}$ (or $0$ if $\text{subtotal\_amount} = 0$).
> 2. **Display Gate**:
>    - On an **individual transaction**: Display COGS and Estimated Gross Profit **only** if every line item in that transaction has `unit_cost_snapshot IS NOT NULL`. Otherwise display `"Cost data incomplete"`.
>    - On **period dashboards & analytics**: Always display an explicit `"Estimated"` badge alongside `cost_coverage_pct` (percentage of sold items/revenue backed by recorded unit costs). If `costed_item_count = 0` for the selected period, suppress Gross Profit / Margin figures completely and show an informational prompt indicating product purchase costs are required.

---

## 6. Security, RLS & Free-Tier Architecture

### 6.1 Authentication & Single-Admin Lockdown
1. **Supabase Auth**: Email + Password authentication using `@supabase/ssr` cookie-based sessions in Next.js App Router (Middleware / Proxy session refresh + Server Component / Server Action verification), with a default-enabled **Remember me** option controlling persistent cookies vs. temporary browser-session cookies (never storing passwords).
2. **Disable Public Signups**: Public user registration is disabled in Supabase Auth settings; no sign-up UI or route exists in the application.
3. **Database-Level Admin Verification (`public.is_admin()`)**:
   ```sql
   CREATE OR REPLACE FUNCTION public.is_admin()
   RETURNS boolean
   LANGUAGE sql
   STABLE
   SECURITY DEFINER
   SET search_path = public
   AS $$
     SELECT EXISTS (
       SELECT 1 FROM public.admin_profiles WHERE user_id = auth.uid()
     );
   $$;
   ```
   Every RLS policy uses `(SELECT public.is_admin())` so PostgreSQL evaluates the check once per query (`initPlan`) and rejects any non-whitelisted account even if one existed in `auth.users`.

### 6.2 Row Level Security (RLS) Policy Matrix
**RLS is enabled (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY;`) on every table in `public`.** `anon` has zero table access.

| Table | `SELECT` | `INSERT` | `UPDATE` | `DELETE` | Mutation Mechanism |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `admin_profiles` | `(SELECT is_admin())` | Blocked | `user_id = auth.uid() AND (SELECT is_admin())` | Blocked | Seeded once via SQL setup; display name editable by admin |
| `app_settings` | `(SELECT is_admin())` | Blocked | `(SELECT is_admin())` | Blocked | Singleton row updated via validated Server Action |
| `performance_targets` | `(SELECT is_admin())` | `(SELECT is_admin())` | `(SELECT is_admin())` | Blocked | Upsert by `period_month` via Server Action |
| `product_categories` | `(SELECT is_admin())` | `(SELECT is_admin())` | `(SELECT is_admin())` | Blocked | Soft-archived via `is_active` |
| `products` | `(SELECT is_admin())` | Blocked *(RPC only)* | Blocked *(RPC only)* | Blocked | Metadata & initial stock mutated via validated RPCs so `on_hand_qty` / `reserved_qty` can never be bypassed |
| `people` | `(SELECT is_admin())` | `(SELECT is_admin())` | `(SELECT is_admin())` | Blocked | Soft-archived via `is_active` |
| `purchases` | `(SELECT is_admin())` | Blocked *(RPC only)* | Blocked *(RPC only)* | Blocked | Lifecycle managed via purchase RPCs |
| `purchase_items` | `(SELECT is_admin())` | Blocked *(RPC only)* | Blocked *(RPC only)* | Blocked | Managed atomically with `purchases` |
| `sales_transactions` | `(SELECT is_admin())` | Blocked *(RPC only)* | Blocked *(RPC only)* | Blocked | Created, fulfilled, cancelled, reversed via RPCs |
| `sales_transaction_items` | `(SELECT is_admin())` | Blocked *(RPC only)* | Blocked | Blocked | Immutable after transaction creation |
| `payments` | `(SELECT is_admin())` | Blocked *(RPC only)* | Blocked *(RPC only)* | Blocked | Recorded & reversed exclusively via payment RPCs |
| `stock_movements` | `(SELECT is_admin())` | Blocked *(RPC only)* | Blocked | Blocked | Strictly append-only via inventory/sale/purchase RPCs |
| `activity_logs` | `(SELECT is_admin())` | Blocked *(RPC only)* | Blocked | Blocked | Strictly append-only audit trail |

### 6.3 Required Atomic PostgreSQL RPC Functions
All critical mutations run inside `SECURITY DEFINER` PL/pgSQL functions (`SET search_path = public`), with `EXECUTE` revoked from `PUBLIC`/`anon` and granted only to `authenticated`, beginning with `IF NOT public.is_admin() THEN RAISE EXCEPTION 'Unauthorized'; END IF;`:

1. `rpc_save_product(...)` — Creates/updates product catalog metadata (and optional opening stock via an explicit `stock_in` movement on creation only); never overwrites `on_hand_qty` or `reserved_qty` directly on edit.
2. `rpc_adjust_inventory(p_product_id, p_movement_type, p_qty_delta, p_reason, p_unit_cost)` — Atomically locks product row, validates `available_qty`, records `adjustment`, `damaged`, or `missing` in `stock_movements`, and logs activity.
3. `rpc_save_purchase_draft(...)` / `rpc_confirm_purchase_receipt(p_purchase_id)` / `rpc_cancel_or_reverse_purchase(p_purchase_id, p_action, p_reason)` — Atomic purchase creation, MWAC recalculation + `stock_in` on confirmed receipt, and safe reversal.
4. `rpc_create_sale_transaction(...)` — Atomically validates person/credit/fulfillment rules, locks product rows in UUID order, validates `available_qty`, snapshots `unit_cost`, inserts header + items, records optional `initial_payment`, deducts or reserves stock, and writes `activity_logs`.
5. `rpc_complete_fulfillment(p_transaction_id, p_notes)` — Atomically transitions `To Deliver` → `Delivered` or `For Pickup` → `Picked Up`, deducts `on_hand_qty`, releases `reserved_qty`, writes `stock_out` movement, sets `fulfilled_at`, and logs activity.
6. `rpc_record_utang_payment(p_transaction_id, p_amount, p_method, p_paid_at, p_notes)` — Locks transaction row, verifies `status = 'confirmed'` and `p_amount <= outstanding_balance`, inserts `utang_collection` payment, and logs activity.
7. `rpc_reverse_payment(p_payment_id, p_reason)` — Locks original payment, verifies not already reversed, marks `reversed_at`, inserts negative `payment_reversal` row linked via `reverses_payment_id`, and logs activity.
8. `rpc_void_sale_transaction(p_transaction_id, p_reason, p_restock_items)` — Handles **Cancellation** (if pending fulfillment: releases reservation, reverses any payments) or **Reversal** (if already deducted/fulfilled: reverses any payments, optionally logs `reversal_in` restock movements), marks transaction status, and logs activity.
9. `rpc_global_search(p_query, p_limit)` — Single-roundtrip search across `products`, `people`, `sales_transactions`, and `purchases`.
10. `rpc_get_dashboard_and_analytics(p_start_date, p_end_date)` — Consolidated server-side JSON aggregate returning KPI summaries, trend series, top products, inventory valuation, and utang aging in **1 database round-trip**.

### 6.4 Credential & Free-Tier Operational Rules
- **Never expose `SUPABASE_SERVICE_ROLE_KEY`**: Not even needed in runtime application code because authenticated SSR Server Actions call `SECURITY DEFINER` RPCs gated by `public.is_admin()` using standard `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` (publishable key) + HttpOnly auth cookies.
- **Server-Side Validation**: Every Next.js Server Action validates payloads with strict TypeScript/schema validators before calling PostgreSQL RPCs.
- **Query Discipline**: Server Components fetch page data in parallel (`Promise.all`) with explicit column lists and pagination (`LIMIT 25/50`), keeping Vercel Hobby serverless execution fast and well under Supabase Free egress/CPU limits.

---

## 7. Development Milestone Roadmap

Implementation is organized into **7 sequential, testable milestones**. No milestone may introduce unapproved features.

### Milestone 1: Project Scaffold, Authentication & Database Foundation
- **Objective**: Initialize the Next.js + TypeScript + Tailwind CSS PWA-ready shell, Supabase SSR authentication, complete versioned SQL migrations, RLS policies, views, and core atomic RPCs.
- **Features Covered**: Foundation for all modules; Settings & Security (login, session protection, single-admin guard).
- **Files / Modules Involved**:
  - `supabase/migrations/0001_initial_schema.sql`, `0002_views_and_rls.sql`, `0003_atomic_rpcs.sql`
  - `src/lib/supabase/{server.ts,client.ts,middleware.ts}`, `src/middleware.ts` (or Next.js proxy)
  - `src/app/(auth)/login/page.tsx`, `src/app/(app)/layout.tsx` (mobile-first navigation shell), `src/app/manifest.ts`
  - `src/types/database.ts`, `src/lib/validation/`
- **Dependencies**: Stage 1 approval; user-provided Supabase project URL & publishable/anon key.
- **Acceptance Criteria**:
  - All 13 tables, constraints, indexes, 3 views, RLS policies, and RPCs apply cleanly without errors.
  - Unauthenticated users are redirected to `/login`; non-admin accounts are denied access by `is_admin()`.
  - Responsive mobile-first bottom/sidebar shell renders cleanly without decorative bloat.
- **Verification Requirements**: Migration apply check, RLS negative/positive access verification, `tsc --noEmit`, ESLint, and `next build`.

### Milestone 2: Product Catalog, Categories & Inventory Ledger Management
- **Objective**: Deliver product/category management and manual inventory controls backed by the dual-delta `stock_movements` ledger.
- **Features Covered**: Feature Groups **2 (Product Management)** and **3 (Inventory Management & Stock Movement History)**.
- **Files / Modules Involved**:
  - `src/app/(app)/products/`, `src/app/(app)/inventory/`
  - `src/actions/{products.ts,inventory.ts}`
  - `src/components/products/`, `src/components/inventory/`
- **Dependencies**: Milestone 1.
- **Acceptance Criteria**:
  - Create/edit/archive categories and products (brand, flavor/variant, nicotine strength, selling price, optional unit cost, low-stock threshold — zero image fields).
  - View clear `On-Hand`, `Reserved`, and `Available` badges plus low-stock indicators.
  - Record manual `adjustment`, `damaged`, and `missing` stock movements with mandatory reasons; negative available stock is rejected atomically.
  - Inspect filterable `stock_movements` history and verify zero drift in `v_inventory_reconciliation`.
- **Verification Requirements**: Invariant tests for negative stock rejection, ledger reconciliation check, `tsc --noEmit`, ESLint, `next build`.

### Milestone 3: People Directory & Supplier Purchase Management
- **Objective**: Build the unified People module (customers & suppliers) and Purchase workflow where inventory increases strictly upon confirmed stock receipt with MWAC cost updates.
- **Features Covered**: Feature Groups **4 (People Management)** and **7 (Purchase Management)**.
- **Files / Modules Involved**:
  - `src/app/(app)/people/`, `src/app/(app)/purchases/`
  - `src/actions/{people.ts,purchases.ts}`
  - `src/components/people/`, `src/components/purchases/`
- **Dependencies**: Milestone 2.
- **Acceptance Criteria**:
  - Manage customer/supplier contacts (`full_name`, `nickname`, `phone`, `address_notes`, `role_type`).
  - Create `draft` and `ordered` purchases with zero change to `on_hand_qty`.
  - Confirm purchase receipt (`received`) and verify `stock_in` ledger entries, `on_hand_qty` increase, and accurate MWAC `unit_cost` recalculation.
  - Support purchase cancellation (pre-receipt) and safe receipt reversal (blocked if stock was already consumed/reserved below reversal quantity).
- **Verification Requirements**: Draft-vs-received stock isolation test, MWAC calculation verification, `tsc --noEmit`, ESLint, `next build`.

### Milestone 4: Unified Sales, Utang, Payments & Reversals
- **Objective**: Deliver the unified transaction workflow supporting cash sales, partial payments, 100% utang, subsequent utang collections, payment reversals, and transaction cancellations/reversals.
- **Features Covered**: Feature Groups **5 (Utang & Credit Management)** and **6 (Payment Tracking)**.
- **Files / Modules Involved**:
  - `src/app/(app)/transactions/`, `src/app/(app)/utang/`
  - `src/actions/{transactions.ts,payments.ts}`
  - `src/components/transactions/`, `src/components/utang/`
- **Dependencies**: Milestone 3.
- **Acceptance Criteria**:
  - Record fully paid, partial credit, and full credit sales in one streamlined mobile-first form.
  - Immediate sales deduct `on_hand_qty`; pending-fulfillment sales allocate `reserved_qty`.
  - Record partial and full `utang_collection` payments linked to transactions; block overpayments; verify utang collections never inflate new sales totals.
  - View per-person and per-transaction utang balances and full payment history.
  - Execute traceable payment reversals and transaction cancellations/reversals without deleting any financial rows.
- **Verification Requirements**: Concurrency/allocation check, initial-cash vs. credit-issued vs. utang-collection reconciliation, reversal balance verification, `tsc --noEmit`, ESLint, `next build`.

### Milestone 5: Delivery & Pickup Fulfillment Tracking
- **Objective**: Provide fast operational queues and status transitions for personal delivery and pickup fulfillment independent of payment status.
- **Features Covered**: Feature Group **8 (Delivery & Pickup Fulfillment Tracking)**.
- **Files / Modules Involved**:
  - `src/app/(app)/fulfillment/`
  - `src/actions/fulfillment.ts`, `src/components/fulfillment/`
- **Dependencies**: Milestone 4.
- **Acceptance Criteria**:
  - Dedicated mobile-friendly queues for `To Deliver` and `For Pickup` orders showing recipient details, `address_notes`, items, and independent payment status badge (`Paid` / `Partial` / `Unpaid`).
  - One-tap contextual completion (`To Deliver` → `Delivered`, `For Pickup` → `Picked Up`) atomically deducts `on_hand_qty` and releases `reserved_qty` without double-deducting `available_qty` or touching payment records.
- **Verification Requirements**: Payment/fulfillment independence test, reservation-to-stock-out transition check, `tsc --noEmit`, ESLint, `next build`.

### Milestone 6: Dashboard, Financial Overview, Analytics & Personal Performance
- **Objective**: Surface actionable operational KPIs, strictly separated actual vs. estimated financial analytics, product/people/inventory analytics, and monthly personal performance tracking.
- **Features Covered**: Feature Groups **1 (Dashboard)**, **9 (Financial Overview)**, **10 (Product Analytics)**, **11 (People & Payment Analytics)**, **12 (Inventory Analytics)**, and **13 (Personal Performance Tracking)**.
- **Files / Modules Involved**:
  - `src/app/(app)/page.tsx` (Dashboard), `src/app/(app)/analytics/`, `src/app/(app)/performance/`
  - `src/actions/targets.ts`, `src/components/dashboard/`, `src/components/analytics/`
- **Dependencies**: Milestone 5.
- **Acceptance Criteria**:
  - Dashboard surfaces today/period sales, cash received (split into upfront cash vs. utang collections), outstanding utang, pending deliveries/pickups, low-stock alerts, and quick-action buttons.
  - Financial & domain analytics accurately compute all Stage 1 metrics in `Asia/Manila` dates using consolidated queries.
  - Estimated COGS, Gross Profit, and Inventory Valuation clearly display `"Estimated"` badges and enforce the cost-coverage guardrail when product costs are missing.
  - Personal Performance module tracks monthly progress against `performance_targets` plus collection rate and fulfillment completion metrics.
- **Verification Requirements**: Cross-check analytics totals against raw ledger rows across mixed paid/utang/reversed/uncosted test cases, `tsc --noEmit`, ESLint, `next build`.

### Milestone 7: Global Search, Activity History, Settings & Final Hardening
- **Objective**: Complete global search & cross-module filtering, audit activity feed, operational settings & password/session security controls, and final free-tier performance polish.
- **Features Covered**: Feature Groups **14 (Global Search & Filters)**, **15 (Activity History)**, and **16 (Settings & Security)**.
- **Files / Modules Involved**:
  - `src/app/(app)/activity/`, `src/app/(app)/settings/`
  - `src/components/search/GlobalSearchModal.tsx`, `src/actions/{search.ts,settings.ts}`
- **Dependencies**: Milestone 6.
- **Acceptance Criteria**:
  - Instant single-RPC global search across products, people, sales transactions, and purchases, plus clean contextual status/date filters on list views.
  - Paginated, filterable Activity History feed showing traceable actions across all entities.
  - Settings page for business name, default low-stock threshold, password change, session sign-out, and live `v_inventory_reconciliation` health indicator.
- **Verification Requirements**: Full end-to-end regression pass across all 16 approved feature groups, verify zero excluded features exist, verify query count efficiency, `tsc --noEmit`, ESLint, and production `next build`.

---

## 8. Identified Risks & Recommended Safeguards

| # | Identified Risk | Impact | Architectural Safeguard |
| :--- | :--- | :--- | :--- |
| **1** | **Concurrent Double-Tap / Race Condition on Stock Allocation** | Over-allocating the last unit of stock or double-submitting a payment on slow mobile networks. | Lock `products` (`ORDER BY product_id FOR UPDATE`) and `sales_transactions` (`FOR UPDATE`) inside atomic PL/pgSQL RPCs, backed by `CHECK (on_hand_qty >= reserved_qty AND on_hand_qty >= 0)` + client submit-button pending locks. |
| **2** | **Misleading Gross Profit When Product Costs Are Unrecorded** | Treating missing cost (`0`) as 100% pure profit and overstating business earnings. | Store unknown cost strictly as `NULL` (never default to `0`), snapshot `unit_cost_snapshot` on `sales_transaction_items`, compute `cost_coverage_pct`, label profit/COGS/valuation as **Estimated**, and suppress transaction profit when any item lacks cost data. |
| **3** | **Double-Counting Utang Collections as New Sales** | Inflating period sales revenue when old receivables are collected. | Classify every payment explicitly with `payment_kind` (`initial_payment` vs. `utang_collection` vs. `payment_reversal`). Sales queries read `sales_transactions`; cash-flow queries read `payments`. |
| **4** | **Direct Client PostgREST Mutation Bypassing Ledger Rules** | An authenticated browser session calling `.update()` or `.delete()` directly on `products` or `payments` and corrupting history. | Block direct `INSERT`/`UPDATE`/`DELETE` via RLS on ledger-backed tables (`products`, `purchases`, `sales_transactions`, `payments`, `stock_movements`, `activity_logs`) and route all mutations exclusively through `SECURITY DEFINER` RPCs gated by `public.is_admin()`. |
| **5** | **Accidental Public Signup Exposure on Supabase** | Unauthorized third party creating an account via public anon key. | Disable public signups in Supabase Auth **and** enforce `(SELECT public.is_admin())` against the locked `admin_profiles` whitelist table on every RLS policy and RPC. |
| **6** | **UTC vs. Local Business Day Mismatch (`Asia/Manila` UTC+8)** | Late-night or early-morning sales (12:00 AM–7:59 AM PHT) falling into the previous UTC calendar day in daily summaries. | Store all timestamps as `TIMESTAMPTZ` (UTC) and perform all date-range filtering and daily/monthly grouping using `(col AT TIME ZONE 'Asia/Manila')::date`. |
| **7** | **Supabase Free Tier Inactivity Pause & Resource Limits** | Supabase Free projects pause after 7 days of zero database activity; N+1 queries waste free-tier CPU/egress. | Consolidate dashboard/analytics/search into single-roundtrip SQL views & RPCs, avoid Realtime/Storage/Edge Functions, document manual `pg_dump` / Supabase dashboard backup awareness (without building excluded automated in-app backup features), and note free-tier pause behavior transparently. |
