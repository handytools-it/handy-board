#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Additional terms under AGPL section 7: see LICENSE-EXCEPTION (permission) and TRADEMARKS.md (name).
# Installs or updates Handy Board on this server, with Docker. Any web server can stand in front of it.
#   ./deploy/install.sh board.example.com             start or update; prints the lines for the web server you already have
#   ./deploy/install.sh board.example.com --https     for a server without a web server: brings its own, with a certificate
#   ./deploy/install.sh board.example.com --caddy     also adds the lines to your Caddyfile (with a backup, checked before reload)
#   ./deploy/install.sh board.example.com --traefik   gives the board the labels Traefik looks for
#   ./deploy/install.sh http://192.168.1.20:3030      for a home or office network, without a domain and HTTPS
# A web server that runs in Docker is found by itself; --network NAME says which Docker network it uses. More: docs/INSTALL.md
set -euo pipefail
cd "$(dirname "$0")/.."
ARGS=("$@"); DOMAIN=""; MODE=""; NET=""
while [ $# -gt 0 ]; do case "$1" in
  --caddy|--https|--traefik) MODE="${1#--}";; --network) NET="${2:-}"; [ $# -gt 1 ] && shift;; -*) echo "Unknown option: $1" >&2; exit 2;; *) DOMAIN="$1";; esac; shift; done
say() { printf '\n%s\n' "$*"; }
die() { printf '\nStop: %s\n' "$*" >&2; exit 1; }

# First, because .env may belong to the administrator and the address is read from it
command -v docker >/dev/null || die "Docker is missing. Install it: https://docs.docker.com/engine/install/"
if ! docker info >/dev/null 2>&1; then
  [ "$(id -u)" != 0 ] && command -v sudo >/dev/null || die "cannot talk to Docker. Is it running?"
  echo "Docker needs administrator rights here, continuing with sudo."; exec sudo ./deploy/install.sh ${ARGS[@]+"${ARGS[@]}"}
fi

if [ -z "$DOMAIN" ] && [ -r .env ]; then DOMAIN="$(sed -n 's#^BASE_URL=##p' .env)"; fi
SCHEME=https; case "$DOMAIN" in http://*) SCHEME=http;; esac; DOMAIN="${DOMAIN#http://}"; DOMAIN="${DOMAIN#https://}"; DOMAIN="${DOMAIN%/}"; NAME="${DOMAIN%%:*}"; OUTER=""; [ "$NAME" = "$DOMAIN" ] || OUTER="${DOMAIN#*:}"
[[ "$NAME" =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]] && [[ "$NAME" == *.* || "$NAME" == localhost ]] && [[ "$OUTER" =~ ^[0-9]{0,5}$ ]] || die "give the address, for example: ./deploy/install.sh board.example.com"
[ -z "$NET" ] || [[ "$NET" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]] || die "this is not a name of a Docker network: $NET"
[ "$SCHEME" = https ] || [ -z "$MODE" ] || die "--$MODE needs an address with https"
command -v curl >/dev/null || die "curl is missing. On Debian and Ubuntu: apt install curl"
docker compose version >/dev/null 2>&1 || die "the Docker Compose plugin is missing (docker compose)."
. deploy/lock.sh

rnd() { head -c 32 /dev/urandom | base64 | tr -d '/+=\n' | cut -c1-"$1"; }
busy() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
get() { sed -n "s/^$1=//p" .env | tail -1; }
# without a helper program: what it is given could be read in the list of processes
put() { if grep -q "^$1=" .env; then ( umask 077; while IFS= read -r l || [ -n "$l" ]; do case "$l" in "$1="*) printf '%s=%s\n' "$1" "$2";; *) printf '%s\n' "$l";; esac; done < .env > .env.new; cat .env.new > .env; rm -f .env.new ); else printf '%s=%s\n' "$1" "$2" >> .env; fi; }
if [ ! -f .env ]; then
  PORT=3030; while busy "$PORT"; do PORT=$((PORT + 1)); done
  ( umask 077; cp .env.example .env ); chmod 600 .env; put HOST_PORT "$PORT"; put APP_SECRET "$(rnd 40)"; put SETUP_TOKEN "$(rnd 24)"
  say "Created .env with fresh secrets. Keep a copy of it with your backups."
