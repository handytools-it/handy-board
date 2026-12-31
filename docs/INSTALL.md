# Installing on your own server

Handy Board is one program that listens on one port and keeps everything in one folder. It does not care what stands in front of it. Caddy, nginx, Apache, Traefik, a proxy manager with a web panel or a tunnel all work, and so does no web server at all.

## What it needs

- A server with Linux, about 1 GB of free memory and 3 GB of disk for building.
- Docker with Compose, or Node.js 22.13 or newer.
- For the internet: a domain or subdomain that points to the server, and HTTPS. The board needs an address of its own, like `board.example.com`. A path like `example.com/board` does not work.

## With Docker

Get the code with `git clone https://github.com/handytools-it/handy-board.git`, go to its folder and run one line:

| Your server | Command |
| --- | --- |
| Has a web server already | `./deploy/install.sh board.example.com` prints what to add to it |
| Has no web server | `./deploy/install.sh board.example.com --https` brings its own small Caddy, which gets and renews the certificate |
| Caddy | `./deploy/install.sh board.example.com --caddy` adds the lines itself, keeps a backup and checks them first |
| Traefik that watches Docker | `./deploy/install.sh board.example.com --traefik` |
| Home or office network, no domain | `./deploy/install.sh http://192.168.1.20:3030` |

At the end the script shows a one-time link. The account made there owns the server.

The same command updates the board after `git pull`. If the board is running, it makes a backup first (a stopped board is updated without one, and the script says so). It remembers your choice, so later `./deploy/install.sh` is enough.

If your web server runs in a container, it cannot see `127.0.0.1` of the server. The script finds the container that holds port 443, and the board joins its Docker network under the name `handy-board`, port 3030. To choose the network yourself, add `--network NAME`.

From your own computer over SSH, with the same options: `./deploy/push.sh user@server board.example.com`. To look first without changing anything: `./deploy/check.sh user@server board.example.com`.

You can also skip the scripts: copy `.env.example` to `.env`, fill in `BASE_URL`, `APP_SECRET` and `SETUP_TOKEN` (long random texts), run `docker compose up -d --build` and open `/setup#` followed by your `SETUP_TOKEN`.

## The web server in front

Ready settings are in [`deploy/proxy`](../deploy/proxy): `Caddyfile`, `nginx.conf` and `apache.conf`. Replace `board.example.com` with your address.

For anything else, this is what the board expects:

| What | Why |
| --- | --- |
| Pass everything on to port 3030, over plain HTTP | The board does not handle certificates |
| Allow WebSockets under `/ws/` | Live work on a board. Without it a board opens but stays disconnected |
| Allow uploads of 60 MB | The board itself stops at `MAX_UPLOAD_MB` (50) |
| Do not cut quiet connections earlier than after 60 seconds | The board sends a sign of life every 25 seconds |
| Do not collect answers before passing them on | Agents and the assistant answer piece by piece |
| Add the address of the visitor at the end of `X-Forwarded-For` | Limits on wrong passwords count per visitor |
| Pass on the `Host` header | Good to have. With `BASE_URL` set correctly the board works without it |

In a proxy manager with a panel, add a host: your domain, scheme `http`, forward to `handy-board`, port `3030`, with WebSockets and SSL switched on.

`BASE_URL` in `.env` has to be exactly the address people type, with `https://` and the port if there is one. Links, cookies, passkeys and the connection of agents depend on it.

`TRUST_PROXY=true` means that the last address in `X-Forwarded-For` is believed. Leave it out when nothing stands in front of the board. Behind two servers, for example a CDN and nginx, let nginx put the real address there (`real_ip` module), otherwise all visitors look like one.

## Without Docker

```bash
sudo useradd --system --home /opt/handy-board handyboard
sudo git clone https://github.com/handytools-it/handy-board.git /opt/handy-board
cd /opt/handy-board
sudo npm ci
sudo npm run build
sudo install -m 600 .env.example .env
sudo cp deploy/handy-board.service /etc/systemd/system/
```

In `.env` set `BASE_URL`, and add `HOST=127.0.0.1`, `PORT=3030` and `TRUST_PROXY=true`. `APP_SECRET` and `SETUP_TOKEN` may stay empty: the board makes them and keeps them in its data folder. Then:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now handy-board
sudo journalctl -u handy-board | grep setup
```

The last line shows the one-time link. The data is in `/var/lib/handy-board`.

To update, make a backup first. Then:

```bash
cd /opt/handy-board
sudo git pull
sudo npm ci
sudo npm run build
sudo systemctl restart handy-board
```

The scripts in `deploy` expect Docker. Without it:

| Task | Command, in `/opt/handy-board` |
| --- | --- |
| Backup | `sudo -u handyboard env DATA_DIR=/var/lib/handy-board node deploy/backup-copy.cjs`, then `sudo tar czf board.tar.gz -C /var/lib/handy-board -X /var/lib/handy-board/backup.skip backup.db files $(sudo test -f /var/lib/handy-board/.app_secret && echo .app_secret)`. Keep a copy of `.env` with it: when `APP_SECRET` is set there, the archive does not hold it |
| Restore | Stop the service, unpack the archive in the data folder, rename `backup.db` to `board.db`, remove `board.db-wal` and `board.db-shm`, run `sudo chown -R handyboard:handyboard /var/lib/handy-board`, then `sudo -u handyboard env DATA_DIR=/var/lib/handy-board node dist/server.mjs after-restore`, start the service |
| Forgotten password | `sudo systemd-run --pipe --wait -p User=handyboard -p EnvironmentFile=/opt/handy-board/.env -E DATA_DIR=/var/lib/handy-board -p WorkingDirectory=/opt/handy-board node dist/server.mjs reset-link you@example.com` |

Pictures of boards (PNG, thumbnails, what an agent sees) draw Chinese, Japanese, Korean, Arabic, Hebrew, Hindi, Thai and other alphabets with fonts of the server, so on Debian or Ubuntu install them once: `sudo apt install --no-install-recommends fonts-noto-core fonts-noto-cjk fonts-noto-color-emoji` (the Docker image has them; without them these letters are empty boxes in pictures, and only there).

## Link previews

A pasted link turns into a card. For that the server opens the page and keeps its title, description and picture. The picture usually belongs to somebody else, and it is stored with the files of your board. If you run a server for the public and do not want this, put `LINK_PREVIEWS=off` in `.env` and restart: links then show only their address.

## Is it working?

- `https://board.example.com/api/health` answers `{"ok":true}`.
- A board opens and does not say that it is offline. If it does, the web server does not pass on WebSockets.
- "origin" in an error means that `BASE_URL` is not the address in the browser.

## Backups

`./deploy/backup.sh` writes the database and all files to `backups/` and keeps the last 14. Run it every night from cron, copy the archives to another machine, and keep a copy of `.env`: without `APP_SECRET` the saved AI keys and second steps cannot be read.

```
20 3 * * * /path/to/handy-board/deploy/backup.sh
```

From your own computer, `./deploy/fetch-backup.sh SERVER` brings the newest archive and `.env` to `~/handy-board-backups`, checks the archive and keeps the last 14. It changes nothing on the server.

An alarm that the board is down has to come from another place than the server itself. Any uptime service can ask `https://your-address/api/health` every few minutes: a healthy board answers 200.

## What was tested

The settings for Apache are tested by `tests/proxy.ts` against a real Apache, and those for nginx and Caddy when they are installed. Caddy in Docker is what our own server uses. The choices made by `install.sh` are tested with a made-up Docker. Traefik, proxy managers and the systemd service were written from their documentation and have not been tried on a real server yet. Reports are welcome.
