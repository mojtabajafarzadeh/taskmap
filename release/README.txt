TaskMap — standalone release package
====================================

Requirements: none. Node.js is bundled in the runtime/ folder.

Windows
-------
Double-click  start.bat
Then open in your browser:  http://127.0.0.1:3100

Linux / macOS
-------------
    chmod +x start.sh runtime/node
    ./start.sh
Then open in your browser:  http://127.0.0.1:3100

Data
----
Tasks are stored in the data/ folder next to the launcher
(SQLite file: data/tasks.db). Back up that folder to keep your data.
Deleting the data folder resets the app to an empty state.

Settings
--------
PORT      port to listen on        (default 3100)
HOSTNAME  interface to bind to     (default 127.0.0.1; use 0.0.0.0 to expose)

Example (Linux / macOS):  PORT=8080 ./start.sh

Telegram on a VPS (Node, long polling, Mini App optional)
--------------------------------------------------------
Run one always-on process behind an HTTPS reverse proxy to 127.0.0.1:3100
(for example Caddy: reverse_proxy 127.0.0.1:3100) and set environment variables
before ./start.sh (never put secrets in this package):

  TASKMAP_MODE=vps
  TELEGRAM_BOT_TOKEN=...
  TELEGRAM_VPS_TRANSPORT=polling   # default; or webhook (needs TELEGRAM_WEBHOOK_SECRET)
  SQLITE_PATH=./data/tasks.db
  # Optional Mini App; empty = bot messages only, no web_app buttons:
  # TELEGRAM_WEBAPP_URL=https://taskmap.example.com

Then run `npm run telegram:setup` once from the TaskMap source checkout (the
release package does not include the setup script). With TELEGRAM_WEBAPP_URL set,
enable the same HTTPS URL as the Mini App in @BotFather. Polling deletes any
Telegram webhook; a second poller/webhook causes a 409 in the log. Back up the
data/ folder and WAL files. Cloudflare Worker mode still uses
TASKMAP_MODE=telegram and its Durable Object database; the VPS data/tasks.db is
separate.
