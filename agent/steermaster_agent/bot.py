"""Telegram handlers: who-is-this check, agent turn, draft confirmation card, Create / Cancel buttons."""

from __future__ import annotations

import asyncio
import html
import logging
import secrets
import time
from collections import deque
from datetime import datetime

import httpx
from strands import Agent
from telegram import InlineKeyboardButton, InlineKeyboardMarkup, InputFile, Message, Update
from telegram.constants import ParseMode
from telegram.error import BadRequest
from telegram.constants import ChatAction
from telegram.ext import Application, CallbackQueryHandler, CommandHandler, ContextTypes, MessageHandler, filters

from google.genai import errors as genai_errors

from .agent import MYT, build_agent, gemini
from .config import Settings
from .db import Database, DBError
from .formatting import render_draft, strip_tags, to_telegram_html
from .invoice import InvoiceError, render_invoice_pdf
from .tools import ChatContext

log = logging.getLogger(__name__)
TELEGRAM_LIMIT = 4000
MAX_MESSAGES = 20  # per staff member
PER_SECONDS = 600  # ...per 10 minutes, to protect the Gemini quota
RETRY_DELAYS = (2, 6)  # seconds; Gemini 503 "high demand" / 429 spikes are usually brief


class Sessions:
    """One agent per chat, kept in memory. A restart (or a new Cloud Run instance) starts a fresh conversation;
    drafts and logs live in the database, so nothing important is lost."""

    def __init__(self, db: Database, settings: Settings) -> None:
        self.db = db
        self.settings = settings
        self.agents: dict[int, tuple[Agent, ChatContext, str]] = {}
        self.locks: dict[int, asyncio.Lock] = {}
        self.recent: dict[int, deque[float]] = {}
        self.picks: dict[str, tuple[int, str]] = {}  # button token -> (telegram user id, reply text)

    def allow(self, telegram_user_id: int) -> bool:
        now = time.monotonic()
        q = self.recent.setdefault(telegram_user_id, deque())
        while q and now - q[0] > PER_SECONDS:
            q.popleft()
        if len(q) >= MAX_MESSAGES:
            return False
        q.append(now)
        return True

    def lock(self, chat_id: int) -> asyncio.Lock:
        return self.locks.setdefault(chat_id, asyncio.Lock())

    def get(self, ctx: ChatContext) -> tuple[Agent, ChatContext]:
        today = datetime.now(MYT).date().isoformat()
        existing = self.agents.get(ctx.chat_id)
        if existing and existing[1].staff_id == ctx.staff_id:
            agent, old_ctx, built_on = existing
            old_ctx.new_drafts.clear()
            if built_on == today:
                return agent, old_ctx
            # New day: rebuild so the instructions carry today's date, keep the conversation.
            fresh = build_agent(self.db, old_ctx, self.settings.gemini_api_key, self.settings.gemini_model)
            fresh.messages = agent.messages
            self.agents[ctx.chat_id] = (fresh, old_ctx, today)
            return fresh, old_ctx
        agent = build_agent(self.db, ctx, self.settings.gemini_api_key, self.settings.gemini_model)
        self.agents[ctx.chat_id] = (agent, ctx, today)
        return agent, ctx

    def reset(self, chat_id: int) -> None:
        self.agents.pop(chat_id, None)

    async def run_turn(self, agent: Agent, ctx: ChatContext, prompt: str):
        """Run one agent turn. On a busy/overloaded model: retry, then try the fallback model once.
        The conversation is rolled back before each retry so a failed attempt leaves no half-finished turn."""
        snapshot = list(agent.messages)
        primary = agent.model
        plan = [(primary, 0), (primary, RETRY_DELAYS[0]), (primary, RETRY_DELAYS[1])]
        if self.settings.gemini_fallback_model and self.settings.gemini_fallback_model != self.settings.gemini_model:
            plan.append((gemini(self.settings.gemini_api_key, self.settings.gemini_fallback_model), 0))
        try:
            for attempt, (model, delay) in enumerate(plan):
                await asyncio.sleep(delay)
                agent.messages[:] = list(snapshot)
                agent.model = model
                ctx.model = model.config.get("model_id", "")
                for draft_id in ctx.new_drafts:  # drafts from a failed attempt would never be shown
                    try:
                        await self.db.rpc("agent_cancel_order_draft", p_telegram_user_id=ctx.telegram_user_id, p_draft_id=draft_id)
                    except Exception:
                        log.warning("could not cancel abandoned draft %s", draft_id)
                ctx.new_drafts.clear()
                ctx.choices.clear()
                try:
                    return await agent.invoke_async(prompt)
                except (genai_errors.ServerError, genai_errors.ClientError) as err:
                    busy = isinstance(err, genai_errors.ServerError) or getattr(err, "code", None) == 429
                    if not busy or attempt == len(plan) - 1:
                        raise
                    log.warning("Gemini busy on %s (%s), retrying", ctx.model, getattr(err, "code", "?"))
        except Exception:
            agent.messages[:] = snapshot  # keep the conversation as it was before this message
            raise
        finally:
            agent.model = primary


