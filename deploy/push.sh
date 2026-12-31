#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
# Run on your own computer. Copies the project to the server over SSH and installs or updates it there.
#   ./deploy/push.sh user@server board.example.com [--caddy | --https | --traefik] [--network NAME]
# The options are those of install.sh: which web server stands in front of the board. Without one it prints what to add to yours.
# The server can also be a name from ~/.ssh/config. REMOTE_DIR changes the folder on the server.
set -euo pipefail
cd "$(dirname "$0")/.."; HOST="${1:?./deploy/push.sh user@server board.example.com [--caddy]}"; DOMAIN="${2:?Give the address, for example board.example.com}"; OPT="${*:3}"; DIR="${REMOTE_DIR:-handy-board}"
[[ "$HOST" != -* && "$DOMAIN" =~ ^(https?://)?[A-Za-z0-9.-]+(:[0-9]+)?$ && "$DIR" =~ ^[A-Za-z0-9._/-]+$ && "$OPT" =~ ^[A-Za-z0-9._\ -]*$ ]] || { echo "Check the address and options." >&2; exit 1; }
# One SSH connection for everything: some servers refuse a second one that comes too soon
T="$(mktemp -d /tmp/kbb.XXXXXX)"; O=(-o ControlMaster=auto -o "ControlPath=$T/s" -o ControlPersist=120)
trap 'ssh "${O[@]}" -O exit "$HOST" >/dev/null 2>&1 || true; rm -rf "$T"' EXIT
ssh "${O[@]}" "$HOST" "mkdir -p '$DIR'"
rsync -az --delete -e "ssh -o ControlPath=$T/s" --exclude node_modules --exclude dist --exclude data --exclude .env --exclude backups --exclude release --exclude desktop --exclude .git --exclude CLAUDE.local.md --exclude .claude --exclude .github ./ "$HOST:$DIR/"
ssh -t "${O[@]}" "$HOST" "cd '$DIR' && ./deploy/install.sh '$DOMAIN' $OPT"
