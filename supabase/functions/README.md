# Edge Functions

Not deployed by the build. Deploy from the project root (after `supabase link --project-ref <ref>`):

```
supabase functions deploy staff-admin
supabase functions deploy daily-summary --no-verify-jwt
supabase functions deploy update-tracking-status
```

`daily-summary` is called by the scheduler without a user JWT, so it is protected by its own `x-cron-secret` header.

| Function | Caller | Purpose |
|---|---|---|
| `staff-admin` | Dashboard (Settings > Staff) with the signed-in user's JWT | Invite staff / send password reset. Caller must be an active owner/admin; only owners may invite an owner. |
| `daily-summary` | Scheduler | Emails low stock, overdue orders, today's installations and new-enquiry count. |
| `update-tracking-status` | Scheduler | Refreshes inventory shipping status from the courier. |

## Secrets

Set with `supabase secrets set NAME=<value>` (names only here). `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided automatically.

- `staff-admin`: `DASHBOARD_URL` (optional; invite and reset links land on `<DASHBOARD_URL>/login`).
- `daily-summary`: `CRON_SECRET` (required); `RESEND_API_KEY`, `SUMMARY_EMAIL_TO` (comma-separated allowed), `SUMMARY_EMAIL_FROM` (all three needed to send; otherwise the function returns the summary as JSON and sends nothing).
- `update-tracking-status`: none.

## Scheduling daily-summary (Supabase Cron)

Enable the `pg_cron` and `pg_net` extensions (Dashboard > Database > Extensions). Keep the secret in Vault if you can.

```sql
-- 08:00 Kuala Lumpur = 00:00 UTC
select cron.schedule('daily-summary', '0 0 * * *', $$
  select net.http_post(
    url := 'https://<project-ref>.supabase.co/functions/v1/daily-summary',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', '<CRON_SECRET>'),
    body := '{}'::jsonb);
$$);
```

Test once by hand: `curl -X POST -H "x-cron-secret: <CRON_SECRET>" https://<project-ref>.supabase.co/functions/v1/daily-summary`.

## Auth settings (Dashboard > Authentication)

- URL Configuration: set **Site URL** to the deployed dashboard and add `<dashboard-url>/login` to **Redirect URLs** (invite and reset links are rejected otherwise).
- Providers > Email: turn **off** "Allow new users to sign up" so only invited staff can have accounts.

Until `staff-admin` is deployed, Settings > Staff shows "Staff invitations need the staff-admin function deployed".
