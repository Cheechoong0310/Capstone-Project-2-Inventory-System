"""Integration tests against the LOCAL devstack (scripts/devstack/start.sh). No Gemini or Telegram needed:
the tools are invoked through Strands exactly as the model would call them.

Run:  cd agent && .venv/bin/pytest -q
"""

from __future__ import annotations

import os
import re
from pathlib import Path

import httpx
import pytest
from dotenv import dotenv_values

from steermaster_agent.agent import build_agent
from steermaster_agent.bot import render_draft
from steermaster_agent.db import Database
from steermaster_agent.tools import ChatContext
from strands.models.model import Model

ROOT = Path(__file__).resolve().parents[2]
ENV = dotenv_values(ROOT / ".env.devstack")
URL = ENV.get("VITE_SUPABASE_URL", "")
KEY = ENV.get("SUPABASE_SERVICE_ROLE_KEY", "")
OWNER = "11111111-1111-1111-1111-111111111111"  # supabase/seed.sql
TG_USER = 777001

pytestmark = pytest.mark.skipif(not (URL.startswith("http://127.0.0.1") and KEY),
                                reason="local devstack not running (scripts/devstack/start.sh)")


def rest() -> httpx.Client:
    return httpx.Client(base_url=f"{URL}/rest/v1", headers={"apikey": KEY, "Authorization": f"Bearer {KEY}"})


@pytest.fixture(scope="module", autouse=True)
def link_and_stock():
    with rest() as c:
        c.delete("/telegram_links", params={"telegram_user_id": f"eq.{TG_USER}"})
        c.post("/telegram_links", json={"telegram_user_id": TG_USER, "staff_id": OWNER, "telegram_username": "pytest"}).raise_for_status()
        item = c.post("/inventory_new", headers={"Prefer": "return=representation"}, json={
            "purchase_date": "2026-11-01", "product_name": "Pytest Agent Meter", "quantity": 2, "location": "KL",
            "shipping_status": "Delivered", "inventory_status": "Ready Stock", "cost_rm": 400}).json()[0]
        yield item
        c.delete("/orders", params={"customer_number": "in.(0198887777,019-888 7777)"})
        c.delete("/inventory_new", params={"id": f"eq.{item['id']}"})
        c.delete("/telegram_links", params={"telegram_user_id": f"eq.{TG_USER}"})


def make_ctx() -> ChatContext:
    return ChatContext(telegram_user_id=TG_USER, telegram_username="pytest", chat_id=TG_USER, staff_id=OWNER,
                       staff_name="Owner (test)", staff_role="owner", model="test")


@pytest.mark.asyncio
async def test_whoami_and_unlinked():
    db = Database(URL, KEY)
    assert (await db.rpc("agent_whoami", p_telegram_user_id=TG_USER))["role"] == "owner"
    assert await db.rpc("agent_whoami", p_telegram_user_id=123) is None
    await db.close()


@pytest.mark.asyncio
async def test_unlinked_user_gets_error_from_tools():
    db = Database(URL, KEY)
    ctx = make_ctx()
    ctx.telegram_user_id = 123
    agent = build_agent(db, ctx, api_key="unused", model_id="gemini-3.5-flash")
    result = agent.tool.search_stock(query="meter", record_direct_tool_call=False)
    assert "not linked" in str(result).lower()
    await db.close()


@pytest.mark.asyncio
async def test_search_stock_has_no_costs():
    db = Database(URL, KEY)
    agent = build_agent(db, make_ctx(), api_key="unused", model_id="gemini-3.5-flash")
    result = agent.tool.search_stock(query="pytest agent meter", record_direct_tool_call=False)
    text = str(result)
    assert "Pytest Agent Meter" in text and "cost" not in text.lower()
    await db.close()


