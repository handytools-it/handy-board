#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
# Writes backups/board-DATE.tar.gz with the database and uploaded images. Keeps the last 14.
# Every night at 3:20, from cron:  20 3 * * * /path/to/handy-board/deploy/backup.sh
set -euo pipefail
cd "$(dirname "$0")/.."; docker info >/dev/null 2>&1 || exec sudo ${KEEP_ALL:+KEEP_ALL=1} ./deploy/backup.sh; . deploy/lock.sh
name() { OUT="backups/board-$(date +%Y%m%d-%H%M%S).tar.gz"; }; name; while [ -e "$OUT" ]; do sleep 1; name; done
# Whatever happens next (a failure, Ctrl+C, a full disk), the half-made file and the working copy inside the container go away
trap 'rm -f -- "$OUT.part"; docker exec handy-board rm -f /data/backup.db /data/backup.db-journal /data/backup.skip >/dev/null 2>&1 || true' EXIT
# A consistent copy while people keep working, without anything from the demo.
# SQLite needs room for a second copy while it tidies: on the disk with the data, not in /tmp, which is memory inside the container
docker exec -i -e SQLITE_TMPDIR=/data handy-board node --disable-warning=ExperimentalWarning - < deploy/backup-copy.cjs
# Under its final name only when it is whole
( umask 077; docker exec handy-board tar czf - -C /data -X /data/backup.skip backup.db files > "$OUT.part" ); mv "$OUT.part" "$OUT"
# Restoring makes a copy first; that copy must not push out the very file being restored
[ -n "${KEEP_ALL:-}" ] || ls -1t backups/board-*.tar.gz | tail -n +15 | while read -r f; do rm -f -- "$f"; done
echo "$OUT ($(du -h "$OUT" | cut -f1))"
