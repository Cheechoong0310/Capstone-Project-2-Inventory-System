"""Thin client for the agent_* database functions and the agent_log table (PostgREST, service key).

The service key bypasses row-level security, so this module only ever calls the agent_* functions
(which check the Telegram user is a linked, active staff member) and appends to agent_log.
"""

from __future__ import annotations

import logging
from typing import Any

import httpx

log = logging.getLogger(__name__)


class DBError(Exception):
    """A database refusal with a message that is safe to show staff (e.g. 'Not enough stock ...')."""


# Errors our own functions raise on purpose (bad input, stock, access, booking clash, limits). Anything else is
# shown as a generic message so database internals never reach the model or Telegram.
SAFE_CODES = {"22023", "P0001", "42501", "23P01", "P0429"}


class Database:
    def __init__(self, url: str, service_key: str) -> None:
        self._base_url = f"{url}/rest/v1"
        self._headers = {"apikey": service_key, "Authorization": f"Bearer {service_key}"}

    def _client(self) -> httpx.AsyncClient:
        # A client per call: tools may run on a different event loop than the bot (Strands direct calls),
        # and at a few requests per message the connection reuse is not worth the coupling.
        return httpx.AsyncClient(base_url=self._base_url, headers=self._headers, timeout=20)

    async def close(self) -> None:
        """Nothing to release; kept so callers can shut down uniformly."""

    async def rpc(self, fn: str, **args: Any) -> Any:
        async with self._client() as client:
            res = await client.post(f"/rpc/{fn}", json=args)
        if res.status_code >= 400:
            try:
                body = res.json()
            except ValueError:
                body = {}
            log.warning("rpc %s failed: %s %s", fn, res.status_code, str(body)[:300])
            if body.get("code") in SAFE_CODES and body.get("message"):
                raise DBError(body["message"])
            raise DBError("The database could not do that right now. Please try again or use the dashboard.")
        return res.json() if res.content else None

    async def log(self, **row: Any) -> None:
        """Append to agent_log. Never raises: a logging failure must not break the conversation."""
        try:
            async with self._client() as client:
                res = await client.post("/agent_log", json=row, headers={"Prefer": "return=minimal"})
            if res.status_code >= 400:
                log.warning("agent_log insert failed: %s %s", res.status_code, res.text[:200])
        except httpx.HTTPError as err:
            log.warning("agent_log insert failed: %s", err)
