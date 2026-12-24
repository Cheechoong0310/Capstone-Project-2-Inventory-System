# Steermaster Telegram agent

Staff chat with a Telegram bot to check stock ("is the F30 meter at the port?"), look up customers and orders,
or paste a customer's details to prepare an order. Built with Strands Agents + Gemini.

**Safety**
- Only Telegram accounts linked to an active staff login can use it. Each request runs as that staff member.
- The bot never sees costs or profit.
- The model can only prepare a draft. An order is saved only when the staff member taps **✅ Create order**.
- Every message, tool call, reply and confirmation goes to `agent_log`. Changes appear in the dashboard's
  Activity page with source `telegram`.

Database side: `supabase/migrations/20261101110000_telegram_agent.sql`, tests in
`supabase/tests/database/08_telegram_agent.test.sql`.

## Run on your laptop (against the local database)

1. Start the local backend from the repo root. This also writes `SUPABASE_SERVICE_ROLE_KEY` into `.env.devstack`:
   `scripts/devstack/start.sh`
2. Fill in `agent/.env`. Copy `.env.example` if it doesn't exist, then set:
   - `TELEGRAM_BOT_TOKEN`, from @BotFather
   - `GEMINI_API_KEY`
3. Link your Telegram account to a local test login. Send `/start` to the bot; it replies with your Telegram ID. Then run:
   ```bash
   docker exec -i steermaster-devdb psql -U postgres -c "insert into telegram_links (telegram_user_id, staff_id) select <YOUR_ID>, id from staff_profiles where email = 'owner@steermaster.test';"
   ```
4. Run the bot. It runs in polling mode, so no public URL is needed:
   ```bash
   cd agent && .venv/bin/python main.py
   ```

Setup, one time (the second command bundles the dashboard's invoice template for the bot; rerun it after
changing `src/lib/pdfTemplateGenerator.ts`):
```bash
cd agent && python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
agent/invoice/build.sh
```

Tests (local devstack must be running; no keys needed):
```bash
cd agent && .venv/bin/pytest -q
```

## Link staff on the live project

Run this in the Supabase SQL Editor after applying the migration. Each staff member gets their ID by sending `/start` to the bot.
```sql
insert into telegram_links (telegram_user_id, staff_id, telegram_username)
select <TELEGRAM_ID>, id, '<their @username>' from staff_profiles where email = '<their login email>';
```
To remove access: `delete from telegram_links where telegram_user_id = <TELEGRAM_ID>;`

## What staff see

- Formatted replies with status icons: 🟢 Ready Stock, 🚢 at customs / port, 🚚 Delivery In Progress, 📦 Pending Delivery,
  🕓 Pending Dispatch, 🔧 Pending Installation, 🔴 Sold Out.
- Tap-to-choose buttons when several stock rows match, plus suggested next steps. A tap is sent to the agent as the
  staff member's reply.
- An order card with **✅ Create order / ✖️ Cancel**. After Create, a **📄 Invoice PDF** button sends the invoice
  using the dashboard's template, and saves it to Past Invoices.

## Deploy to Google Cloud Run

Run `agent/invoice/build.sh` first. The bundle is git-ignored but uploaded via `.gcloudignore`. Then run from `agent/`. The values come from the live project, not the devstack:
```bash
gcloud run deploy steermaster-agent --source . --region asia-southeast1 --allow-unauthenticated \
  --set-env-vars MODE=webhook,GEMINI_MODEL=gemini-3.5-flash,SUPABASE_URL=https://<project>.supabase.co,WEBHOOK_URL=https://<service-url> \
  --set-secrets TELEGRAM_BOT_TOKEN=telegram-bot-token:latest,GEMINI_API_KEY=gemini-api-key:latest,SUPABASE_SERVICE_ROLE_KEY=supabase-service-key:latest,WEBHOOK_SECRET=telegram-webhook-secret:latest
```
- On startup the service registers its `/telegram` webhook with Telegram.
- Each update is fully handled before the request returns, because Cloud Run throttles CPU after a response.
- Conversation memory lives in memory, so a new instance starts a fresh chat. Drafts and logs are in the database.
