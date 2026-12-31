#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
# Puts the mailbox for the letters of the demo into .env on the server. Asks for the password, checks it, never shows it.
#   ./deploy/set-mail.sh SERVER ADDRESS SMTP_HOST
set -euo pipefail
HOST="${1:?Which server? ./deploy/set-mail.sh SERVER ADDRESS SMTP_HOST}"; ADDR="${2:?Which mailbox? For example hello@example.com}"; SMTP="${3:?Which mail server? For example smtp.example.com}"
case "$HOST" in -*) echo "That is not a server name." >&2; exit 1;; esac
[[ "$ADDR" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$ && "$SMTP" =~ ^[A-Za-z0-9.-]+$ ]] || { echo "The mailbox or the mail server looks wrong." >&2; exit 1; }
printf 'Password of %s (it will not be shown): ' "$ADDR"; IFS= read -rs PASS; echo
[ -n "$PASS" ] || { echo "Nothing typed." >&2; exit 1; }
case "$PASS" in *\'*) echo "This password has a ' in it, and .env cannot hold that. Change the password first." >&2; exit 1;; esac
E=${PASS//\\/\\\\}; E=${E//\"/\\\"}; R=0; printf 'user = "%s:%s"\n' "$ADDR" "$E" | curl -sS --max-time 20 -K - "smtps://$SMTP:465" >/dev/null 2>&1 || R=$?
# 67 is a wrong login, 8 and 56 mean that the login went well and only the greeting after it was not known
case $R in 0|8|56) echo "The mailbox accepted the password.";; 67) echo "The mailbox refused this password. Nothing was changed." >&2; exit 1;; *) echo "Could not reach $SMTP (curl $R). Nothing was changed." >&2; exit 1;; esac
printf "SMTP_HOST=%s\nSMTP_PORT=465\nSMTP_USER=%s\nSMTP_PASS='%s'\nMAIL_FROM=%s\n" "$SMTP" "$ADDR" "$PASS" "$ADDR" | ssh -- "$HOST" 'set -e; umask 077; cd ~/handy-board; cat > .env.mail; cp -p .env .env.before-mail; { grep -v -E "^(SMTP_HOST|SMTP_PORT|SMTP_USER|SMTP_PASS|MAIL_FROM)=" .env.before-mail; cat .env.mail; } > .env.new; cat .env.new > .env; rm -f .env.mail .env.new .env.before-mail; echo "Saved on the server."'
