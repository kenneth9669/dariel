# VAPESTOCK — Mock Data Seed Instructions (Optional)

These scripts are **optional** and are **never** run automatically during migrations or deployment.

## 1. Load Mock Data
1. Ensure migrations `0001`–`0007` are applied and your single administrator user is whitelisted in `public.admin_profiles`.
2. Open **Supabase Dashboard → SQL Editor**.
3. Paste and run [`mock_data.sql`](./mock_data.sql).
4. Refresh VAPESTOCK to inspect:
   - **Overview (`/`)**: Today/Monthly revenue, gross profit, margins, outstanding & overdue utang, pending/completed deliveries & pickups, and Lugi totals.
   - **Products (`/products`) & Inventory (`/inventory`)**: 18 fictional products across `Dispo`, `Battery`, and `Pods` (including low-stock and 0-stock items), 4 Lugi records, and a reconciled `stock_movements` ledger (`0 Drift`).
   - **Sales (`/sales`) & Customers (`/customers`)**: 36 Cash sales + 8 Utang sales (unpaid, overdue, partially paid, and fully paid) across the previous and current months.
   - **Delivery & Pickup (`/fulfillment`)**: Pending, completed, and cancelled orders.
   - **Reports & Analytics (`/analytics`)**: Line chart, Cash vs. Utang donut chart, Best Sellers, Utang Overview, Inventory Health, and Lugi Analytics.

## 2. Remove Only Mock Data
To remove **only** the mock data while keeping all real records intact:
1. Open **Supabase Dashboard → SQL Editor**.
2. Paste and run [`remove_mock_data.sql`](./remove_mock_data.sql).
