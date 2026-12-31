#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
# Run on your own computer. Brings the newest backup and the file with the keys (.env) from the server, over one SSH connection. Changes nothing there.
#   ./deploy/fetch-backup.sh SERVER [FOLDER HERE] [FOLDER ON THE SERVER]      without folders: ~/handy-board-backups and ~/handy-board
# The archive holds everything from your boards and .env opens the whole server: keep both on an encrypted disk and send them to nobody.
set -euo pipefail
S="${1:?Which server? ./deploy/fetch-backup.sh SERVER}"; case "$S" in -*) echo "Which server? ./deploy/fetch-backup.sh SERVER" >&2; exit 1;; esac
TO="${2:-$HOME/handy-board-backups}"; FROM="${3:-handy-board}"; umask 077; mkdir -p "$TO"; chmod 700 "$TO"; T="$(mktemp -d "$TO/.part-XXXXXX")"; trap 'rm -rf "$T"' EXIT
# shellcheck disable=SC2029
ssh "$S" "set -e; cd $(printf %q "$FROM"); f=\"\$(ls -1t backups/board-*.tar.gz | head -1)\"; [ -n \"\$f\" ]; s=; [ -r \"\$f\" ] && [ -r .env ] || s='sudo -n'; \$s tar cf - \"\$f\" .env" | tar xf - -C "$T"
F="$(find "$T/backups" -type f -name 'board-*.tar.gz' 2>/dev/null | head -1)"; { [ -n "$F" ] && [ -f "$T/.env" ] && [ ! -L "$T/.env" ] && [ ! -L "$T/backups" ]; } || { echo "Stop: this is not a backup of the board. Nothing was kept." >&2; exit 1; }; tar tzf "$F" > "$T/list" || { echo "Stop: the archive is damaged. Nothing was kept." >&2; exit 1; }
grep -qx 'backup.db' "$T/list" || { echo "Stop: there is no database in the archive. Nothing was kept." >&2; exit 1; }
N="$(basename "$F")"; mv -f "$F" "$TO/$N"; mv -f "$T/.env" "$TO/env-${N%.tar.gz}"; echo "$TO/$N ($(du -h "$TO/$N" | cut -f1)), and the keys next to it"
# the last 14 stay
ls -1t "$TO"/board-*.tar.gz | tail -n +15 | while read -r f; do b="$(basename "$f" .tar.gz)"; rm -f -- "$f" "$TO/env-$b"; done
