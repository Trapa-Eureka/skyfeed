#!/usr/bin/env bash
# Starts the stack, or updates a running one (`pnpm stack:up`).
# The console gets the CMS address from the environment of the command that creates it, and has none by
# default. So while the optional CMS is running, the address is passed again; without it Compose would
# recreate the console without CMS content (R-CMS-03).
# Usage: bash scripts/stack-up.sh
set -euo pipefail
cd "$(dirname "$0")/.."

# A separate assignment, so that a failing `ps` stops the script instead of reading as "no CMS".
cms="$(docker compose --profile cms ps -q --status running cms)"
if [ -n "$cms" ]; then export CMS_URL="http://cms:1337"; fi

docker compose up -d --build --wait