@pytest.mark.asyncio
async def test_draft_then_confirm(link_and_stock):
    db = Database(URL, KEY)
    ctx = make_ctx()
    agent = build_agent(db, ctx, api_key="unused", model_id="gemini-3.5-flash")
    result = agent.tool.create_order_draft(
        customer_number="019-888 7777", customer_name="Pytest Customer", car_plate="vbn 4321",
        items=[{"inventory_id": link_and_stock["id"], "quantity": 1, "selling_price_rm": 1500}],
        deposit_rm=500, installation_date="15/11/2026", installation_time="11:00", record_direct_tool_call=False)
    assert "draft prepared" in str(result)
    assert len(ctx.new_drafts) == 1
    draft = await db.rpc("agent_get_order_draft", p_telegram_user_id=TG_USER, p_draft_id=ctx.new_drafts[0])
    card = render_draft(draft)
    assert "Pytest Agent Meter ×1" in card and "Balance: <b>RM 1,000.00</b>" in card and "VBN 4321" in card

    with rest() as c:  # drafting must not take stock
        assert c.get("/inventory_new", params={"id": f"eq.{link_and_stock['id']}", "select": "quantity"}).json()[0]["quantity"] == 2

    order_id = await db.rpc("agent_confirm_order_draft", p_telegram_user_id=TG_USER, p_draft_id=ctx.new_drafts[0])
    with rest() as c:
        order = c.get("/orders", params={"id": f"eq.{order_id}"}).json()[0]
        stock = c.get("/inventory_new", params={"id": f"eq.{link_and_stock['id']}", "select": "quantity"}).json()[0]
        logged = c.get("/agent_log", params={"telegram_user_id": f"eq.{TG_USER}", "kind": "eq.tool", "select": "tool_name"}).json()
        activity = c.get("/activity_log", params={"table_name": "eq.orders", "record_id": f"eq.{order_id}",
                                                   "select": "actor_name,source"}).json()
    assert order["total_cost_rm"] == 400 and order["balance_rm"] == 1000 and order["order_date"] == "15/11/2026"
    assert stock["quantity"] == 1
    assert {"search_stock", "create_order_draft"} <= {r["tool_name"] for r in logged}
    assert activity[0] == {"actor_name": "Owner (test)", "source": "telegram"}
    await db.close()


@pytest.mark.asyncio
async def test_draft_errors_reach_the_model(link_and_stock):
    db = Database(URL, KEY)
    agent = build_agent(db, make_ctx(), api_key="unused", model_id="gemini-3.5-flash")
    result = agent.tool.create_order_draft(
        customer_number="0198887777", items=[{"inventory_id": link_and_stock["id"], "quantity": 5, "selling_price_rm": 1}],
        record_direct_tool_call=False)
    assert "Not enough stock" in str(result)
    await db.close()


class ScriptedModel(Model):
    """Stands in for Gemini: replays fixed turns using the same stream events Strands' Gemini provider emits."""

    def __init__(self, turns):
        self.turns = list(turns)
        self.config = {"model_id": "scripted"}

    def update_config(self, **kw):
        self.config.update(kw)

    def get_config(self):
        return self.config

    async def structured_output(self, *a, **kw):
        raise NotImplementedError

    async def stream(self, messages, tool_specs=None, system_prompt=None, **kwargs):
        kind, payload = self.turns.pop(0)(messages)
        yield {"messageStart": {"role": "assistant"}}
        if kind == "tool":
            name, args = payload
            yield {"contentBlockStart": {"start": {"toolUse": {"name": name, "toolUseId": f"t{len(self.turns)}"}}}}
            yield {"contentBlockDelta": {"delta": {"toolUse": {"input": __import__("json").dumps(args)}}}}
            yield {"contentBlockStop": {}}
            yield {"messageStop": {"stopReason": "tool_use"}}
        else:
            yield {"contentBlockStart": {"start": {}}}
            yield {"contentBlockDelta": {"delta": {"text": payload}}}
            yield {"contentBlockStop": {}}
            yield {"messageStop": {"stopReason": "end_turn"}}
        yield {"metadata": {"usage": {"inputTokens": 10, "outputTokens": 5, "totalTokens": 15}, "metrics": {"latencyMs": 1}}}


def last_tool_result(messages) -> str:
    for m in reversed(messages):
        for block in m.get("content", []):
            if "toolResult" in block:
                return str(block["toolResult"]["content"])
    return ""


@pytest.mark.asyncio
async def test_full_agent_turn_prepares_a_draft(link_and_stock):
    """Paste details -> model searches stock -> drafts the order -> replies; nothing saved until confirm."""
    item_id = link_and_stock["id"]
    model = ScriptedModel([
        lambda m: ("tool", ("search_stock", {"query": "pytest agent meter"})),
        lambda m: ("tool", ("create_order_draft", {
            "customer_number": "019-888 7777", "car_plate": "JKL 1", "deposit_rm": 0,
            "items": [{"inventory_id": item_id, "quantity": 1, "selling_price_rm": 999}]}))
            if re.search(rf"inventory_id\W+{item_id}\b", last_tool_result(m)) else ("text", "stock not found"),
        lambda m: ("text", "Draft ready, please check and tap Create."),
    ])
    db = Database(URL, KEY)
    ctx = make_ctx()
    agent = build_agent(db, ctx, api_key="unused", model_id="scripted", model=model)
    result = await agent.invoke_async("Ali 019-888 7777 JKL 1, Pytest Agent Meter RM999")
    assert "tap Create" in str(result)
    assert len(ctx.new_drafts) == 1
    draft = await db.rpc("agent_get_order_draft", p_telegram_user_id=TG_USER, p_draft_id=ctx.new_drafts[0])
    assert draft["status"] == "pending" and draft["total_rm"] == 999
    await db.rpc("agent_cancel_order_draft", p_telegram_user_id=TG_USER, p_draft_id=ctx.new_drafts[0])


