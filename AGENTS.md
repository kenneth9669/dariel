# VAPESTOCK Agent Instructions

Before planning, designing, modifying, or reviewing anything in this repository, **always read and follow the VAPESTOCK project skill**:

- [`.agent/skills/vapestock/SKILL.md`](./.agent/skills/vapestock/SKILL.md)
- [`docs/STAGE_1_ARCHITECTURE_AND_PLAN.md`](./docs/STAGE_1_ARCHITECTURE_AND_PLAN.md) (Stage 1 Database Schema, Flows, Security & Milestone Roadmap)

## Core Rules Summary

1. **Source of Truth**: `.agent/skills/vapestock/SKILL.md` defines VAPESTOCK's project identity, technology stack (Next.js, TypeScript, Tailwind CSS, Supabase PostgreSQL/Auth/RLS, Vercel Hobby), free-tier constraints, approved functional scope, excluded features, domain business logic, database/security standards, UI/UX principles, and development workflow.
2. **Scope Discipline**: Implement only approved functionality and never introduce excluded features unless explicitly instructed by the user.
3. **Traceability & Safety**: Preserve atomic inventory/financial integrity, enforce Supabase RLS, never expose service-role keys to the client, and never reopen completed stages without a concrete technical blocker or new evidence.
4. **Current Status (Milestones 1–7 Complete — Production-Ready)**: Cash-only new payments (`Cash` and `Utang` only — no GCash/Other for new entries; historical records preserved), `Delivery` / `Pickup` only (no new Walk-in entries), approved categories (`Dispo`, `Battery`, `Pods`) with simplified multi-flavor Add Product, active Lugi reset on zero stock (historical losses preserved), visual in-app Reports & Analytics (`/analytics` — native SVG line/donut charts, Asia/Manila `This Month` default, period vs current snapshots, losses by product), standalone Delivery & Pickup Management (`/fulfillment` with migration `0006_delivery_and_pickup.sql`), safe permanent **Delete Product** (`rpc_delete_product` in `0007_delete_product.sql` — blocks deletion if any stock, sales, ledger, loss, purchase, or fulfillment reference exists), and deployment checklist ([`docs/MILESTONE_7_DEPLOYMENT_CHECKLIST.md`](./docs/MILESTONE_7_DEPLOYMENT_CHECKLIST.md)).

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
