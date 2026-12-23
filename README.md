# VAPESTOCK

Personal Vape Inventory & Financial Management System built for fast single-administrator mobile & desktop operation within **Supabase Free** and **Vercel Hobby** constraints.

## Technology Stack
- **Next.js 16** (App Router, Server Components & Server Actions)
- **React 19** & **TypeScript** (strict mode)
- **Tailwind CSS v4** (mobile-first responsive & PWA-ready layout)
- **Supabase** (`@supabase/supabase-js` & `@supabase/ssr` — PostgreSQL, Auth, Row Level Security)

## Active Milestones
- **Milestone 1**: Project Foundation, Single-Admin Auth + Remember Me, App Settings, Mobile-First Shell ([`docs/MILESTONE_1_FOUNDATION.md`](./docs/MILESTONE_1_FOUNDATION.md))
- **Milestone 2**: Product Catalog, Categories & Dual-Delta Inventory Movement Ledger + **Premium Bento Fintech UI Redesign** ([`docs/MILESTONE_2_PRODUCTS_AND_INVENTORY.md`](./docs/MILESTONE_2_PRODUCTS_AND_INVENTORY.md))
- **Milestone 3**: Sales & Transaction Management, Automatic Stock Deduction, Profit Calculation & Sales History ([`docs/MILESTONE_3_SALES_AND_TRANSACTIONS.md`](./docs/MILESTONE_3_SALES_AND_TRANSACTIONS.md))
- **Milestone 4**: Financial Tracking & Business Management — Customers, Utang/Credit & Payments, Delivery/Pickup Fulfillment, Suppliers & Purchases, and Business Performance ([`docs/MILESTONE_4_FINANCIAL_MANAGEMENT.md`](./docs/MILESTONE_4_FINANCIAL_MANAGEMENT.md))

## Local & Supabase Setup

1. **Install packages**:
   ```bash
   npm install
   ```
2. **Configure environment variables**:
   Copy `.env.example` to `.env.local` and set:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
3. **Apply Supabase SQL Migrations**:
   Follow [`supabase/README.md`](./supabase/README.md) to run:
   - [`supabase/migrations/0001_foundation_auth_and_settings.sql`](./supabase/migrations/0001_foundation_auth_and_settings.sql) (+ whitelist your admin UUID in `public.admin_profiles`)
   - [`supabase/migrations/0002_catalog_and_inventory_ledger.sql`](./supabase/migrations/0002_catalog_and_inventory_ledger.sql)
   - [`supabase/migrations/0003_sales_and_transactions.sql`](./supabase/migrations/0003_sales_and_transactions.sql)
   - [`supabase/migrations/0004_financial_management.sql`](./supabase/migrations/0004_financial_management.sql)
4. **Run locally**:
   ```bash
   npm run dev
   ```

## Quality Checks
- `npm run typecheck` — Strict TypeScript check (`tsc --noEmit`)
- `npm run lint` — ESLint check (`eslint-config-next` core-web-vitals + TypeScript)
- `npm run build` — Production build verification
