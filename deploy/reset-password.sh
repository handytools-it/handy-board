#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
# Forgot the password? Prints a link for setting a new one. It works once, for 24 hours.
#   ./deploy/reset-password.sh person@example.com
# Lost the phone with the authenticator app and the recovery codes too? This also switches the second step off:
#   ./deploy/reset-password.sh person@example.com --no-second-step
set -euo pipefail
cd "$(dirname "$0")/.."; [ -n "${1:-}" ] || { echo "Usage: ./deploy/reset-password.sh person@example.com" >&2; exit 1; }
docker info >/dev/null 2>&1 || exec sudo ./deploy/reset-password.sh "$@"
docker exec handy-board node --disable-warning=ExperimentalWarning dist/server.mjs reset-link "$@"
