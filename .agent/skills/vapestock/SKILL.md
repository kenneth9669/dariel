---
name: vapestock
description: >-
  Complete project context, functional scope, domain business rules, free-tier
  constraints, database/security architecture, UI/UX standards, and mandatory
  development workflow for VAPESTOCK (Personal Vape Inventory & Financial
  Management System). Always read and follow this skill before planning,
  designing, implementing, modifying, or reviewing any code, schema, or
  documentation in this project.
---

# VAPESTOCK Project Skill & Development Standards

This skill is the authoritative source of project knowledge, domain rules, and engineering standards for **VAPESTOCK**. Every agent working in this workspace must read and follow these instructions before making changes.

---

## 1. Project Identity

- **Project Name**: VAPESTOCK
- **System Type**: Personal Vape Inventory & Financial Management System
- **Purpose**: Manage products, inventory, purchases, people, utang (credit), payments, fulfillment, and personal business performance.
- **Intended Use**: Personal use, initially operated by a single administrator.
- **Positioning Boundaries**: VAPESTOCK is **not** a public online store and **not** a commercial multi-branch management platform.

---

## 2. Technology Stack

- **Framework**: Next.js
- **Language**: TypeScript
- **Styling**: Tailwind CSS
- **Database**: Supabase PostgreSQL
- **Authentication**: Supabase Authentication
- **Authorization & Data Protection**: Supabase Row Level Security (RLS)
- **Hosting / Deployment**: Vercel Hobby deployment
- **Client Architecture**: Mobile-first responsive interface and PWA-friendly architecture

---

## 3. Free-Tier and Resource Requirements

Design and build the system to operate efficiently within **Supabase Free** and **Vercel Hobby** limits.

### Resource Rules
- Avoid unnecessary database queries (batch reads sensibly, fetch only required columns, paginate or bound lists where appropriate).
- Use appropriate database indexes on foreign keys, status filters, search fields, and timestamp columns.
- Avoid unnecessary Supabase Realtime subscriptions.
- Avoid Supabase Storage because product images are not required.
- Do not introduce paid services or subscriptions without a genuine technical necessity.
- Avoid unnecessary external APIs and Edge Functions.
- Keep database operations efficient and scalable.
- Do not promise or hardcode assumptions that free-tier services will remain free or uninterrupted permanently.
- Structure the application cleanly so it can be upgraded to paid tiers or expanded infrastructure later without requiring a major rewrite.

---

## 4. Functional Scope

### Approved Feature Groups
Only implement features belonging to these approved capability areas:

1. Dashboard and business overview
2. Product management
3. Inventory management and stock movement history
4. People management
5. Utang and credit management
6. Payment tracking
7. Purchase management
8. Delivery and pickup fulfillment tracking
9. Financial overview
10. Product analytics
11. People and payment analytics
12. Inventory analytics
13. Personal performance tracking
14. Global search and filters
15. Activity history
16. Settings and security

### Explicitly Excluded Features
Do **not** introduce any of the following features unless explicitly requested by the user later:

- Product images
- Notifications
- PDF or Excel exports
- In-app automated backup functionality
- General operating expense tracking
- POS or checkout systems
- Online shopping cart or public storefront
- Employee management
- Delivery personnel assignment
- GPS or route tracking
- Multiple branches
- Advanced forecasting

---

## 5. Domain & Business Logic Rules

### Inventory Management
- Every inventory change **must** generate a traceable stock movement record.
- Track movement categories covering:
  - Stock-in
  - Stock-out
  - Adjustments
  - Damaged items
  - Missing items
- Prevent negative stock and duplicate stock allocation at both application and database levels.
- Maintain separate **physical on-hand** and **reserved** quantities.
- Compute available stock strictly as:
  `Available stock = On-hand stock - Reserved stock`
- Confirmed supplier/restock purchases increase inventory **only** when the stock receipt is confirmed.

### Recommended Transaction and Inventory Workflow
Use the following as the proposed default workflow (subject to final confirmation during design/implementation):

1. **Pending Fulfillment**: When a transaction is confirmed and fulfillment is pending, **reserve** the required inventory (`reserved` increases; physical `on-hand` remains unchanged until fulfilled).
2. **Fulfillment Completed**: When delivery or pickup is completed, **deduct** the reserved quantity from physical `on-hand` stock and **release** the reservation (recording the stock-out movement).
3. **Immediate / No Fulfillment Requirement**: If a transaction has no fulfillment requirement, **deduct** physical `on-hand` inventory immediately when the transaction is confirmed.
4. **Cancellation**: If a transaction is cancelled before fulfillment completion, **release** its reservation without recording a completed stock-out.
5. **Atomic Validation**: Validate stock availability atomically (within a database transaction / locked operation) so two concurrent operations can never allocate the same inventory.

### Utang (Credit) and Payments
- Support both **fully paid** and **credit (utang)** transactions within a single unified transaction workflow.
- Support **partial** and **full** payments.
- Calculate outstanding balances from the recorded transaction amount minus associated valid payments.
- Keep all payment records explicitly linked to their respective transactions.
- Record payment dates and payment methods for every payment.
- **Revenue vs. Collection Separation**: Never count collections from existing/old utang as new sales.
- Maintain complete payment history and transaction history.
- **No Silent Deletions**: Never silently delete financial records to fix mistakes; use traceable reversals or adjustments.

