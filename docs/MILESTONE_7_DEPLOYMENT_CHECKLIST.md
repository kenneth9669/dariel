# VAPESTOCK — Milestone 7: Production Readiness & Deployment Checklist

Target platforms: **Supabase Free** + **Vercel Hobby** (single-administrator personal app).

## 1. Supabase Free Setup

1. Create/open your **Supabase Free** project.
2. **Authentication → Providers → Email**:
   - Keep **Email** enabled.
   - Disable *"Allow new users to sign up"* (single-admin lockdown).
3. **Authentication → Users**:
   - Create your single administrator user (check **Auto Confirm User**).
   - Copy the generated **User UUID**.
4. **SQL Editor** — run migrations in strict order (all idempotent):
   1. `supabase/migrations/0001_foundation_auth_and_settings.sql`
   2. Whitelist your admin UUID:
      ```sql
      INSERT INTO public.admin_profiles (user_id, display_name)
      VALUES ('YOUR-ADMIN-USER-UUID', 'Administrator')
      ON CONFLICT (user_id) DO NOTHING;
      ```
   3. `supabase/migrations/0002_catalog_and_inventory_ledger.sql`
   4. `supabase/migrations/0003_sales_and_transactions.sql`
   5. `supabase/migrations/0004_financial_management.sql`
   6. `supabase/migrations/0005_milestone4_refinements.sql`
   7. `supabase/migrations/0006_delivery_and_pickup.sql`
   8. `supabase/migrations/0007_delete_product.sql`
5. **Authentication → URL Configuration**:
   - Set **Site URL** to your production Vercel URL (e.g., `https://your-app.vercel.app`).
   - Add `https://your-app.vercel.app/auth/callback` to **Redirect URLs**.

## 2. Vercel Hobby Deployment

1. Import this repository into **Vercel** (Framework Preset: **Next.js**).
2. Add **Environment Variables** in Vercel Project Settings (**Production** and **Preview**):
   - `NEXT_PUBLIC_SUPABASE_URL` — Supabase Project URL
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` — Supabase Anon / Publishable Key
   - `NEXT_PUBLIC_APP_URL` — Your production Vercel URL (optional, defaults cleanly)
3. **Security Check**: Never add `SUPABASE_SERVICE_ROLE_KEY` to Vercel client/public variables.
4. Build settings (default):
   - Build Command: `npm run build`
   - Install Command: `npm install`
   - Output Directory: `.next`
5. Deploy and verify the production smoke test below.

## 3. Post-Deployment Smoke Test

- [ ] Sign in with **Remember me** enabled (session persists across browser restart).
- [ ] Verify sign-in fails for any non-whitelisted email.
- [ ] Add a product using simplified Add Product (`Dispo`, `Battery`, or `Pods`, multiple flavors + quantities).
- [ ] Record a **Cash** sale and verify stock deducts once and change calculates accurately.
- [ ] Record an **Utang** sale, collect a partial/full Cash payment on `/customers`, and verify revenue is not duplicated.
- [ ] Schedule a **Delivery** and a **Pickup** order on `/fulfillment`, complete one, cancel one, and verify stock deducts only for the completed order.
- [ ] Record a **Stock Loss (Lugi)** on `/inventory`, verify historical record stays visible, and verify active Lugi resets when stock reaches `0`.
- [ ] Open `/analytics` and verify `This Month` (`Asia/Manila`) charts, Cash vs. Utang donut, Best Sellers, Utang Overview, Inventory Health, and Lugi Analytics.
- [ ] Test **Delete Product** on an unused product (succeeds) and on a product with history (blocked with clear explanation).
- [ ] Verify mobile layout on phone viewport (bottom nav bar, drawer, modals, tables/cards).
