#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
# Puts a backup back:  ./deploy/restore.sh backups/board-DATE.tar.gz
set -euo pipefail
cd "$(dirname "$0")/.."; docker info >/dev/null 2>&1 || exec sudo ./deploy/restore.sh "$@"; F="${1:?Which backup? ./deploy/restore.sh backups/board-DATE.tar.gz}"; [ -f "$F" ] || { echo "No such file: $F" >&2; exit 1; }
read -r -p "This replaces everything on the board server with $F. Type yes: " a; [ "$a" = yes ] || exit 1
. deploy/lock.sh
say() { printf '\n%s\n' "$*"; }
# The whole archive is read first: a cut one is found before anything is touched
LIST="$(tar tzf "$F")" && grep -qxE '(\./)?backup\.db' <<<"$LIST" || { echo "Stop: $F is damaged or is not a backup. Nothing was changed." >&2; exit 1; }
if [ -n "$(docker ps -q -f name='^handy-board$')" ]; then KEEP_ALL=1 ./deploy/backup.sh || { echo "Stop: the copy of what is there now failed, so nothing was changed. Is the disk full?" >&2; exit 1; }
else say "The board is not running, so what is there now cannot be copied first."; read -r -p "Replace it without a copy? Type yes: " a; [ "$a" = yes ] || exit 1; fi
docker compose stop board
# Unpacked beside the old data. The two change places only when all of it is there, and the old data goes last
docker compose run --rm -T --no-deps --entrypoint sh board -c '
  cd /data || exit 1; rm -rf restore.new; mkdir restore.new && tar xzf - -C restore.new && [ -s restore.new/backup.db ] || { rm -rf restore.new; exit 1; }
  rm -rf restore.old; mkdir -p restore.old restore.new/files
  ok=1; for f in board.db board.db-wal board.db-shm files; do if [ -e "$f" ]; then mv "$f" restore.old/ || { ok=0; break; }; fi; done
  if [ "$ok" = 1 ] && mv restore.new/backup.db board.db && mv restore.new/files files && cd /app && node --disable-warning=ExperimentalWarning dist/server.mjs after-restore; then rm -rf /data/restore.old /data/restore.new; exit 0; fi
  # back to what was: new data goes only when the old one had left its place whole; what never moved stays where it is
  cd /data; [ "$ok" = 0 ] || rm -rf board.db board.db-wal board.db-shm files
  rm -rf restore.new; for f in restore.old/*; do if [ -e "$f" ]; then mv "$f" . ; fi; done; rmdir restore.old; exit 1' < "$F" || { docker compose start board; echo "Stop: the backup could not be put back. The board works with the data it had before." >&2; exit 1; }
docker compose start board; say "Restored."
