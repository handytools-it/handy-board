#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
# Makes this account the owner of the server, when the person who owned it is gone and could not hand it over in Settings.
# The old owner stays as an ordinary account and is signed out. The board restarts, so people on it reconnect after a few seconds.
#   ./deploy/set-owner.sh person@example.com
set -euo pipefail
cd "$(dirname "$0")/.."; [ -n "${1:-}" ] || { echo "Usage: ./deploy/set-owner.sh person@example.com" >&2; exit 1; }
docker info >/dev/null 2>&1 || exec sudo ./deploy/set-owner.sh "$@"
docker exec handy-board node --disable-warning=ExperimentalWarning dist/server.mjs set-owner "$1"
docker restart handy-board >/dev/null
