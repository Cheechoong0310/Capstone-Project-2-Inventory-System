# Steermaster Automotive — Inventory System

Capstone Project 2 · Bachelor of Software Engineering, Year 3

An internal business management system for an automotive accessories business. The application supports inventory, orders, invoices, appointments, customer management, reporting and staff access control in one dashboard.

## Features

- Inventory management with stock and order status tracking, filtering and search
- Order management, customer records and appointment scheduling
- Invoice creation, PDF generation and invoice management
- Dashboard with revenue, profit and operational summaries
- Multi-currency cost and selling-price tracking (RMB and MYR)
- Role-based access for owners, administrators and sales staff
- Manager-only reports, team management and activity history
- Supabase authentication and PostgreSQL persistence

## Technology stack

React 19, TypeScript, Vite, Tailwind CSS, React Router, Supabase (PostgreSQL and Auth), Recharts, Radix UI, jsPDF and pdf-lib.

## Getting started

**Requirements:** Node.js 22 or newer and npm.

Use an isolated local or hosted demo database. Do not connect development environments to production data.

### Option A — Apple silicon Mac with Docker Desktop

Start Docker Desktop, then run:

```bash
npm install
docker pull postgres:17
./scripts/devstack/start.sh
npx vite --mode devstack --port 3000
```

Open [http://localhost:3000](http://localhost:3000).

- Local-only demo accounts and their demo password are documented in `supabase/seed.sql`.
- The initial start downloads the local Supabase Auth and PostgREST components.
- `./scripts/devstack/stop.sh` stops the backend and removes the local database. A subsequent start recreates demo data unless a local live-data copy was explicitly supplied.

### Option B — Hosted Supabase (Windows, Linux or Mac)

1. Create a new, empty Supabase project.
2. Run the SQL files in `supabase/migrations/` in filename order using the SQL Editor.
3. In **Authentication > Users**, create a test user and confirm their email.
4. Assign that user an owner profile using the same email:

   ```sql
   insert into public.staff_profiles (id, email, full_name, role)
   select id, email, 'Demo Owner', 'owner'
   from auth.users where email = 'you@example.com';
   ```

   Repeat with other test accounts and the roles `admin` or `sales` as needed.

5. Run `supabase/demo-data.sql` on the empty demo database.
6. Copy `.env.example` to `.env` and configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` using your demo project's values.
7. Start the development server:

   ```bash
   npm install
   npm run dev
   ```

Open [http://localhost:3000](http://localhost:3000).

If sign-in succeeds but no records are shown, check that the user has a corresponding `staff_profiles` row. Never use the demo password on a live system or commit real environment variables or database exports.

## Project structure

```text
src/pages/          Dashboard and application screens
src/components/     Reusable UI, layout and invoice components
src/contexts/       Authentication context
src/services/       Database access and operations
src/lib/            Supabase client, calculations and PDF utilities
src/types/          TypeScript definitions
supabase/migrations/ Database schema and migrations
supabase/seed.sql   Local development accounts
supabase/demo-data.sql  Fictional demo records
scripts/devstack/   Local backend setup
docs/              Feature and integration documentation
agent/             Optional Telegram agent (separate setup)
```

## Available scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run preview` | Preview the production build |
| `npm run lint` | TypeScript type checking |

## Deployment

Build and deploy with a Vite-compatible hosting provider such as Vercel. Configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the hosting environment, and use the correct database access policies and staff roles.

The optional Telegram agent has separate configuration; see [agent/README.md](agent/README.md).

## Related project

[Steermaster Landing Page & CMS](https://github.com/Cheechoong0310/Capstone-Project-2-Landing-Page) — the public-facing product website and catalogue CMS.

## Copyright

Published for capstone project review. Public repository visibility does not grant a software or asset reuse licence. Steermaster Automotive retains its rights unless otherwise stated.