### Fulfillment
- Fulfillment tracking is **optional** per transaction.
- **Delivery statuses**: `To Deliver`, `Delivered`
- **Pickup statuses**: `For Pickup`, `Picked Up`
- **Independence**: Payment status and fulfillment status must remain completely independent (e.g., an order can be paid but `To Deliver`, or `Delivered` on utang with an outstanding balance).
- The administrator personally handles all deliveries and pickups.
- Do not introduce third-party logistics, driver dispatch, or employee-management functionality.

### Financial Accuracy
Keep the following financial metrics strictly distinct in queries, domain logic, and UI presentation:

- **New sales and transactions** (gross transaction value booked in the period)
- **Cash received at the initial transaction** (immediate upfront payment on new transactions)
- **Credit issued** (new utang created from unpaid or partially paid transactions)
- **Collections from existing utang** (subsequent payments received against prior unpaid balances)
- **Outstanding balances** (remaining unpaid receivable amounts)
- **Purchase costs** (inventory procurement/restock expenditures)
- **Cost of goods sold (COGS)** (product cost attributable to sold items)
- **Estimated gross profit** (sales minus supported COGS)

> **Profitability Guardrail**: Only display profitability calculations (COGS, margins, estimated gross profit) when the underlying product cost and transaction item cost records actually exist to support them accurately.

---

## 6. Database and Architecture Standards

- Design normalized, relational PostgreSQL tables.
- Use appropriate primary keys and foreign keys with explicit referential integrity.
- Apply database constraints (`CHECK`, `NOT NULL`, `UNIQUE`, foreign key constraints) to enforce invariants such as non-negative quantities and valid statuses.
- Enable and enforce **Supabase Row Level Security (RLS)** on all application tables, even though the system initially has a single administrator.
- Keep all financial and inventory histories traceable and auditable.
- Use PostgreSQL transactions or atomic database RPC functions for critical multi-step inventory, reservation, transaction, and payment mutations.
- Avoid storing redundant calculated values unless there is a clearly justified performance reason; if cached/denormalized columns are ever used, keep them transactionally consistent.
- Manage all database schema changes exclusively through versioned **database migrations**.
- Keep authentication and authorization logic secure on every route, server action, and API boundary.
- **Credential Safety**: Never expose Supabase `service_role` credentials in client-side code or browser bundles.
- Validate all important business and financial operations on the server side (and/or inside PostgreSQL constraints/functions), never relying solely on client validation.

---

## 7. UI/UX Standards

- **Mobile-First & PWA-Friendly**: Design primarily for fast mobile daily use while scaling cleanly to tablet and desktop viewports.
- **Clean Dashboard**: Provide a modern, high-clarity, professional operational dashboard.
- **Streamlined Navigation**: Minimize unnecessary navigation layers.
- **Reachable Primary Actions**: Keep high-frequency actions (recording transactions, logging payments, updating fulfillment, checking stock) visible and quick to reach.
- **Contextual Controls**: Prefer inline/contextual actions over deeply nested menus.
- **Unambiguous Statuses**: Display clear visual badges/indicators for inventory levels, payment states, and fulfillment statuses (`To Deliver`, `Delivered`, `For Pickup`, `Picked Up`).
- **Actionable Summaries**: Present concise summaries and visual indicators without clutter.
- **Design Consistency**: Reuse consistent components, spacing, typography, and interaction patterns across modules.
- **Smart Grouping**: Group advanced filters or secondary options intelligently without hiding or removing useful capabilities.
- **Zero Decorative Friction**: Do not add decorative animations or UI complexity that slows down daily data entry and lookups.

---

## 8. Mandatory Development Workflow

Every agent working on VAPESTOCK must follow this sequence:

1. **Read the VAPESTOCK skill** (`.agent/skills/vapestock/SKILL.md`) before planning or writing code.
2. **Read existing project instructions** (`AGENTS.md` and any architecture/migration documentation).
3. **Understand existing architecture** and file structure before modifying files.
4. **Implement only approved functionality** — strictly respect the excluded features list.
5. **Avoid unnecessary redesigns or repeated audits** of stable modules.
6. **Preserve working features** and existing data contracts when extending the system.
7. **Minimize dependencies** — do not install new packages without a clear technical need.
8. **Test affected functionality** specifically and thoroughly after making changes.
9. **Verify code health** by running TypeScript type-checking, linting, and production build checks whenever applicable.
10. **Document key decisions** — record important architectural decisions and database schema/migration changes clearly.

### Stage Discipline
Do **not** reopen completed development stages unless there is a specific technical blocker or new concrete evidence requiring a correction.

### Delete Product Safety Rule (Migration `0007_delete_product.sql`)
- Permanent deletion is executed exclusively through `public.rpc_delete_product` (admin-only `SECURITY DEFINER` RPC).
- Deletion is permitted **only** when `on_hand_qty = 0`, `reserved_qty = 0`, and zero rows exist referencing the product in `stock_movements`, `sales_transaction_items`, `stock_losses`, `purchase_items`, and `fulfillment_orders`.
- Never cascade-delete financial or inventory history; direct the admin to archive the product instead when deletion is blocked.

### Reports & Analytics Dashboard (`/analytics`)
- Uses native SVG/CSS visualizations (line chart for Revenue & Gross Profit, donut chart for Cash vs. Utang, horizontal progress bars for Best Sellers and Losses by Product) with zero external charting dependencies.
- Defaults to `This Month` in `Asia/Manila` timezone with `Today`, `This Week`, `This Month`, `Last Month`, and `Custom Date Range` filters.
- Clearly distinguishes current point-in-time snapshots (Inventory Health, Outstanding/Overdue Utang) from selected-period metrics (Revenue, Gross Profit, Payments Collected, Historical Lugi, Profit After Lugi).
