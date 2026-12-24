"""Entry point.

  MODE=polling  -> run on your laptop; the bot asks Telegram for new messages (no public URL needed).
  MODE=webhook  -> run on Cloud Run; Telegram POSTs updates to /telegram. Each update is fully handled
                   before the HTTP response returns, because Cloud Run throttles CPU once a request ends.
"""

import asyncio
import contextlib
import hmac
import logging
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).with_name(".env"))

from steermaster_agent.bot import build_application  # noqa: E402
from steermaster_agent.config import load_settings  # noqa: E402
from steermaster_agent.db import Database  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logging.getLogger("httpx").setLevel(logging.WARNING)
log = logging.getLogger("steermaster_agent")


def run_polling() -> None:
    settings = load_settings()
    db = Database(settings.supabase_url, settings.supabase_service_key)
    app = build_application(settings, db)
    log.info("Polling Telegram (model %s, database %s). Ctrl+C to stop.", settings.gemini_model, settings.supabase_url)
    app.run_polling(drop_pending_updates=True)


def run_webhook() -> None:
    import uvicorn
    from starlette.applications import Starlette
    from starlette.requests import Request
    from starlette.responses import PlainTextResponse, Response
    from starlette.routing import Route
    from telegram import Update

    settings = load_settings()
    db = Database(settings.supabase_url, settings.supabase_service_key)
    app = build_application(settings, db, updater=None)
    seen: set[int] = set()  # Telegram retries slow deliveries; handle each update once per instance

    async def telegram(request: Request) -> Response:
        given = request.headers.get("X-Telegram-Bot-Api-Secret-Token", "")
        if not hmac.compare_digest(given.encode(), settings.webhook_secret.encode()):
            return Response(status_code=403)
        try:
            update = Update.de_json(await request.json(), app.bot)
        except ValueError:
            return Response(status_code=400)
        if update.update_id in seen:
            return Response()
        seen.add(update.update_id)
        if len(seen) > 5000:
            seen.clear()
        await app.process_update(update)
        return Response()

    async def health(_: Request) -> Response:
        return PlainTextResponse("ok")

    @contextlib.asynccontextmanager
    async def lifespan(_: Starlette):
        await app.initialize()
        await app.start()
        await app.bot.set_webhook(f"{settings.webhook_url}/telegram", secret_token=settings.webhook_secret,
                                  allowed_updates=["message", "callback_query"])
        yield
        await app.stop()
        await app.shutdown()
        await db.close()

    web = Starlette(routes=[Route("/telegram", telegram, methods=["POST"]), Route("/healthz", health)],
                    lifespan=lifespan)
    uvicorn.run(web, host="0.0.0.0", port=settings.port)


if __name__ == "__main__":
    import os

    if os.environ.get("MODE", "polling").strip().lower() == "webhook":
        run_webhook()
    else:
        asyncio.set_event_loop(asyncio.new_event_loop())
        run_polling()
