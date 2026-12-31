# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
# Read by install.sh, backup.sh and restore.sh after they enter the project folder: only one of them works at a time, the next one waits.
# The lock sits on the folder "backups" itself, so no file is left behind, and it goes away with the script, also when the script is stopped.
mkdir -p backups
# backups hold everything: only the account that makes them looks inside (the files themselves are made with the same care)
chmod 700 backups 2>/dev/null || true
if [ -z "${BOARD_LOCK:-}" ] && command -v flock >/dev/null; then
  exec 9<backups
  if ! flock -n 9; then
    echo "Another update or backup is running. Waiting for it to finish."
    flock -w 900 9 || { echo "Stop: it is still running after 15 minutes. Nothing was changed. Try again later." >&2; exit 1; }
  fi
fi
export BOARD_LOCK=1 # a script started from this one is already covered
