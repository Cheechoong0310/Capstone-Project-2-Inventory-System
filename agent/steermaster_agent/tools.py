"""Tools the model may call. Each is bound to one Telegram user, so the model cannot act as anyone else.

There is deliberately no "create order" tool: the model can only prepare a draft. The bot shows the
draft (read back from the database) with Create / Cancel buttons, and only a tap saves it.
"""

from __future__ import annotations

import json
import time
from dataclasses import dataclass, field
from typing import Any

from pydantic import BaseModel, Field
from strands import tool

from .db import Database, DBError
from .formatting import status_label


@dataclass
class ChatContext:
    """Per-chat state shared by the tools and the bot."""

    telegram_user_id: int
    telegram_username: str
    chat_id: int
    staff_id: str
    staff_name: str
    staff_role: str
    model: str
    new_drafts: list[str] = field(default_factory=list)  # draft ids created during the current message
    choices: list[tuple[str, list[tuple[str, str]]]] = field(default_factory=list)  # (question, [(label, reply)])
    notes: list[str] = field(default_factory=list)  # facts to tell the model on its next turn


class Choice(BaseModel):
    label: str = Field(description="short button text, max 40 characters, e.g. 'F30 meter · KL · 2 left'")
    reply: str = Field(description="what the staff member is saying when they tap it, e.g. 'Use the KL F30 meter (inventory_id 2398)'")


class OrderLine(BaseModel):
    inventory_id: int = Field(description="inventory_id of the stock row, taken from search_stock results")
    quantity: int = Field(default=1, ge=1, description="number of units")
    selling_price_rm: float = Field(ge=0, description="selling price per unit in RM, as told by the staff member")


def _inline_refs(schema: dict) -> dict:
    """Replace "$ref": "#/$defs/X" with the definition itself; keeps the schema simple for Gemini."""
    defs = schema.get("$defs", {})

    def walk(node: Any) -> Any:
        if isinstance(node, dict):
            if "$ref" in node:
                return walk(defs[node["$ref"].split("/")[-1]])
            return {k: walk(v) for k, v in node.items() if k != "$defs"}
        if isinstance(node, list):
            return [walk(v) for v in node]
        return node

    return walk(schema)


def _gemini_tool(fn):
    """@tool, with nested pydantic models inlined into the JSON schema."""
    generated = tool(fn).tool_spec["inputSchema"]["json"]
    return tool(inputSchema={"json": _inline_refs(generated)})(fn)


def _trim(value: Any, limit: int = 4000) -> Any:
    """Keep log rows small."""
    text = json.dumps(value, default=str, ensure_ascii=False)
    return value if len(text) <= limit else {"truncated": text[:limit]}


