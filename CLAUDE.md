# Steermaster Inventory Dashboard (employee PWA)

Vite + React 19 + TypeScript + Tailwind + Supabase. Original layout (Dashboard, Inventory, Orders,
Appointments, Settings) with features added on top: roles, stock history, order history,
appointment technicians, Customers, Past Invoices (with PDF preview), Staff & Technicians, Reports
(CSV per section), Activity (audit log written by `zz_log_activity` triggers into `activity_log`).
Telegram agent (Strands + Gemini) lives in `agent/` (see `agent/README.md`); it only calls the `agent_*`
database functions and logs to `agent_log`.
(The Enquiries page was removed from the UI; its `enquiries` table and `operationsApi.enquiries` remain.)

## Rules
- Keep the ORIGINAL page layouts; add features with minimal, matching edits. Do not redesign.
  (A full rebuild exists on local branch `rebuild-v2` for reference only.)
- The Supabase project holds LIVE business data. Schema changes only as new additive files in
  `supabase/migrations/`; the owner applies them in the SQL editor. Never write to the live DB.
- `inventory_new.quantity` = AVAILABLE quantity. Existing live triggers subtract/restore it when
  order_items are inserted/updated/deleted; see `supabase/migrations/20261018100001_live_triggers_baseline.sql`.
- Sales staff must never see cost/profit (`useAuth().isManager`); RLS allows staff-only access.
- New-feature data access: `src/services/operations.ts`. Legacy access: `src/services/api.ts`.
- The public website (separate repo, in production) is NOT touched yet; its prepared changes are
  in a git stash there and `../website-shared-db-additions-2026-10-18.patch`.

## Commands (verified)
| Purpose | Command |
|---|---|
| Typecheck (baseline: 191 pre-existing errors, mostly unused backup files) | `npx tsc --noEmit` |
| Build | `npm run build` |
| DB tests (migrations + seed + tests on throwaway postgres:17) | `scripts/sql-test/run.sh` |
| Local backend (Postgres + Auth + REST, needs Docker `postgres:17`) | `scripts/devstack/start.sh` / `stop.sh` / `reset-db.sh` |
| Refresh local copy of live data (read-only; output git-ignored) | `node scripts/devstack/pull-live-data.mjs` |
| Dev server on local backend | `npx vite --mode devstack --port 3000` |
| Telegram agent invoice renderer (bundle dashboard PDF template) | `agent/invoice/build.sh` |
| Telegram agent tests (needs devstack + built renderer; no keys) | `cd agent && .venv/bin/pytest -q` |
| Telegram agent, local (needs keys in `agent/.env`; not yet run with real keys) | `cd agent && .venv/bin/python main.py` |

Local test logins are listed at the top of `supabase/seed.sql` (local only).
