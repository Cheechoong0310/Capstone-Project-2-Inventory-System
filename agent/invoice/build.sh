#!/usr/bin/env bash
# Bundles the dashboard's invoice template into agent/invoice/dist (run after changing the template).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="$ROOT/agent/invoice/dist"
mkdir -p "$OUT/assets"
"$ROOT/node_modules/.bin/esbuild" "$ROOT/agent/invoice/src/render-invoice.ts" --bundle --platform=node --format=esm \
  --target=node18 --outfile="$OUT/render-invoice.mjs" --log-level=warning
rm -f "$OUT/assets/"*.otf "$OUT/assets/"*.ttf
cp "$ROOT/public/steermaster-icon.jpg" "$ROOT/public/SourceHanSansCN-Invoice.otf" "$OUT/assets/"
echo "built $OUT/render-invoice.mjs"
