#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
# Adds a board from a file (.handyboard.json, pictures included) on the server. Prints the address of the new board.
#   ./deploy/import-board.sh board.handyboard.json [person@example.com]     without an address: the owner of the server
set -euo pipefail
[ -f "${1:-}" ] || { echo "Usage: ./deploy/import-board.sh board.handyboard.json [person@example.com]" >&2; exit 1; }
docker info >/dev/null 2>&1 || exec sudo "$0" "$@"
# the container's own disk is read-only, so the file waits in its data folder for a moment
docker exec -i handy-board sh -c 'cat > /data/import.tmp.json' < "$1"
docker exec handy-board node --disable-warning=ExperimentalWarning dist/server.mjs import-board /data/import.tmp.json ${2:+"$2"} || { docker exec handy-board rm -f /data/import.tmp.json; exit 1; }
docker exec handy-board rm -f /data/import.tmp.json
