#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
# On a public demo the sign-in page is hidden. This prints its address. Keep it to yourself and the people with an account.
#   ./deploy/signin-link.sh
set -euo pipefail
docker info >/dev/null 2>&1 || exec sudo "$0" "$@"
docker exec handy-board node --disable-warning=ExperimentalWarning dist/server.mjs signin-link
