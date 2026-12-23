# VAPESTOCK — Supabase Database Setup (Through Milestone 4)

## 1. Configure Supabase Authentication (Free Tier)
1. Open your **Supabase Free** project dashboard.
2. In **Authentication → Providers → Email**:
   - Keep **Email** enabled.
   - Turn **OFF** *"Allow new users to sign up"* (single-administrator lockdown).
3. In **Authentication → Users**:
   - Click **Add user → Create new user** and create your single administrator email & password (check **Auto Confirm User**).
   - Copy the generated user **UUID**.

## 2. Apply SQL Migrations in Order
Open **SQL Editor** in the Supabase Dashboard and run each migration in order:

### Step 2A — Milestone 1 Foundation (`0001`)
Run [`migrations/0001_foundation_auth_and_settings.sql`](./migrations/0001_foundation_auth_and_settings.sql), then whitelist your administrator UUID:

```sql
INSERT INTO public.admin_profiles (user_id, display_name)
VALUES ('YOUR-ADMIN-USER-UUID', 'Administrator')
ON CONFLICT (user_id) DO NOTHING;
```

### Step 2B — Milestone 2 Catalog & Inventory Ledger (`0002`)
Run [`migrations/0002_catalog_and_inventory_ledger.sql`](./migrations/0002_catalog_and_inventory_ledger.sql).

### Step 2C — Milestone 3 Sales & Transaction Management (`0003`)
Run [`migrations/0003_sales_and_transactions.sql`](./migrations/0003_sales_and_transactions.sql).

### Step 2D — Milestone 4 Financial Tracking & Business Management (`0004`)
Run [`migrations/0004_financial_management.sql`](./migrations/0004_financial_management.sql).

This migration safely extends `sales_transactions` (backfilling existing Milestone 3 rows) and creates:
- `public.customers` & `public.rpc_save_customer`
- `public.customer_payments` & `public.rpc_record_utang_payment`
- `public.rpc_create_sale_transaction_v2` (paid & credit sales + Walk-in / Delivery / Pickup fulfillment)
- `public.rpc_update_fulfillment_status`
- `public.suppliers`, `public.purchases`, `public.purchase_items` & `public.rpc_save_supplier`, `public.rpc_create_purchase`, `public.rpc_receive_purchase`
- `public.stock_losses`, `public.stock_loss_seq` & `public.rpc_record_stock_loss` (Stock Adjustments & Lugi Tracking — extends `stock_movements` constraints for `expired`, `lost`, and `stock_loss`)
- `public.rpc_get_business_performance_summary` (includes `losses_today`, `losses_month`, `losses_count_month`, and `losses_all_costed_month` separate from Gross Profit)

### Step 2E — Milestone 4 Refinements (`0005`)
Run [`migrations/0005_milestone4_refinements.sql`](./migrations/0005_milestone4_refinements.sql).
- Adds active Lugi cycle tracking & automatic reset trigger when `on_hand_qty` reaches `0` (historical records preserved).
- Ensures approved categories `Dispo`, `Battery`, `Pods`.
- Adds `public.rpc_create_product_flavors` for simplified multi-flavor Add Product.

### Step 2F — Milestone 6 Delivery & Pickup Management (`0006`)
Run [`migrations/0006_delivery_and_pickup.sql`](./migrations/0006_delivery_and_pickup.sql).
- Creates `public.fulfillment_orders`, `rpc_create_fulfillment_order`, `rpc_complete_fulfillment_order`, and `rpc_cancel_fulfillment_order`.
- Extends `rpc_get_business_performance_summary` with `completed_deliveries` and `completed_pickups`.

### Step 2G — Delete Product Safety RPC (`0007`)
Run [`migrations/0007_delete_product.sql`](./migrations/0007_delete_product.sql).
- Creates `public.rpc_delete_product` blocking permanent deletion whenever stock, sales, ledger, loss, purchase, or fulfillment records exist.

## 3. Connect Local Environment
Ensure `.env.local` at the project root defines:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`

> **Security Note**: Never place `SUPABASE_SERVICE_ROLE_KEY` in `NEXT_PUBLIC_*` variables or client code.
