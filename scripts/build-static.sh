#!/usr/bin/env bash
# ============================================================================
# KGF FY 83/84 — Static export wrapper (used by `bun run build:static`)
# ----------------------------------------------------------------------------
# GitHub Pages serves ONLY static files, but the app keeps its server-only
# API routes (src/app/api/**) for future Node hosting (output: "standalone").
# Next.js refuses to export route handlers, so this wrapper STASHES the api
# directory out of the app tree for the duration of the build and restores it
# afterwards (even on failure, via the EXIT trap).
# ============================================================================
set -euo pipefail
cd "$(dirname "$0")/.."

STASH=".api-stash"
if [ -d src/app/api ]; then
  rm -rf "$STASH"
  mv src/app/api "$STASH"
  trap 'if [ -d "$STASH" ]; then rm -rf src/app/api; mv "$STASH" src/app/api; fi' EXIT
  echo "[build-static] api routes stashed for the export"
fi

NEXT_STATIC_EXPORT=1 bunx next build "$@"
