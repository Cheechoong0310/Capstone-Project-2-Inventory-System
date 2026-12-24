"""Renders invoice PDFs with the dashboard's own template, via the bundled Node script (agent/invoice/build.sh)."""

from __future__ import annotations

import asyncio
import json
import os
from pathlib import Path

RENDERER = Path(__file__).resolve().parent.parent / "invoice" / "dist" / "render-invoice.mjs"


class InvoiceError(Exception):
    pass


async def render_invoice_pdf(data: dict) -> bytes:
    if not RENDERER.exists():
        raise InvoiceError("Invoice renderer is not built (run agent/invoice/build.sh).")
    proc = await asyncio.create_subprocess_exec(
        os.environ.get("NODE_BIN", "node"), str(RENDERER),
        stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
    out, err = await asyncio.wait_for(proc.communicate(json.dumps(data).encode()), timeout=60)
    if proc.returncode != 0 or not out.startswith(b"%PDF"):
        raise InvoiceError(f"Invoice renderer failed: {err.decode(errors='replace')[:300]}")
    return out
