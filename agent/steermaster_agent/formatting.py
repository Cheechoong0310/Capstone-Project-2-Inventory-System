"""Telegram message formatting: safe HTML, status emoji and the order-draft card."""

from __future__ import annotations

import html
import re

# Telegram HTML supports only a few tags. Everything the model writes is escaped first; then only these
# exact tags are turned back on, so model text can never inject markup or links.
_ALLOWED = ("b", "i", "u", "s", "code")
_TAG = re.compile(r"&lt;(/?)(" + "|".join(_ALLOWED) + r")&gt;")
_BOLD_MD = re.compile(r"\*\*(.+?)\*\*", re.S)
_CODE_MD = re.compile(r"`([^`\n]+)`")
_HEADING_MD = re.compile(r"^\s{0,3}#{1,6}\s*(.+)$", re.M)


def to_telegram_html(text: str) -> str:
    """Model text -> Telegram HTML. Accepts the allowed tags and common Markdown (**bold**, `code`, # Heading)."""
    out = html.escape(text.strip(), quote=False)
    out = _TAG.sub(lambda m: f"<{m.group(1)}{m.group(2)}>", out)
    out = _HEADING_MD.sub(lambda m: f"<b>{m.group(1).strip()}</b>", out)
    out = _BOLD_MD.sub(r"<b>\1</b>", out)
    out = _CODE_MD.sub(r"<code>\1</code>", out)
    return out


def strip_tags(text: str) -> str:
    """Plain-text fallback if Telegram rejects the HTML."""
    return html.unescape(re.sub(r"</?(?:" + "|".join(_ALLOWED) + r")>", "", text))


_STATUS_EMOJI = {
    "ready stock": "🟢",
    "pending installation": "🔧",
    "pending delivery": "📦",
    "delivery in progress": "🚚",
    "pending dispatch": "🕓",
    "sold out": "🔴",
    "completed": "✅",
    "cancelled": "✖️",
}
_PORT_WORDS = ("清关", "海关", "customs", "port", "报关")


def status_label(inventory_status: str | None, shipping_status: str | None = None) -> str:
    """e.g. '🚢 Delivery In Progress (at customs)' — deterministic, so the model doesn't invent icons."""
    status = (inventory_status or "").strip()
    shipping = (shipping_status or "").lower()
    if status.lower() not in ("ready stock", "sold out", "completed", "cancelled") and any(w in shipping for w in _PORT_WORDS):
        return f"🚢 {status} (at customs / port)" if status else "🚢 at customs / port"
    return f"{_STATUS_EMOJI.get(status.lower(), '•')} {status}".strip()


def money(value) -> str:
    return f"RM {float(value or 0):,.2f}"


def render_draft(d: dict) -> str:
    """The confirmation card, built from the database's copy of the draft (HTML)."""
    e = lambda v: html.escape(str(v or ""), quote=False)  # noqa: E731
    lines = ["🧾 <b>New order — please check</b>", ""]
    lines.append(f"👤 {e(d.get('customer_name')) or '(no name)'} · <code>{e(d.get('customer_number'))}</code>")
    car = " · ".join(e(x) for x in [d.get("car_model"), d.get("car_plate")] if x)
    if car:
        lines.append(f"🚗 {car}")
    lines.append("")
    for item in d.get("items", []):
        lines.append(f"• {e(item['product_name'])} ×{item['quantity']} @ {money(item['selling_price_rm'])}")
        lines.append(f"   {e(status_label(item.get('inventory_status')))}")
    lines.append("")
    lines.append(f"Total: <b>{money(d.get('total_rm'))}</b>")
    lines.append(f"Deposit: {money(d.get('deposit_rm'))}")
    lines.append(f"Balance: <b>{money(d.get('balance_rm'))}</b>")
    when = " ".join(e(x) for x in [d.get("installation_date"), d.get("installation_time")] if x)
    lines.append(f"📅 Installation: {when or 'not scheduled'} · {e(d.get('installation_location')) or '-'}")
    lines.append(f"Order status: {e(d.get('order_status'))}")
    if d.get("remarks"):
        lines.append(f"📝 {e(d['remarks'])}")
    return "\n".join(lines)
