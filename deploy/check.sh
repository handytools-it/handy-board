#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
# Run on your own computer. Checks SSH and the server before you install or update. Changes nothing.
#   ./deploy/check.sh user@server board.example.com
# The server can also be a name from ~/.ssh/config.
set -uo pipefail
HOST="${1:-}"; DOMAIN="${2:-}"; bad=0
[[ -n "$HOST" && "$HOST" != -* && "$DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]] || { echo "Usage: ./deploy/check.sh user@server board.example.com" >&2; exit 2; }
ok() { printf '  ok    %s\n' "$*"; }; note() { printf '  note  %s\n' "$*"; }; no() { printf '  NO    %s\n' "$*"; bad=1; }

echo "On this computer"
for x in ssh rsync; do if command -v "$x" >/dev/null; then ok "$x is here"; else no "$x is missing"; fi; done
CFG="$(ssh -G "$HOST" 2>/dev/null)"; REAL="$(awk '$1=="hostname"{print $2; exit}' <<<"$CFG")"; WHO="$(awk '$1=="user"{print $2; exit}' <<<"$CFG")"; PORT="$(awk '$1=="port"{print $2; exit}' <<<"$CFG")"
ok "\"$HOST\" means $WHO@$REAL, port $PORT"
addr() { if command -v dig >/dev/null; then dig +short "$1" A 2>/dev/null | grep -E '^[0-9.]+$'; else getent ahostsv4 "$1" 2>/dev/null | awk '{print $1}'; fi | sort -u; }
D="$(addr "$DOMAIN")"; if [[ "$REAL" =~ ^[0-9.]+$ ]]; then S="$REAL"; else S="$(addr "$REAL")"; fi
if [ -z "$D" ]; then no "$DOMAIN has no DNS record yet. Add an A record that points to ${S:-the server}"
elif [ -n "$S" ] && grep -qxF "$S" <<<"$D"; then ok "$DOMAIN points to the server"
else note "$DOMAIN points to $(tr '\n' ' ' <<<"$D")and SSH goes to ${S:-an unknown address}. Fine behind Cloudflare or a VPN, otherwise fix the DNS record"; fi

echo "SSH"
T="$(mktemp -d /tmp/kbc.XXXXXX)"; ERR="$T/err"; trap 'rm -rf "$T"' EXIT
# One connection for everything: some servers refuse a second one that comes too soon
ssh -o BatchMode=yes -o ConnectTimeout=15 -o ConnectionAttempts=1 "$HOST" 'sh -s' -- "$DOMAIN" >"$T/out" 2>"$ERR" <<'REMOTE'
D="$1"; say() { printf '%s|%s\n' "$1" "$2"; }; has() { command -v "$1" >/dev/null 2>&1; }
say ok "signed in as $(id -un) on $(uname -n)"
for x in bash rsync curl; do if has "$x"; then say ok "$x is here"; else say no "$x is missing on the server"; fi; done
S=""; if ! has docker; then say no "Docker is missing"; else
  if docker info >/dev/null 2>&1; then say ok "Docker works without sudo"
  elif sudo -n docker info >/dev/null 2>&1; then S="sudo -n"; say ok "Docker works with sudo, no password needed"
  elif has sudo; then S=skip; say note "Docker needs sudo with a password (or is not running). Run push.sh in a terminal and type it there"
  else S=skip; say no "no access to Docker"; fi
fi
if has docker && [ "$S" != skip ]; then
  if $S docker compose version >/dev/null 2>&1; then say ok "Docker Compose is here"; else say no "the Docker Compose plugin is missing"; fi
  C="$($S docker ps --format '{{.Names}} {{.Image}}' | awk 'tolower($0) ~ /caddy/ {print $1; exit}')"
  if [ -n "$C" ]; then say ok "Caddy runs in the container \"$C\""
    if $S docker exec "$C" grep -qF "$D" /etc/caddy/Caddyfile 2>/dev/null; then say ok "$D is already in the Caddyfile"; else say note "$D is not in the Caddyfile yet. push.sh with --caddy adds it"; fi
  elif has caddy; then say ok "Caddy is installed on the server"; say note "push.sh with --caddy adds $D to it"
  else W="$($S docker ps --format '{{.Names}} {{.Image}} {{.Ports}}' | awk '/:443->/ {print $1 " (" $2 ")"; exit}')"; for x in nginx apache2 httpd; do [ -z "$W" ] && has "$x" && W="$x"; done
    if [ -n "$W" ]; then say ok "a web server is here: $W"; say note "push.sh prints what to add to it"
    elif (ss -ltn 2>/dev/null || netstat -ltn 2>/dev/null) | grep -qE '[:.](80|443)[[:space:]]'; then say note "something already uses port 80 or 443. Point it at the board, see docs/INSTALL.md"
    else say note "no web server here. push.sh with --https brings its own, with a certificate"; fi
  fi
  B="$($S docker ps -a --filter 'name=^handy-board$' --format '{{.Status}}')"
  if [ -n "$B" ]; then say ok "the board is installed already: $B"; else say note "the board is not installed yet"; fi
fi
F="$(df -Pm "$HOME" | awk 'NR==2{print $4}')"; if [ "${F:-0}" -ge 3000 ]; then say ok "free disk space: $((F / 1024)) GB"; else say no "only ${F:-?} MB of disk space left, building needs about 3 GB"; fi
M="$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo 2>/dev/null)"; if [ "${M:-0}" -ge 1000 ]; then say ok "free memory: $M MB"; else say note "free memory: ${M:-?} MB, building may be slow"; fi
say end ""
REMOTE
OUT="$(cat "$T/out")"
if ! grep -q '^end|' <<<"$OUT"; then
  E="$(tail -3 "$ERR")"; case "$E" in
    *"Permission denied"*) no "the server answers, but does not accept your key. Is it loaded? Try: ssh-add -l";;
    *"Host key verification failed"*) no "this computer does not know the server yet, or its key changed. Run: ssh $HOST  and read what it says";;
    *"Could not resolve"*) no "nobody knows the address \"$REAL\". Check the name in ~/.ssh/config";;
    *refused*|*"timed out"*|*"closed by"*|*reset*) no "the server did not let the connection in. Wait two minutes and try once more; many attempts in a row can lock you out";;
    *) no "SSH did not work";; esac; [ -n "$E" ] && printf '        %s\n' "$E"
fi
while IFS='|' read -r k t; do case "$k" in ok) ok "$t";; note) note "$t";; no) no "$t";; esac; done <<<"$OUT"
if [ "$bad" = 0 ]; then printf '\nReady. Next: ./deploy/push.sh %s %s\nAdd --caddy or --https when a line above says so.\n' "$HOST" "$DOMAIN"; else printf '\nFix the lines marked NO first.\n'; fi
exit "$bad"