def build_tools(db: Database, ctx: ChatContext) -> list:
    async def call(name: str, fn: str, args: dict[str, Any]) -> Any:
        started = time.monotonic()
        try:
            result: Any = await db.rpc(fn, p_telegram_user_id=ctx.telegram_user_id, **args)
        except DBError as err:
            result = {"error": str(err)}
        await db.log(
            telegram_user_id=ctx.telegram_user_id, telegram_username=ctx.telegram_username, staff_id=ctx.staff_id,
            chat_id=ctx.chat_id, kind="tool", tool_name=name, input=_trim(args), output=_trim(result),
            model=ctx.model, duration_ms=int((time.monotonic() - started) * 1000),
        )
        return result

    @tool
    async def search_stock(query: str) -> Any:
        """Find stock rows by product name words (e.g. "F30 digital meter"). Each row is one purchase batch with
        inventory_id, location (KL/JB), available_qty (can be sold now), reserved_qty (held by open orders),
        inventory_status (Pending Dispatch / Delivery In Progress / Pending Delivery / Ready Stock / Sold Out ...),
        shipping_status (courier tracking text, e.g. customs or port), tracking_number and status_label
        (an emoji + status to show the staff member as-is).

        Args:
            query: product name words to match, e.g. "x3 meter"
        """
        rows = await call("search_stock", "agent_search_stock", {"p_query": query})
        if isinstance(rows, list):
            for r in rows:
                r["status_label"] = status_label(r.get("inventory_status"), r.get("shipping_status"))
        return rows

    @tool
    async def find_customer(query: str) -> Any:
        """Look up an existing customer by phone number, car plate or name. Returns their cars, order count,
        open orders and outstanding balance.

        Args:
            query: phone number (any format), car plate, or name
        """
        return await call("find_customer", "agent_find_customer", {"p_query": query})

    @tool
    async def find_orders(query: str) -> Any:
        """Look up orders by order number (e.g. "#1829"), customer phone number or car plate. Returns status, items,
        selling price, deposit, balance and installation date/time/location.

        Args:
            query: order number, phone number or car plate
        """
        return await call("find_orders", "agent_find_orders", {"p_query": query})

    @_gemini_tool
    async def create_order_draft(
        customer_number: str,
        items: list[OrderLine],
        customer_name: str = "",
        car_model: str = "",
        car_plate: str = "",
        installation_date: str = "",
        installation_time: str = "",
        installation_location: str = "",
        deposit_rm: float = 0,
        remarks: str = "",
    ) -> Any:
        """Prepare a new customer order for the staff member to confirm. This does NOT save the order: the staff
        member will be shown the draft with a Create button. Only call it when you have the phone number, every
        item's inventory_id (from search_stock) and every item's selling price.

        Args:
            customer_number: customer phone number, as given (e.g. "012-345 6789" or "+65 9123 4567")
            items: the products, each with inventory_id, quantity and selling_price_rm
            customer_name: customer name if known
            car_model: car model, e.g. "BMW F30 320i"
            car_plate: car plate number, e.g. "WXY 1234"
            installation_date: installation date as DD/MM/YYYY, empty if not scheduled yet
            installation_time: installation time as HH:MM (24-hour), empty if not scheduled yet
            installation_location: KL or JB; leave empty to use the stock item's location
            deposit_rm: deposit already received, in RM
            remarks: anything else worth noting on the order
        """
        args = {
            "customer_number": customer_number,
            "customer_name": customer_name,
            "car_model": car_model,
            "car_plate": car_plate,
            "installation_date": installation_date,
            "installation_time": installation_time,
            "installation_location": installation_location,
            "deposit_rm": deposit_rm,
            "remarks": remarks,
            "items": [i.model_dump() if isinstance(i, BaseModel) else dict(i) for i in items],
        }
        result = await call("create_order_draft", "agent_create_order_draft", {"p_order": args})
        if isinstance(result, dict) and result.get("draft_id"):
            ctx.new_drafts.append(result["draft_id"])
            return {
                "status": "draft prepared, waiting for the staff member to tap Create",
                "order_total_rm": result.get("total_rm"),
                "balance_rm": result.get("balance_rm"),
                "order_status": result.get("order_status"),
            }
        return result

    @_gemini_tool
    async def offer_choices(question: str, options: list[Choice]) -> Any:
        """Show the staff member tap-to-choose buttons under your reply, instead of making them type.
        Use it when several stock rows or products match and you need them to pick one, or to offer 2-4
        useful next steps after an answer (e.g. "Prepare an order", "Check another product").
        Do not use it to confirm an order: the order card already has Create / Cancel buttons.

        Args:
            question: one short line shown above the buttons, e.g. "Which one?"
            options: 2 to 8 options; each has a short label and the reply sent when tapped
        """
        opts = [(o.label if isinstance(o, BaseModel) else o["label"], o.reply if isinstance(o, BaseModel) else o["reply"])
                for o in options][:8]
        opts = [(label.strip()[:40], reply.strip()[:500]) for label, reply in opts if label.strip() and reply.strip()]
        if len(opts) < 2:
            return {"error": "give at least 2 options"}
        ctx.choices.append((question.strip()[:200], opts))
        await db.log(telegram_user_id=ctx.telegram_user_id, telegram_username=ctx.telegram_username,
                     staff_id=ctx.staff_id, chat_id=ctx.chat_id, kind="tool", tool_name="offer_choices",
                     input={"question": question, "options": [o[0] for o in opts]}, model=ctx.model)
        return {"status": "buttons will be shown under your reply; wait for the staff member to tap one"}

    return [search_stock, find_customer, find_orders, create_order_draft, offer_choices]
