#!/usr/bin/env bash
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; DS="$ROOT/.devstack"
for p in auth postgrest proxy; do [ -f "$DS/$p.pid" ] && kill "$(cat "$DS/$p.pid")" 2>/dev/null; rm -f "$DS/$p.pid"; done
docker rm -f steermaster-devdb steermaster-pgrst >/dev/null 2>&1 || true
echo "devstack stopped"