fi
put BASE_URL "$SCHEME://$DOMAIN"; put BOARD_DOMAIN "$NAME"
[ "$SCHEME" = https ] || put HOST_PORT "${OUTER:-80}"; PORT="$(get HOST_PORT)"; [ -n "$PORT" ] || { PORT=3030; put HOST_PORT "$PORT"; }
# Which compose files belong to this server. The choice stays in .env, so an update needs no option
FILES="$(get COMPOSE_FILE)"

# Where the web server is, and what name it has. One in a container cannot see 127.0.0.1 of the server, so the board joins its network
CTN=""; KIND=""; TARGET="127.0.0.1:$PORT"; case "$MODE:$FILES" in https:*|:*docker-compose.https.yml*) KIND=own;; esac
if [ "$SCHEME" = http ]; then KIND=none; put HOST_BIND 0.0.0.0; put TRUST_PROXY false; put COMPOSE_FILE docker-compose.yml
elif [ "$KIND" = own ]; then
  if [ -z "$(docker ps -q -f name='^handy-board-https$')" ] && { busy 80 || busy 443; }; then die "ports 80 and 443 are taken, so a web server runs here already. Run this script without --https: it prints the lines for that web server."; fi
  put HOST_BIND 127.0.0.1; put TRUST_PROXY true; put COMPOSE_FILE "docker-compose.yml:docker-compose.https.yml"
else
  put HOST_BIND 127.0.0.1; put TRUST_PROXY true
  RUN="$(docker ps --format '{{.Names}} {{.Image}} {{.Ports}}' | grep -v '^handy-board' || true)"
  CTN="$(awk 'tolower($1 " " $2) ~ /caddy/ {print $1; exit}' <<<"$RUN")"; [ "$MODE" != traefik ] || CTN=""; [ -z "$CTN" ] || KIND=caddy
  if [ -z "$CTN" ]; then
    CTN="$(awk '/:443->/ {print $1; exit}' <<<"$RUN")"; IMG="$(awk -v n="$CTN" '$1==n {print tolower($1 " " $2)}' <<<"$RUN")"
    case "$IMG" in "") ;; *traefik*) KIND=traefik;; *proxy-manager*) KIND=form;; *nginx*|*swag*) KIND=nginx;; *httpd*|*apache*) KIND=apache;; *) KIND=other;; esac
  fi
  if [ -z "$NET" ] && [ -n "$CTN" ]; then NET="$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{println $k}}{{end}}' "$CTN" | sed -E '/^(bridge|host|none)?$/d' | head -1 || true)"; fi
  # a network named by hand once is kept
  if [ -z "$NET" ]; then case "$FILES" in *docker-compose.proxy.yml*) NET="$(get PROXY_NETWORK)";; esac; fi
  if [ "$MODE" = traefik ]; then KIND=traefik; [ -n "$NET" ] || die "which Docker network does Traefik use? Add: --network NAME"; fi
  F2="docker-compose.yml"
  if [ -n "$NET" ]; then put PROXY_NETWORK "$NET"; F2="$F2:docker-compose.proxy.yml"; TARGET="handy-board:3030"; say "The board joins the Docker network \"$NET\"${CTN:+ of \"$CTN\"}."; fi
  case "$MODE:$FILES" in traefik:*|*docker-compose.traefik.yml*) [ -z "$NET" ] || { F2="$F2:docker-compose.traefik.yml"; KIND=labels; };; esac
  put COMPOSE_FILE "$F2"
  if [ -z "$KIND" ]; then if command -v caddy >/dev/null; then KIND=caddy; elif command -v nginx >/dev/null; then KIND=nginx; elif command -v apache2 >/dev/null || command -v httpd >/dev/null; then KIND=apache; fi; fi
fi

# Take a copy of the data before an update
if [ -n "$(docker ps -q -f name='^handy-board$')" ]; then say "Backing up before the update"; ./deploy/backup.sh
elif [ -n "$(docker volume ls -q -f name='^handy-board_data$')" ]; then say "The board is not running, so there is NO backup before this update. The data stays where it is."; fi
say "Building and starting"
docker compose up -d --build
printf 'Waiting for the app'
for i in $(seq 1 60); do if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then ok=1; break; fi; printf .; sleep 1; done
[ "${ok:-}" = 1 ] || { docker compose logs --tail 40; die "the app did not start. The log is above."; }
echo " running on 127.0.0.1:$PORT"

