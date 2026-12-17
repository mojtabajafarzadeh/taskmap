# TaskMap

A daily task manager with a GitHub-style contribution heatmap — built for the
Persian (Jalali) calendar, with a fully Persian, right-to-left interface.

In the default **local mode** (no `TASKMAP_MODE` and no Telegram variables), tasks
are stored locally in SQLite: no account, no cloud sync, no telemetry — you run the
app on your own machine and your data stays there. In **Telegram mode**
(`TASKMAP_MODE=telegram` with `TELEGRAM_BOT_TOKEN` and the other required
variables), TaskMap becomes a public multi-user Telegram bot + Mini App; on
**VPS mode** (`TASKMAP_MODE=vps`) the same bot + Mini App runs on a Node/VPS
server with long polling by default (see [Telegram bot](#telegram-bot-public-multi-user)).

![Next.js](https://img.shields.io/badge/Next.js-16.4.6-000000?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19.2.6-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9.3-3178C6?logo=typescript&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-better--sqlite3-003B57?logo=sqlite&logoColor=white)

## Features

- **Jalali calendar heatmap** — a 53-week contribution grid with Persian month
  labels on top and the year centered under its own span. Click any day to see
  and edit that day's tasks.
- **Task types** — one-time tasks for a single day, and daily (recurring)
  tasks that repeat from today (or a selected future day) until you stop them.
- **Intensity modes** — choose how green a day gets:
  - *Per-day*: the day's own task count is the full-green mark — ticking every
    task fills the cell completely.
  - *Fixed number*: enter a count (for example 4) and that number is the
    full-green mark for every day, so 1 of 4 is the lightest green and 4 of 4
    is the brightest.
- **Stats** — current perfect-day streak, total perfect days, and active days.
- **GitHub Primer themes** — exact light/dark Primer tokens, a toggle in the
  header, and a smooth cross-fade when switching. Your choice is remembered
  across reloads with no flash of the wrong theme.
- **Persian typography** — real Vazirmatn weights (400/500/600/700) loaded via
  `next/font`, with font synthesis disabled so bold text never gets faked.
- **Standalone releases** — Windows, Linux and macOS packages with Node.js bundled;
  no installation step required.
- **Installable web app (PWA)** — open TaskMap in a standalone window from your
  phone’s home screen or desktop.
- **Telegram bot + Mini App** — a public multi-user bot with one dashboard
  message per chat that is edited in place on every button press (tick = done;
  the bot never sends a new message for clicks), plus the same web UI as a
  Telegram Mini App.

## Install as a web app

Open TaskMap over HTTPS (or `localhost` / `127.0.0.1` on the same device).
On iPhone or iPad, open it in Safari, choose **Share → Add to Home Screen**,
and enable **Open as Web App** if shown. On Android or desktop Chromium, use
TaskMap's install button or choose **Install app** in the browser menu.

Installation does not move the SQLite database to the phone or enable offline
editing. The app still needs to reach its server to read or change tasks; if
it can't, an offline screen offers a retry. Use a trusted HTTPS deployment
for another device; do not expose an unauthenticated TaskMap instance to the
public internet. The FreeMilk preview's container storage is temporary.

## Telegram bot (public, multi-user)

Mode is explicit: set `TASKMAP_MODE=telegram` (webhook) or `TASKMAP_MODE=vps`
(Node-only long polling, optional webhook) for the public multi-user bot + Mini
App. With no Telegram variables the app stays in local single-user mode. Setting
any Telegram variable without `TASKMAP_MODE` is a configuration error (`503`), not
a silent fallback to local mode. In Telegram/VPS mode an incomplete
configuration also returns `503` and a configuration page instead of starting with
local auth.

Every Telegram user is registered automatically on first `/start` or Mini App open,
and tasks/completions/settings are isolated by the verified Telegram user id — no
allowlist. Confirmation is the done tick (`done`); there is no separate approver
role.

### Setup

1. Create a bot with [@BotFather](https://t.me/BotFather) (`/newbot`) and copy its token.
2. Deploy TaskMap on a public HTTPS domain with a persistent disk/volume for SQLite
   and a single always-on Node process (the FreeMilk preview container is temporary
   and not suitable for real bot data).
3. Set at least:
   - `TASKMAP_MODE=telegram`.
   - `TELEGRAM_BOT_TOKEN` — bot token (server only; never commit it).
   - `TELEGRAM_WEBHOOK_SECRET` — random secret, only `A-Z a-z 0-9 _ -`, 1–256 chars
     (for example `openssl rand -hex 32`).
   - `TELEGRAM_WEBAPP_URL` — the HTTPS URL of the Mini App (e.g. `https://taskmap.example.com`).
   - Optional: `TELEGRAM_BOT_USERNAME` (without `@`), `TELEGRAM_DEFAULT_TIMEZONE`
     (default `Asia/Tehran`), `TELEGRAM_INIT_DATA_MAX_AGE` (default `300` seconds,
     initial Mini App exchange only; `0` is rejected). `TELEGRAM_TEST_ENV=1` is only
     for the Telegram test environment: it allows HTTP and uses `/bot<token>/test/`
     for both the API client and setup.
4. Run the setup script once. It checks `GET /api/ready` first (config, migrations,
   DB and worker heartbeat), verifies `getMe`, sets the webhook with `secret_token`,
   `max_connections=1` and `allowed_updates`, preserves pending updates unless
   `--drop-pending`, sets commands/menu/descriptions and prints `getWebhookInfo`:

   ```sh
   npm run telegram:setup
   # drop pending updates only explicitly:
   npm run telegram:setup -- --drop-pending
   ```

5. In @BotFather: `/mybots` → your bot → **Bot Settings** → **Configure Mini App**
   → **Enable Mini App**, and set the same `TELEGRAM_WEBAPP_URL`. Keep the Mini App
   on the same domain: Bot API 10.2+ blocks Mini App methods from other origins.

Docker example (put an HTTPS reverse proxy in front; Telegram webhooks require
HTTPS on port 443/80/88/8443):

```sh
docker build -t taskmap .
docker run -d --name taskmap --restart unless-stopped -p 8080:8080 \
  -v taskmap-data:/app/data \
  -e TASKMAP_MODE=telegram \
  -e TELEGRAM_BOT_TOKEN=... \
  -e TELEGRAM_WEBHOOK_SECRET=... \
  -e TELEGRAM_WEBAPP_URL=https://taskmap.example.com \
  taskmap
```

### Using the bot

- Commands: `/start`, `/today`, `/help`, `/settings`.
- The bot keeps **one dashboard message** per chat and edits it with
  `editMessageText` (not `editMessageReplyMarkup`). `/start` deletes the user's
  `/start` message and the previous dashboard message, then sends a fresh
  dashboard message; other commands and button clicks edit the existing message.
- Inline buttons are revisioned (`view_epoch` and per-task event version): tick a
  task = done / undo (this is the confirmation), delete with an inline confirmation
  that expires after 5 minutes (one day or the whole series), previous/today/next
  day, stats, refresh, `web_app` buttons for the calendar/guide, and an interactive
  **add task** flow in chat.
- Day tasks are paginated: 8 tasks per page with previous/next page buttons in the
  same message. Long titles are truncated for display; totals count all tasks.
- Adding a task in chat: press **➕ تسک جدید**, send the title as the next message
  (the bot deletes that user message and shows it in the dashboard message), then
  choose **روزانه** or **فقط امروز**. The dashboard returns to the day view.
  **Title editing** still happens in the Mini App; the bot also edits the dashboard
  after Mini App changes.
- Webhook stores a normalized action in `telegram_inbox` and returns `2xx`; the
  worker applies it at most once per `update_id`. Callback answers are returned in
  the webhook response itself, so the spinner stops without a network call in the
  webhook/lock.
- The worker enforces per-chat inbox order and one outbox job per dashboard with
  per-chat edit spacing, `429 retry_after` waits and bounded retries. If a dashboard
  message was deleted, a fresh one is sent. A send whose result is unknown becomes
  `uncertain` and is only retried by an explicit `/start` or `/today`.
- `/help` and `/settings` are shown in the same dashboard message with a back
  button; the bot does not reply with new messages for clicks.

### Authentication, timezone and privacy

- The Mini App exchanges `initData` (`Authorization: tma <initData>`) once at
  `POST /api/telegram/session` for a 12-hour opaque session token. The token stays
  in page memory (not URL or `localStorage`); API calls use
  `Authorization: Bearer <token>`. A reload after the 5-minute `initData` window
  asks the user to reopen the bot.
- `initData` is validated with HMAC-SHA256 and `TELEGRAM_BOT_TOKEN`; duplicate
  keys, oversized payloads, old `auth_date` and more than 60 seconds in the future
  are rejected. The user id is always the verified one, never `initDataUnsafe`.
- Webhook requests must carry `X-Telegram-Bot-Api-Secret-Token` matching
  `TELEGRAM_WEBHOOK_SECRET` and are limited to 256 KiB. API JSON bodies are
  limited to 16 KiB.
- Users' timezone is stored in the database. In Telegram mode the account timezone
  is fixed initially (`TELEGRAM_DEFAULT_TIMEZONE`); the Mini App offers an explicit
  **use device timezone** action instead of PATCHing on every open. Local mode
  keeps the device timezone. "Today" and daily task start dates use the stored
  timezone (not UTC).
- `GET /api/ready` reports DB, migration version, config and worker heartbeat
  (without calling the external Bot API); in VPS polling mode it also reports
  `polling`/`pollingError`, which is informational so a temporary `getUpdates`
  error cannot block setup. `GET /api/health` stays a process health check.
- Task titles and bot messages pass through Telegram's servers and are stored in
  your SQLite database. To erase a user's data, delete their row from `users`
  (tasks, completions, dashboard messages, sessions and outbox jobs cascade);
  failed inbox rows remain visible for inspection. There is no in-bot delete-all
  button. Back up the data volume (including WAL files) regularly.
- Without `TASKMAP_MODE=telegram`, the app stays in local single-user mode and the
  API is unauthenticated (bind to `127.0.0.1`; do not expose it publicly).

### Limits and checks

- Creating tasks through the API is limited to 10 per minute per account and 5,000
  stored tasks per account in Telegram mode; existing data above the cap can still
  be read, ticked and deleted. `PATCH /api/tasks/[id]` accepts either `{title}`
  (daily tasks rename the whole series) or `{date, done, version?}`; a stale
  `version` returns `409` and the UI reloads. `POST /api/tasks` accepts an
  `Idempotency-Key` header so retries after a lost response return the same task.
- `npm test` covers migrations (fresh/legacy/repeat), callback encoding/limits,
  `initData` validation and config errors with temporary SQLite and no real
  Telegram calls. CI (`.github/workflows/ci.yml`) runs typecheck, test, lint and
  build on pull requests.

Persian overview, setup checklist and privacy notes:
[docs/telegram-fa.md](docs/telegram-fa.md). The same user-facing guide is
available from the **راهنما** button inside the app and from the bot’s
**📖 راهنمای کامل (Mini App)** button.

## VPS mode (Node, long polling + Mini App)

`TASKMAP_MODE=vps` is the Node/VPS-only Telegram mode for servers that do not
use Cloudflare Workers. It provides the same bot, dashboard buttons, interactive
chat task add, Mini App, `initData` sessions, limits and SQLite storage as the
Telegram mode, but receives updates with Telegram **long polling** by default. It
does not require `TELEGRAM_WEBHOOK_SECRET` or a public webhook route. The Mini App
is optional: with `TELEGRAM_WEBAPP_URL` set (public HTTPS, or `http://localhost`
for local runs) the bot shows its `web_app` buttons; leave it empty to run the bot
on bot messages alone. Use the same bot token and keep `vps` and `telegram` on the
same code/data so `botKey` (and dashboard/session rows) stay compatible.

For a local run there is no reverse proxy and no Mini App: only the bot is tested.

```sh
TASKMAP_MODE=vps
TELEGRAM_BOT_TOKEN=...
TELEGRAM_TEST_ENV=0
npm run dev          # then, in a second terminal, once:
npm run telegram:setup -- --drop-pending
```

1. Put the app behind an HTTPS reverse proxy (Caddy, Nginx or Cloudflare Tunnel)
   that forwards to `127.0.0.1:3100` (release) or `127.0.0.1:3000` (`npm run dev`).
   A same-origin proxy is required for Mini App API calls; Bot API 10.2+ blocks
   Mini App methods from other origins. Example Caddy site:

   ```caddyfile
   taskmap.example.com {
     reverse_proxy 127.0.0.1:3100
   }
   ```

2. Set in `.env` (or the process environment; never commit secrets):

   ```sh
   TASKMAP_MODE=vps
   TELEGRAM_BOT_TOKEN=...
   # Optional: Mini App URL. Empty = bot messages only, no web_app buttons.
   TELEGRAM_WEBAPP_URL=https://taskmap.example.com
   # Optional; default is polling:
   TELEGRAM_VPS_TRANSPORT=polling   # polling | webhook
   # Required only for TELEGRAM_VPS_TRANSPORT=webhook:
   # TELEGRAM_WEBHOOK_SECRET=...
   ```

3. Build and run one always-on Node process with a persistent data volume:

   ```sh
   npm run build
   npm start
   # or the release launcher:
   HOSTNAME=127.0.0.1 PORT=3100 ./start.sh
   ```

4. Run setup once (it checks `/api/ready`, `getMe`, commands/menu/descriptions,
   and for polling deletes any Telegram webhook and verifies `getWebhookInfo`):

   ```sh
   npm run telegram:setup
   npm run telegram:setup -- --drop-pending   # only to drop pending updates
   ```

5. In @BotFather enable **Configure Mini App** with the same HTTPS URL. The
   default `npm run telegram:setup` in `TASKMAP_MODE=telegram` still sets a
   webhook as before; `TASKMAP_MODE=vps` with `TELEGRAM_VPS_TRANSPORT=webhook`
   also sets the webhook and keeps the poller off. Changing
   `TELEGRAM_VPS_TRANSPORT` requires a restart and a new setup run. Polling uses
   `getUpdates` with a persisted offset; an active webhook causes a clear 409
   error in the log (the setup polling command removes it).

`vps` is Node-only: running it with `TASKMAP_RUNTIME=worker` is a configuration
error (use `TASKMAP_MODE=telegram` on Cloudflare). Data lives in the local
`data/tasks.db` (separate from the Cloudflare Durable Object DB); back up the data
folder and WAL files. Run a single poller process at a time.

Troubleshooting:

- `getUpdates: Conflict … while webhook is active` or `terminated by other
  getUpdates request` — a webhook is still registered or a second process is
  polling. Run `npm run telegram:setup` (polling deletes the webhook) and keep one
  Node process.
- `getUpdates: Unauthorized` with `:test` in the log — `TELEGRAM_TEST_ENV=1` is
  set. That flag sends every Bot API call to the Telegram test environment
  (`/bot<token>/test/`), which rejects a normal bot token. Use
  `TELEGRAM_TEST_ENV=0` for a real bot and restart.
- `Server readiness failed … failed checks: polling` in setup — the poller is
  reporting an error; the server log holds the real `getUpdates` message.
  `/api/ready` also returns `pollingError`, but polling is informational: a
  temporary `getUpdates` error does not fail readiness, so setup can still run and
  clear a stuck webhook.
- `"next start" does not work with "output: standalone"` — a harmless warning;
  `next start` still serves the app. Use the release package (`./start.sh`) for a
  production launcher.

## Cloudflare Workers (Telegram bot + Mini App)

The Telegram bot can also run on Cloudflare Workers with one SQLite-backed
Durable Object (`TaskmapStore`, named `global`) that owns all tasks, sessions,
dashboard messages, inbox/outbox rows and the background alarm. Local/VPS mode
still uses `better-sqlite3`; Cloudflare does not use D1 or R2.

1. Install dependencies, run `npx wrangler login`, and create a bot in @BotFather.
2. Set the Cloudflare secrets (never commit them):

   ```sh
   npx wrangler secret put TELEGRAM_BOT_TOKEN
   npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
   ```

   `TELEGRAM_WEBHOOK_SECRET` must use only `A-Z a-z 0-9 _ -` (1–256 chars, e.g.
   `openssl rand -hex 32`). Set `TELEGRAM_WEBAPP_URL` in `wrangler.jsonc` to the
   actual HTTPS `workers.dev` URL or custom domain. For a first deploy, deploy,
   copy the printed `https://taskmap.<subdomain>.workers.dev` URL into
   `wrangler.jsonc`, and deploy again. A custom domain is recommended and must
   be added in Cloudflare. Set `TELEGRAM_BOT_USERNAME` without `@` if you have it.
3. Deploy the Worker:

   ```sh
   npm run cf:deploy
   ```

4. Set the webhook and commands once:

   ```sh
   npm run telegram:setup:cf
   # or with shell variables:
   TASKMAP_MODE=telegram TELEGRAM_BOT_TOKEN=... TELEGRAM_WEBHOOK_SECRET=... \
     TELEGRAM_WEBAPP_URL=https://... npm run telegram:setup
   ```

5. In @BotFather: `/mybots` → your bot → **Bot Settings** → **Configure Mini App**
   → **Enable Mini App**, and use the same HTTPS URL (Bot API 10.2+ requires the
   same domain).

Local Worker preview uses `.dev.vars` (copy `.dev.vars.example`):

```sh
cp .dev.vars.example .dev.vars   # fill the values
npm run cf:preview
```

`GET /api/ready` checks the Durable Object SQLite and migrations in Worker mode;
there is no always-on heartbeat requirement. The alarm is only scheduled while
there is pending inbox/outbox work, queues are bounded, and outgoing edits keep
the per-chat spacing. Data lives in the Durable Object, not in `data/tasks.db`;
use Cloudflare Durable Object export/PITR or the dashboard for backups. The
Workers Paid plan is recommended for production; Free has daily request and
row-write limits. The Worker does not use Containers because their disk is
temporary.

## Quick start (release package)

Download the latest release from
[Releases](../../releases) and extract it. Node.js is bundled, so nothing else
is needed.

**Windows**

Double-click `start.bat`, then open <http://127.0.0.1:3100> in your browser.

**Linux / macOS**

```sh
chmod +x start.sh runtime/node
./start.sh
```

Then open <http://127.0.0.1:3100> in your browser.

Tasks are stored in the `data/` folder next to the launcher
(`data/tasks.db`). Back up that folder to keep your data; deleting it resets
the app to an empty state.

Settings (environment variables):

| Variable   | Purpose                                             | Default     |
| ---------- | --------------------------------------------------- | ----------- |
| `PORT`     | Port to listen on                                   | `3100`      |
| `HOSTNAME` | Interface to bind to (`0.0.0.0` exposes on the LAN) | `127.0.0.1` |

Example (Linux): `PORT=8080 ./start.sh`

## Development

Requirements: Node.js 24+ and npm.

```sh
npm ci            # install dependencies
npm run dev       # start the dev server at http://localhost:3000
```

Other scripts:

```sh
npm run build       # production build (Node standalone output)
npm run start       # run the production build
npm run typecheck   # tsc for Next and Worker code
npm run test        # node:test (temp SQLite, no real Telegram)
npm run lint        # eslint .
npm run cf:build   # OpenNext Cloudflare build (no deploy)
npm run cf:preview # local Worker preview with .dev.vars
npm run cf:deploy  # build and deploy to Cloudflare Workers
```

Configuration:

| Variable      | Purpose                                       | Default              |
| ------------- | --------------------------------------------- | -------------------- |
| `SQLITE_PATH` | Path to the SQLite database file              | `./data/tasks.db`    |
| `PORT`        | Dev/production server port                    | `3000` (dev), `3100` (release launchers) |

Tables (`tasks`, `task_completions`, `task_exclusions`, `task_events`,
`task_operations`, `users`, `dashboard_messages`, `telegram_inbox`,
`telegram_outbox`, `telegram_sessions`, `worker_state`) are created/upgraded
automatically by versioned migrations (`schema_migrations`) on startup — no manual
migration step is needed. Existing local data is assigned to the local user and old
dedup rows move to `telegram_inbox` as `legacy/done`.

## API

| Endpoint                 | Description                                                       |
| ------------------------ | ----------------------------------------------------------------- |
| `GET /api/health`        | Process health check (`{"ok": true}`), public                     |
| `GET /api/ready`          | Readiness: DB, migrations, config, worker heartbeat; public        |
| `POST /api/telegram/session` | Exchange Mini App `initData` for a 12-hour session token         |
| `GET /api/me`            | Current user, settings and server-side "today"                    |
| `PATCH /api/me`           | Update only `{timezone}` and/or `{settings}` (merged in a transaction) |
| `GET /api/tasks?date=`   | Tasks for a day (`YYYY-MM-DD`, Gregorian), each with `version`     |
| `POST /api/tasks`        | Create `{title, type, date}`; optional `Idempotency-Key` header   |
| `PATCH /api/tasks/[id]`  | Either `{title}` or `{date, done, version?}`; `409` on stale version |
| `DELETE /api/tasks/[id]?date=&scope=today\|all` | Remove one day, or the whole series |
| `GET /api/stats?from=&to=` | Per-day `{total, done}` counts over a range (max 800 days)      |

In Telegram mode every API call except `/api/health`, `/api/ready`,
`/api/telegram/session` and `/api/telegram/webhook` requires
`Authorization: Bearer <session token>` (from `POST /api/telegram/session` with
`Authorization: tma <initData>`). The webhook requires
`X-Telegram-Bot-Api-Secret-Token`. In local mode there is one local user and no
authentication; an incomplete Telegram configuration returns `503`.

Dates in the API are Gregorian `YYYY-MM-DD` keys; the UI converts them to
Jalali for display. "Today" is computed in the user's stored timezone: local mode
keeps the device timezone, and Telegram mode starts with the server/account
timezone (default `Asia/Tehran`) with an explicit "use device timezone" action in
the Mini App instead of an automatic PATCH on every open. The UI refreshes "today"
at local midnight and when the tab/Telegram becomes active. Daily tasks created
from a past day start today; created on a future day, they start on that day. They
never start in the past.

## Releasing

Bump `version` in `package.json` (and `package-lock.json`) and push to `main`;
GitHub Actions builds all packages and publishes them on a new Release tagged
`v<version>` if that tag does not exist yet. Pushing a `v*` tag manually also
builds and publishes that tag:

```sh
git tag -a v0.4.0 -m "v0.4.0"
git push origin v0.4.0
```

Assets produced per release: `taskmap-windows-x64.zip`,
`taskmap-linux-x64.tar.gz` and `taskmap-macos-x64.tar.gz`. Each contains the
Next.js standalone output, the static assets, a bundled Node.js binary in
`runtime/`, and launcher scripts (`start.bat` / `start.sh`).

## Tech stack

- **Next.js 16.4.6** (App Router, standalone output) + **React 19.2.6**
- **TypeScript 5.9.3**
- **Tailwind CSS v4** with GitHub Primer color tokens as CSS variables
- **better-sqlite3** + **Drizzle ORM** for local storage
- **Vazirmatn** via `next/font/google` (Arabic subset, real weights)