@pytest.mark.asyncio
async def test_busy_model_retries_then_falls_back(monkeypatch, link_and_stock):
    """Gemini 503 on the first try: the turn is retried, the conversation is not lost, and the reply arrives."""
    from google.genai import errors as genai_errors
    from steermaster_agent import bot as bot_module
    from steermaster_agent.config import Settings

    monkeypatch.setattr(bot_module, "RETRY_DELAYS", (0, 0))
    calls = {"n": 0}

    def busy_then_ok(messages):
        calls["n"] += 1
        if calls["n"] == 1:
            raise genai_errors.ServerError(503, {"error": {"code": 503, "message": "high demand", "status": "UNAVAILABLE"}})
        return ("text", "ok after retry")

    settings = Settings("t", "k", "scripted", "", URL, KEY, "polling", "", "", 8080)
    db = Database(URL, KEY)
    sessions = bot_module.Sessions(db, settings)
    ctx = make_ctx()
    agent = build_agent(db, ctx, api_key="unused", model_id="scripted", model=ScriptedModel([busy_then_ok, busy_then_ok]))
    agent.messages.append({"role": "user", "content": [{"text": "earlier message"}]})
    agent.messages.append({"role": "assistant", "content": [{"text": "earlier reply"}]})
    result = await sessions.run_turn(agent, ctx, "hello")
    assert str(result).strip() == "ok after retry" and calls["n"] == 2
    assert agent.messages[0]["content"][0]["text"] == "earlier message"


def test_html_is_safe_and_formatted():
    from steermaster_agent.formatting import to_telegram_html
    out = to_telegram_html('**X3 Meter** <b>ok</b> <a href="http://evil">x</a> `WXY 1234` 1 < 2 & 3')
    assert out.startswith("<b>X3 Meter</b> <b>ok</b>")
    assert "<a " not in out and "&lt;a href" in out
    assert "<code>WXY 1234</code>" in out and "1 &lt; 2 &amp; 3" in out


def test_status_labels():
    from steermaster_agent.formatting import status_label
    assert status_label("Ready Stock") == "🟢 Ready Stock"
    assert status_label("Pending Installation", "马来西亚清关中(清关中)").startswith("🚢")
    assert status_label("Sold Out", "清关中") == "🔴 Sold Out"


@pytest.mark.asyncio
async def test_offer_choices_queues_buttons():
    db = Database(URL, KEY)
    ctx = make_ctx()
    agent = build_agent(db, ctx, api_key="unused", model_id="gemini-3.5-flash")
    agent.tool.offer_choices(question="Which one?", options=[
        {"label": "KL · 2 left", "reply": "Use the KL one"}, {"label": "JB · 1 left", "reply": "Use the JB one"}],
        record_direct_tool_call=False)
    assert ctx.choices == [("Which one?", [("KL · 2 left", "Use the KL one"), ("JB · 1 left", "Use the JB one")])]
    result = agent.tool.search_stock(query="pytest agent meter", record_direct_tool_call=False)
    assert "🟢 Ready Stock" in str(result)


@pytest.mark.asyncio
async def test_invoice_pdf_after_order(link_and_stock):
    """Create an order through the agent functions, then issue + render its invoice with the dashboard template."""
    from steermaster_agent.invoice import RENDERER, render_invoice_pdf
    if not RENDERER.exists():
        pytest.skip("invoice renderer not built (agent/invoice/build.sh)")
    db = Database(URL, KEY)
    with rest() as c:  # top the test item up so this test does not depend on the others
        c.patch("/inventory_new", params={"id": f"eq.{link_and_stock['id']}"}, json={"quantity": 2}).raise_for_status()
    draft = await db.rpc("agent_create_order_draft", p_telegram_user_id=TG_USER, p_order={
        "customer_number": "0198887777", "car_plate": "INV 1",
        "items": [{"inventory_id": link_and_stock["id"], "quantity": 1, "selling_price_rm": 800}], "deposit_rm": 300})
    order_id = await db.rpc("agent_confirm_order_draft", p_telegram_user_id=TG_USER, p_draft_id=draft["draft_id"])
    data = await db.rpc("agent_issue_invoice", p_telegram_user_id=TG_USER, p_order_id=order_id)
    assert data["balanceDue"] == 500 and data["items"][0]["name"] == "Pytest Agent Meter"
    pdf = await render_invoice_pdf(data)
    assert pdf.startswith(b"%PDF") and len(pdf) > 10_000
    with rest() as c:
        saved = c.get("/invoices", params={"invoice_number": f"eq.{data['invoiceNumber']}", "select": "order_ids,created_by"}).json()
        c.delete("/invoices", params={"invoice_number": f"eq.{data['invoiceNumber']}"})
    assert saved[0]["order_ids"] == [order_id] and saved[0]["created_by"] == OWNER