async def send_html(message: Message, text: str, reply_markup=None) -> Message:
    """Send model or card text as Telegram HTML; fall back to plain text if Telegram rejects the markup."""
    chunks = [text[i:i + TELEGRAM_LIMIT] for i in range(0, max(len(text), 1), TELEGRAM_LIMIT)] or [""]
    sent = None
    for n, chunk in enumerate(chunks):
        markup = reply_markup if n == len(chunks) - 1 else None
        try:
            sent = await message.reply_text(chunk or "(no reply)", parse_mode=ParseMode.HTML, reply_markup=markup)
        except BadRequest:
            sent = await message.reply_text(strip_tags(chunk) or "(no reply)", reply_markup=markup)
    return sent


def build_application(settings: Settings, db: Database, **builder_options) -> Application:
    sessions = Sessions(db, settings)
    builder = Application.builder().token(settings.telegram_bot_token)
    for name, value in builder_options.items():
        builder = getattr(builder, name)(value)
    app = builder.build()

    def log_base(ctx: ChatContext) -> dict:
        return dict(telegram_user_id=ctx.telegram_user_id, telegram_username=ctx.telegram_username,
                    staff_id=ctx.staff_id, chat_id=ctx.chat_id)

    async def identify(update: Update) -> ChatContext | None:
        user = update.effective_user
        chat = update.effective_chat
        me = await db.rpc("agent_whoami", p_telegram_user_id=user.id)
        if not me:
            text = update.effective_message.text if update.effective_message else ""
            await db.log(telegram_user_id=user.id, telegram_username=user.username or "", chat_id=chat.id,
                         kind="denied", input={"text": (text or "")[:500]})
            await update.effective_message.reply_text(
                f"This Telegram account is not linked to a Steermaster staff login yet.\n"
                f"Your Telegram ID is {user.id} — send it to the owner to link you.")
            return None
        return ChatContext(
            telegram_user_id=user.id, telegram_username=user.username or "", chat_id=chat.id,
            staff_id=me["staff_id"], staff_name=me["name"], staff_role=me["role"], model=settings.gemini_model)

    async def on_start(update: Update, _: ContextTypes.DEFAULT_TYPE) -> None:
        ctx = await identify(update)
        if ctx:
            await send_html(update.effective_message,
                f"Hi <b>{ctx.staff_name}</b>! 👋\n\n"
                "• Ask about stock: <i>\"is the F30 meter here yet?\"</i>\n"
                "• Look up a customer or order by phone or car plate\n"
                "• Paste a customer's details to prepare an order\n\n"
                "/new starts a fresh conversation.")

    async def on_new(update: Update, _: ContextTypes.DEFAULT_TYPE) -> None:
        sessions.reset(update.effective_chat.id)
        await update.effective_message.reply_text("Started a fresh conversation.")

    async def handle(ctx: ChatContext, text: str, message: Message, tg: ContextTypes.DEFAULT_TYPE) -> None:
        """One staff message (typed, or a tapped choice) -> agent turn -> reply, cards and buttons."""
        if not sessions.allow(ctx.telegram_user_id):
            await db.log(**log_base(ctx), kind="denied", input={"text": text[:500]}, output={"reason": "rate limit"})
            await message.reply_text("That's a lot of messages — please wait a few minutes and try again.")
            return
        async with sessions.lock(ctx.chat_id):
            agent, ctx = sessions.get(ctx)
            prompt = text
            if ctx.notes:
                prompt = "(Update since your last reply: " + " ".join(ctx.notes) + ")\n\n" + text
                ctx.notes.clear()
            await db.log(**log_base(ctx), kind="message", input={"text": text})
            await tg.bot.send_chat_action(ctx.chat_id, ChatAction.TYPING)
            started = time.monotonic()
            try:
                result = await sessions.run_turn(agent, ctx, prompt)
                reply = str(result)
                usage = result.metrics.accumulated_usage
                await db.log(**log_base(ctx), kind="reply", output={"text": reply}, model=ctx.model,
                             duration_ms=int((time.monotonic() - started) * 1000),
                             input_tokens=usage.get("inputTokens"), output_tokens=usage.get("outputTokens"))
            except Exception as err:  # model or network failure: tell the user, keep the bot alive
                log.exception("agent turn failed")
                await db.log(**log_base(ctx), kind="error", output={"error": f"{type(err).__name__}: {err}"[:1000]},
                             model=ctx.model)
                busy = isinstance(err, (genai_errors.ServerError, genai_errors.ClientError))
                await message.reply_text(
                    "The AI service is busy right now. Please send that again in a minute — I still remember our chat."
                    if busy else "Sorry, something went wrong on my side. Please try again in a moment.")
                return

            choices = list(ctx.choices)
            ctx.choices.clear()
            if reply.strip() or not choices:
                await send_html(message, to_telegram_html(reply))
            for question, options in choices:
                rows = []
                for label, reply_text in options:
                    token = secrets.token_urlsafe(9)
                    sessions.picks[token] = (ctx.telegram_user_id, reply_text)
                    rows.append([InlineKeyboardButton(label, callback_data=f"pick:{token}")])
                if len(sessions.picks) > 2000:  # forget the oldest buttons
                    for old in list(sessions.picks)[:1000]:
                        sessions.picks.pop(old, None)
                await send_html(message, to_telegram_html(question or "Choose one:"), InlineKeyboardMarkup(rows))
            for draft_id in list(ctx.new_drafts):
                draft = await db.rpc("agent_get_order_draft", p_telegram_user_id=ctx.telegram_user_id, p_draft_id=draft_id)
                if not draft:
                    continue
                buttons = InlineKeyboardMarkup([[
                    InlineKeyboardButton("✅ Create order", callback_data=f"confirm:{draft_id}"),
                    InlineKeyboardButton("✖️ Cancel", callback_data=f"cancel:{draft_id}"),
                ]])
                await send_html(message, render_draft(draft), buttons)
            ctx.new_drafts.clear()

    async def on_text(update: Update, tg: ContextTypes.DEFAULT_TYPE) -> None:
        ctx = await identify(update)
        if ctx:
            await handle(ctx, update.effective_message.text or "", update.effective_message, tg)

    async def on_button(update: Update, tg: ContextTypes.DEFAULT_TYPE) -> None:
        query = update.callback_query
        action, _, arg = (query.data or "").partition(":")
        user = query.from_user
        await query.answer()
        me = await db.rpc("agent_whoami", p_telegram_user_id=user.id)
        if not me:
            await query.edit_message_reply_markup(None)
            return
        chat_id = query.message.chat.id
        base = dict(telegram_user_id=user.id, telegram_username=user.username or "", staff_id=me["staff_id"], chat_id=chat_id)
        card = query.message.text_html or query.message.text or ""

        if action == "pick":
            picked = sessions.picks.pop(arg, None)
            if not picked or picked[0] != user.id:
                await query.edit_message_reply_markup(None)
                await query.message.reply_text("That button has expired — please type your answer instead.")
                return
            label = next((b.text for row in query.message.reply_markup.inline_keyboard for b in row
                          if b.callback_data == query.data), "")
            await query.edit_message_text(f"{card}\n\n👉 {html.escape(label, quote=False)}", parse_mode=ParseMode.HTML)
            ctx = ChatContext(telegram_user_id=user.id, telegram_username=user.username or "", chat_id=chat_id,
                              staff_id=me["staff_id"], staff_name=me["name"], staff_role=me["role"],
                              model=settings.gemini_model)
            await handle(ctx, picked[1], query.message, tg)
            return

        note = ""
        try:
            if action == "confirm":
                order_id = await db.rpc("agent_confirm_order_draft", p_telegram_user_id=user.id, p_draft_id=arg)
                await db.log(**base, kind="confirm", input={"draft_id": arg}, output={"order_id": order_id})
                note = f"Draft {arg} was confirmed and saved as order #{order_id}."
                await query.edit_message_text(f"{card}\n\n✅ <b>Created as order #{order_id}</b>", parse_mode=ParseMode.HTML)
                await query.message.reply_text(
                    f"Order #{order_id} saved. Need the invoice?",
                    reply_markup=InlineKeyboardMarkup([[InlineKeyboardButton("📄 Invoice PDF", callback_data=f"invoice:{order_id}")]]))
            elif action == "cancel":
                await db.rpc("agent_cancel_order_draft", p_telegram_user_id=user.id, p_draft_id=arg)
                await db.log(**base, kind="cancel", input={"draft_id": arg})
                note = f"Draft {arg} was cancelled by the staff member; nothing was saved."
                await query.edit_message_text(f"{card}\n\n✖️ Cancelled. Nothing was saved.", parse_mode=ParseMode.HTML)
            elif action == "invoice" and arg.isdigit():
                await tg.bot.send_chat_action(chat_id, ChatAction.UPLOAD_DOCUMENT)
                data = await db.rpc("agent_issue_invoice", p_telegram_user_id=user.id, p_order_id=int(arg))
                pdf = await render_invoice_pdf(data)
                await db.log(**base, kind="invoice", input={"order_id": int(arg)},
                             output={"invoice_number": data.get("invoiceNumber")})
                await query.edit_message_reply_markup(None)
                await query.message.reply_document(
                    InputFile(pdf, filename=f"Invoice_{data.get('phoneNumber') or 'customer'}_{data.get('invoiceNumber')}.pdf"),
                    caption=f"Invoice #{data.get('invoiceNumber')} for order #{arg} (also saved in Past Invoices).")
            else:
                return
        except (DBError, httpx.HTTPError, InvoiceError, asyncio.TimeoutError) as err:
            if isinstance(err, httpx.HTTPError):
                err = DBError("Could not reach the database. Nothing was saved; please tap again.")
            if isinstance(err, (InvoiceError, asyncio.TimeoutError)):
                log.exception("invoice failed")
                err = DBError("Could not make the PDF right now. Please try again, or download it from the dashboard.")
            await db.log(**base, kind="error", tool_name=action, input={"arg": arg}, output={"error": str(err)})
            await query.message.reply_text(f"⚠️ {err}")
            note = f"{action} for {arg} failed: {err}"
        existing = sessions.agents.get(chat_id)
        if existing and note:
            existing[1].notes.append(note)

    private = filters.ChatType.PRIVATE
    app.add_handler(CommandHandler("start", on_start, filters=private))
    app.add_handler(CommandHandler("new", on_new, filters=private))
    app.add_handler(MessageHandler(private & filters.TEXT & ~filters.COMMAND, on_text))
    app.add_handler(CallbackQueryHandler(on_button, pattern=r"^((confirm|cancel):[0-9a-f-]{36}|invoice:\d{1,12}|pick:[\w-]{12})$"))
    return app