# The lines for the web server that is here, from deploy/proxy, with the real address
lines() { sed -e "s/board\.example\.com/$NAME/g" -e "s/127\.0\.0\.1:3030/$TARGET/g" "deploy/proxy/$1"; }
if [ "$KIND" = caddy ]; then
BLOCK="$(lines Caddyfile)"
# Where the Caddyfile is, and how to check and reload it
F=""; if [ -n "$CTN" ]; then
  F="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/etc/caddy/Caddyfile"}}{{.Source}}{{end}}{{end}}' "$CTN")"
  if [ -z "$F" ]; then D="$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/etc/caddy"}}{{.Source}}{{end}}{{end}}' "$CTN")"; [ -n "$D" ] && F="$D/Caddyfile"; fi
  check() { docker exec "$CTN" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile; }; reload() { docker exec "$CTN" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile; }
elif command -v caddy >/dev/null; then F=/etc/caddy/Caddyfile; check() { caddy validate --config "$F" --adapter caddyfile; }; reload() { systemctl reload caddy; }; fi
SUDO=""; if [ -n "$F" ] && [ ! -w "$F" ] && [ "$(id -u)" != 0 ]; then SUDO="sudo"; fi
if [ -n "$F" ] && $SUDO grep -qE "^[^#]*(^|[[:space:],/])${NAME//./\\.}([[:space:],{:]|$)" "$F" 2>/dev/null; then say "$NAME is already in $F. Left as it is."
elif [ "$MODE" = caddy ] && [ -n "$F" ] && $SUDO test -f "$F"; then
  B="$F.before-board-$(date +%Y%m%d-%H%M%S)"; $SUDO cp -p "$F" "$B"
  # Written in place on purpose: replacing the file would cut it off from the container
  printf '\n%s\n' "$BLOCK" | $SUDO tee -a "$F" >/dev/null
  if OUT="$(check 2>&1)" && OUT="$(reload 2>&1)"; then say "Added $DOMAIN to $F. Previous version: $B"
  else $SUDO cat "$B" | $SUDO tee "$F" >/dev/null; reload >/dev/null 2>&1 || true; printf '\n%s\n' "$OUT" | tail -3; die "Caddy did not accept the change, so the old configuration is back. The app itself is running. Add this by hand:

$BLOCK"; fi
else say "Add these lines to your Caddyfile${F:+ ($F)}, or run this script again with --caddy, then reload Caddy:"; printf '\n%s\n' "$BLOCK"; fi
elif [ "$KIND" = nginx ] || [ "$KIND" = apache ]; then say "Add this to the settings of $KIND, then reload it:"; printf '\n'; lines "$KIND.conf"
elif [ "$KIND" = form ]; then say "In the panel of the proxy manager add a host: domain $NAME, scheme http, forward to $(sed 's/:/, port /' <<<"$TARGET"), WebSockets support on, SSL on."
elif [ "$KIND" = labels ]; then say "Traefik picks the board up by itself. If it does not, check TRAEFIK_ENTRYPOINT and TRAEFIK_RESOLVER in .env and run this script again."
elif [ "$KIND" = traefik ]; then say "Traefik runs here. Run this script again with --traefik, and the board gets the labels it looks for."
elif [ "$KIND" = own ]; then say "The board has its own web server on ports 80 and 443. The first certificate can take a minute."
elif [ "$KIND" = none ]; then say "The board is open to your network, without HTTPS. Do not use this on the internet: passwords would travel in plain text. Passkeys need HTTPS too."
else say "Point your web server with HTTPS at http://$TARGET. It has to pass on WebSockets under /ws/ and allow uploads of 60 MB. No web server yet? Run this script again with --https. Ready settings for Caddy, nginx and Apache: deploy/proxy"; fi

if curl -fsS "http://127.0.0.1:$PORT/api/me" | grep -q '"setup":true'; then say "First run. When the domain works, create the account that owns the server here:"; echo "  $SCHEME://$DOMAIN/setup#$(get SETUP_TOKEN)"; fi
say "Done. Agents connect to: $SCHEME://$DOMAIN/mcp"
