# TaskMap

A daily task manager with a GitHub-style contribution heatmap — built for the
Persian (Jalali) calendar, with a fully Persian, right-to-left interface.

TaskMap runs in one of three explicit application modes (`local`, `telegram`,
`vps`) and can be deployed on a Node/VPS server, in Docker, from a standalone
release package, or on Cloudflare Workers. Each mode has its own data store and
transport; this README explains all of them and how they interact.

Persian documentation: [README-fa.md](README-fa.md) ·
Telegram/Mini App guide: [docs/telegram-fa.md](docs/telegram-fa.md).

![Next.js](https://img.shields.io/badge/Next.js-16.4.6-000000?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React-19.2.6-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9.3-3178C6?logo=typescript&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-better--sqlite3-003B57?logo=sqlite&logoColor=white)

## Features

- **Jalali calendar heatmap** — a 53-week contribution grid with Persian month
  labels on top and the year centered under its own span. Click any day to see
  and edit that day's tasks.
- **Task types** — one-time tasks for a single day, and daily (recurring) tasks
  that repeat from today (or a selected future day) until you stop them.
- **Intensity modes** — *Per-day* (the day's own task count is full green) or
  *fixed number* (for example 4; every day reaches full green at that count).
- **Stats** — current perfect-day streak, total perfect days, and active days.
- **Themes and typography** — GitHub Primer light/dark tokens, remembered
  theme, Vazirmatn weights (400/500/600/700) via `next/font`.
- **PWA** — installable web app with a standalone window, manifest and service
  worker; offline editing is not supported (the app needs its server).
- **Telegram bot + Mini App** — public multi-user bot with one dashboard message
  per chat, inline buttons, interactive add-task in chat, and the same web UI as
  a Telegram Mini App (optional in VPS mode).
- **Standalone releases** — Windows, Linux and macOS packages with Node.js
  bundled; no installation step.

## Run modes at a glance

| Mode | `TASKMAP_MODE` | Telegram transport | Runtime | Storage | Bot | Mini App | Best for |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Local | `local` or unset | none | Node | `data/tasks.db` | no | browser PWA only | one user, private machine |
| Telegram (Node/VPS) | `telegram` | webhook | Node | `data/tasks.db` | yes | required | public bot on a VPS with HTTPS |
| VPS long polling | `vps` + `polling` (default) | `getUpdates` | Node | `data/tasks.db` | yes | optional | local/VPS bot without a public webhook |
| VPS webhook | `vps` + `webhook` | webhook | Node | `data/tasks.db` | yes | optional | VPS with an HTTPS webhook |
| Cloudflare Workers | `telegram` | webhook | Worker + Durable Object | Durable Object SQLite | yes | required | Cloudflare-hosted bot |
| Docker / release | depends on env | depends on env | Node container/package | mounted volume | depends on mode | depends on mode | packaged production deployment |

Key rules:

- Set exactly one mode; never combine a webhook and long polling for the same bot
  token. `TASKMAP_MODE` is required whenever any connection variable
  (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_WEBAPP_URL`,
  `TELEGRAM_WEBHOOK_URL`, `TELEGRAM_VPS_TRANSPORT`) is set.
- `TASKMAP_MODE=vps` is Node/VPS-only. It is a configuration error on
  Cloudflare Workers (`TASKMAP_RUNTIME=worker`); use `TASKMAP_MODE=telegram` there.
- Mini App requires a public HTTPS URL (or `http://localhost` for local testing)
  and must stay on the same origin as the API. In VPS polling mode the URL is
  optional: without it the bot works with bot messages only (no `web_app` buttons).
- `telegram` and `vps` use the same `botKey` for the same bot token and test
  flag, so dashboard/session rows stay compatible when switching transports on
  the same database. Local mode has its own local user and no Telegram auth.
- Cloudflare Durable Object data and Node `data/tasks.db` are separate; there is
  no automatic sync between them. One bot token should have only one active
  webhook or poller at a time.

## Shared Telegram interaction model

All Telegram modes share the same bot behaviour:

- Commands: `/start`, `/today`, `/help`, `/settings`.
- One dashboard message per chat is edited with `editMessageText` (not
  `editMessageReplyMarkup`). Every command deletes the user's command message
  (pending chat input is deleted too), so the dashboard message stays the newest
  message in the chat. `/start` also deletes the previous dashboard message and
  sends a fresh one; other commands and button clicks edit the existing message.
- Inline buttons are revisioned (`view_epoch` for views/pages and per-task event
  version): tick a task = done / undo (this is the confirmation), delete with an
  inline confirmation that expires after 5 minutes (one day or the whole series),
  previous/today/next day, stats, refresh, **➕ تسک جدید**, and `web_app`
  buttons for the calendar and guide when `TELEGRAM_WEBAPP_URL` is configured.
- Each task row shows a 🗑 button first and the task/tick button second (long
  titles are truncated only on the button; totals count all tasks).
- Day tasks are paginated: 8 tasks per page with previous/next page buttons in
  the same message.
- Adding a task in chat: press **➕ تسک جدید**; the dashboard message asks for
  the title. Send the title as the next message; the bot deletes that user
  message and edits the dashboard message to show the title with **روزانه**,
  **فقط امروز** (or **فقط این روز** when another day is selected), and cancel.
  Selecting the type creates the task and returns to the day view (a daily task
  created from a past day starts today and returns to today). Invalid titles and
  the 10-per-minute / 5,000-task limits show a notice in the same message.
  **Title editing** still happens in the Mini App; the bot edits the dashboard
  after Mini App changes.
- `/help` and `/settings` are shown in the same dashboard message with a back
  button; clicks never send a new message.
- Webhook stores a normalized action in `telegram_inbox` and returns `2xx`; the
  worker applies it at most once per `update_id`. A callback answer is returned
  in the webhook response (`answerCallbackQuery`) so the spinner stops without a
  network call while holding the webhook/lock. In long polling, the poller calls
  `answerCallbackQuery` directly after ingesting the update.
- The worker preserves per-chat inbox order, merges outbox jobs per dashboard,
  spaces edits per chat (1 second), runs at most 4 concurrent requests, uses up
  to 8 bounded attempts with 1–60 second backoff, and honours `429 retry_after`.
  If the dashboard message was deleted, a fresh one is sent. A send result that
  is unknown becomes `uncertain` and is retried only by an explicit `/start` or
  `/today`.
- API task creation is limited to 10 per minute and 5,000 stored tasks per
  account in `telegram`/`vps` modes; existing data above the cap can still be
  read, ticked and deleted. API JSON bodies are limited to 16 KiB; the Telegram
  webhook body is limited to 256 KiB; stats ranges are limited to 800 days.

## Mode 1 — Local single-user

No `TASKMAP_MODE` (and no connection variables) or explicit
`TASKMAP_MODE=local`. There is one local user, no account, no auth, no bot,
no webhook and no Mini App initData. The API is unauthenticated; bind it to
`127.0.0.1` and never expose it publicly. PWA installation is optional.

```sh
npm ci
npm run dev                  # http://localhost:3000
# or:
npm run build
npm start                    # http://localhost:3000
```

```sh
# .env
TASKMAP_MODE=local
# SQLITE_PATH=./data/tasks.db
```

- Data is in `data/tasks.db` (or `SQLITE_PATH`); back up that file and WAL files.
- `GET /api/ready` checks DB, migrations, config and marks the local worker
  check true; there is no Telegram worker.
- The browser UI and PWA work normally against the local Node server. It needs
  the server to read/change tasks; a lost connection shows an offline retry
  screen. The FreeMilk preview container storage is temporary.

## Mode 2 — Telegram webhook on Node/VPS

Public multi-user bot + Mini App on a Node/VPS server with a Telegram webhook.
This mode needs a public HTTPS domain and a webhook secret; Telegram posts
updates to `/api/telegram/webhook`. Use a reverse proxy (Caddy, Nginx with
Let's Encrypt, or Cloudflare Tunnel) to the Node server port. Mini App and
webhook must stay on the same origin; Bot API 10.2+ blocks Mini App methods
from other origins.

Required environment (`.env` for Node/VPS; never commit secrets):

```sh
TASKMAP_MODE=telegram
TELEGRAM_BOT_TOKEN=...            # from @BotFather
TELEGRAM_WEBHOOK_SECRET=...        # A-Z a-z 0-9 _ -, 1..256 chars
TELEGRAM_WEBAPP_URL=https://taskmap.example.com
```

Optional: `TELEGRAM_WEBHOOK_URL` (defaults to
`TELEGRAM_WEBAPP_URL/api/telegram/webhook`), `TELEGRAM_BOT_USERNAME`,
`TELEGRAM_DEFAULT_TIMEZONE` (default `Asia/Tehran`),
`TELEGRAM_INIT_DATA_MAX_AGE` (default 300), `TELEGRAM_TEST_ENV`,
`TELEGRAM_API_BASE`, `SQLITE_PATH`. Do not set `TASKMAP_RUNTIME` in `.env`
for Node runs; only Cloudflare builds set it.

1. Create/keep a bot with [@BotFather](https://t.me/BotFather) and copy its token.
2. Put the app behind an HTTPS reverse proxy and set the variables above.
3. Build and run one always-on process:

   ```sh
   npm run build
   PORT=3100 HOSTNAME=127.0.0.1 npm start
   # npm run dev uses port 3000; the release launcher defaults to 3100:
   # HOSTNAME=127.0.0.1 PORT=3100 ./start.sh
   ```

4. Run setup once. It checks `/api/ready` (config, migrations, DB, heartbeat),
   verifies `getMe`, sets the webhook with `secret_token`,
   `allowed_updates=["message","callback_query"]` and `max_connections=1`, then
   sets commands, the Mini App menu button and descriptions:

   ```sh
   npm run telegram:setup
   npm run telegram:setup -- --drop-pending   # only to discard pending updates
   ```

5. In @BotFather: `/mybots` → your bot → **Bot Settings** →
   **Configure Mini App** → **Enable Mini App**, with the same HTTPS URL.
6. Docker example (put an HTTPS reverse proxy in front of port 8080):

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

Interactions: Telegram sends the update to `/api/telegram/webhook`; the app
checks `X-Telegram-Bot-Api-Secret-Token`, stores it in `telegram_inbox`, answers
callbacks in the HTTP response, and runs the Node worker timers to send the
dashboard message and Mini App updates. `GET /api/ready` additionally checks
the `worker_state` heartbeat (the worker updates it every 5 seconds); there is
no Durable Object in this mode. A lost webhook, deleted dashboard message,
`429 retry_after` and per-chat spacing follow the shared queue rules above.
Data is `data/tasks.db`. Stop one process before starting another.

## Mode 3 — VPS long polling (default for VPS)

`TASKMAP_MODE=vps` with `TELEGRAM_VPS_TRANSPORT=polling` (default). Node/VPS
only; it uses Telegram `getUpdates` and needs no public webhook or
`TELEGRAM_WEBHOOK_SECRET`. It still provides the same bot, buttons, add-task
flow, limits, `Bearer` sessions and Mini App. The Mini App is optional: set
`TELEGRAM_WEBAPP_URL` to a public HTTPS URL (or `http://localhost` for local
testing) to enable `web_app` buttons/menu; omit/empty it to run bot messages
only.

For a local run without Mini App or reverse proxy:

```sh
TASKMAP_MODE=vps
TELEGRAM_BOT_TOKEN=...
TELEGRAM_TEST_ENV=0
npm run dev
# in a second terminal, once (setup checks the local server's /api/ready):
npm run telegram:setup -- --drop-pending
```

For a real VPS (Mini App optional):

```sh
TASKMAP_MODE=vps
TELEGRAM_BOT_TOKEN=...
# Optional Mini App URL (public HTTPS); empty = bot messages only:
TELEGRAM_WEBAPP_URL=https://taskmap.example.com
TELEGRAM_VPS_TRANSPORT=polling
TELEGRAM_TEST_ENV=0
```

1. Without a Mini App, no reverse proxy is required for the bot. With a Mini
   App, put the app behind an HTTPS reverse proxy to `127.0.0.1:3100` (release)
   or `127.0.0.1:3000` (`npm run dev`) on the same origin, for example:

   ```caddyfile
   taskmap.example.com {
     reverse_proxy 127.0.0.1:3100
   }
   ```

2. Build and run one always-on process with a persistent volume for
   `data/tasks.db`:

   ```sh
   npm run build
   PORT=3100 HOSTNAME=127.0.0.1 npm start
   # or the release launcher (default 3100):
   HOSTNAME=127.0.0.1 PORT=3100 ./start.sh
   ```

3. Run setup once. With polling it calls `deleteWebhook` (preserving pending
   updates unless `--drop-pending`), verifies `getWebhookInfo` is empty, sets
   commands and descriptions, and sets the Mini App menu button only when
   `TELEGRAM_WEBAPP_URL` is configured. Without a URL it sets the commands
   menu instead.

   ```sh
   npm run telegram:setup
   # If no Mini App URL and the running server is not on port 3000:
   PORT=3100 npm run telegram:setup
   ```

4. If the Mini App is enabled, enable the same HTTPS URL in @BotFather.

Interactions: the Node poller calls `getUpdates` with a 25-second long poll,
`allowed_updates=["message","callback_query"]`, and persists the next offset in
`telegram_poll_state`. Ingestion is shared with the webhook, so commands,
callback buttons, add-task text, old-message answers and `/start` behave exactly
the same; callbacks are answered directly with `answerCallbackQuery`. The poller
backs off exponentially on network/5xx errors (1–60 seconds) and 30 seconds on
`401/404` or `409`. A 409 means a webhook is still active or a second poller
is running; run `npm run telegram:setup` or stop the other process. A temporary
`getUpdates` error is informational in `/api/ready` (`polling`/`pollingError`)
and does not block setup. Only one poller may run per bot token. Data is the
Node file `data/tasks.db`, separate from the Cloudflare Durable Object data.

## Mode 4 — VPS webhook

`TASKMAP_MODE=vps` with `TELEGRAM_VPS_TRANSPORT=webhook` keeps the Node/VPS
runtime and `data/tasks.db`, but receives updates over
`/api/telegram/webhook` instead of polling; the poller is off. It requires a
public HTTPS URL and `TELEGRAM_WEBHOOK_SECRET`; `TELEGRAM_WEBAPP_URL` is
optional, but if it is empty, `TELEGRAM_WEBHOOK_URL` is required explicitly.
The Mini App URL, same-origin rule, commands and Menu button work as in Mode 2.

```sh
TASKMAP_MODE=vps
TELEGRAM_BOT_TOKEN=...
TELEGRAM_VPS_TRANSPORT=webhook
TELEGRAM_WEBHOOK_SECRET=...
TELEGRAM_WEBAPP_URL=https://taskmap.example.com
# Required only when TELEGRAM_WEBAPP_URL is empty:
# TELEGRAM_WEBHOOK_URL=https://taskmap.example.com/api/telegram/webhook
```

Run `npm run build` and one Node process as in Mode 3, then run
`npm run telegram:setup` once; it sets the webhook and does not delete it.
If `TELEGRAM_WEBAPP_URL` is empty and the server is not on port 3000, set
`PORT` to the running server port for setup (for example
`PORT=3100 npm run telegram:setup`). Changing `TELEGRAM_VPS_TRANSPORT` needs a
restart and a new setup run: polling → webhook sets the webhook and stops the
poller; webhook → polling deletes the webhook and starts the poller. Never run
both at the same time for the same bot token.

## Mode 5 — Cloudflare Workers (Durable Object)

The Telegram bot and Mini App can run on Cloudflare Workers (`worker` branch)
with one SQLite-backed Durable Object `TaskmapStore` named `global`. It owns all
tasks, sessions, dashboard messages, inbox/outbox rows and the background alarm;
D1, R2 and Containers are not used. Cloudflare sets `TASKMAP_MODE=telegram` and
`TASKMAP_RUNTIME=worker`; `TELEGRAM_WEBAPP_URL` is required and must be the
actual HTTPS `workers.dev` URL or custom domain. Cloudflare reads
`wrangler.jsonc` vars/secrets, not `.env`; `.dev.vars` is for `cf:preview` only.

1. Install dependencies, run `npx wrangler login`, create a bot in @BotFather.
2. Set Cloudflare secrets (never commit them):

   ```sh
   npx wrangler secret put TELEGRAM_BOT_TOKEN
   npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
   ```

3. Put the actual HTTPS URL in `TELEGRAM_WEBAPP_URL` in `wrangler.jsonc`
   (also set `TELEGRAM_BOT_USERNAME` without `@` if you have it). On a first
   deploy, deploy once, copy the printed
   `https://taskmap.<subdomain>.workers.dev` URL into `wrangler.jsonc`, and
   deploy again. A custom domain is recommended and must be added in Cloudflare.
4. Deploy:

   ```sh
   npm run cf:deploy
   ```

5. Set the webhook/commands once; `telegram:setup:cf` reads the public values
   from `wrangler.jsonc` and the token/secret from `.dev.vars`:

   ```sh
   cp .dev.vars.example .dev.vars   # fill token and webhook secret
   npm run telegram:setup:cf
   ```

6. In @BotFather enable the same HTTPS URL as Configure Mini App.

Local Worker preview uses `.dev.vars` and `npm run cf:preview`. In Worker mode,
`GET /api/ready` checks the Durable Object SQLite, migrations, config and
marks worker true without an always-on heartbeat; the alarm is scheduled only
while inbox/outbox work is pending and is deleted when idle. Outbox jobs are
merged per dashboard, edits keep per-chat spacing, and retries are bounded.
Data lives in the Durable Object; back it up with Cloudflare Durable Object
export/PITR or the dashboard. Workers Paid is recommended; the Free plan has
daily request and Durable Object row limits (a busy alarm loop was the cause of
earlier row-write exhaustion; the scheduler now only wakes for real pending
work). The Worker does not use Containers because their disk is temporary.
Cloudflare Worker mode uses webhook, not long polling; set up the webhook with
`npm run telegram:setup:cf`. Do not run a VPS poller for the same bot token at
the same time, because the two transports conflict (409).

## Mode 6 — Docker and standalone releases

`Dockerfile` builds a Node 24 image with the standalone Next server and SQLite
on `/app/data` (port 8080, volume `taskmap-data`). It supports any Node mode
(`local`, `telegram`, or `vps`) depending on the environment variables passed
to `docker run`; put an HTTPS reverse proxy in front for Telegram modes.
Put secrets in the environment, not in the image.

Standalone releases (`taskmap-windows-x64.zip`, `taskmap-linux-x64.tar.gz`,
`taskmap-macos-x64.tar.gz`) bundle Node.js and launchers. Windows: double-click
`start.bat`; Linux/macOS: `chmod +x start.sh runtime/node && ./start.sh`.
The launchers bind `127.0.0.1:3100` by default and read `PORT`, `HOSTNAME`,
`SQLITE_PATH`, `TASKMAP_MODE` and Telegram variables from the shell or `.env`;
for Telegram, use the same setup commands and BotFather steps above. The release
package does not include `scripts/telegram-setup.mjs`; run `npm run telegram:setup`
from a source checkout, or use the shell variables and API calls yourself.
Back up `data/` (including WAL files). `next start` prints a harmless warning
about `output: standalone`; it still serves the app, or use the release launcher.

## Configuration reference

`TASKMAP_MODE` chooses the mode. `local`/unset with no connection variables
is local; `telegram` is webhook; `vps` is Node-only polling by default.
All secrets belong in the environment or `wrangler secret`, never in git.

| Variable | Local | Telegram (Node/VPS or Worker) | VPS polling | VPS webhook | Notes |
| --- | --- | --- | --- | --- | --- |
| `TASKMAP_MODE` | `local` or unset | `telegram` | `vps` | `vps` | Required when a connection variable is set; invalid/partial config is 503 |
| `TELEGRAM_BOT_TOKEN` | ignored | required | required | required | BotFather token; never commit |
| `TELEGRAM_WEBAPP_URL` | ignored | required HTTPS (or `http://localhost` for local testing) | optional | optional | Empty in VPS = no Mini App/`web_app` buttons; must be same origin; Telegram opens it only over HTTPS |
| `TELEGRAM_WEBHOOK_SECRET` | ignored | required | ignored | required | `A-Z a-z 0-9 _ -`, 1–256 chars; not used by polling |
| `TELEGRAM_VPS_TRANSPORT` | ignored | ignored | `polling` (default) | `webhook` | Only VPS; changing it needs restart + setup |
| `TELEGRAM_WEBHOOK_URL` | ignored | optional | ignored | required if no WebApp URL | Otherwise defaults to `<WEBAPP_URL>/api/telegram/webhook` |
| `TELEGRAM_BOT_USERNAME` | ignored | optional | optional | optional | Without `@`; setup can use `getMe` |
| `TELEGRAM_DEFAULT_TIMEZONE` | initial local user timezone | initial Telegram user timezone | initial Telegram user timezone | initial Telegram user timezone | Default `Asia/Tehran`; editable in Mini App |
| `TELEGRAM_INIT_DATA_MAX_AGE` | ignored | optional | optional | optional | Seconds, default 300, 1–86400; 0 is rejected |
| `TELEGRAM_TEST_ENV` | ignored | `0` real bot; `1` test environment | same | same | `1` uses `/bot<token>/test/` and allows HTTP; rejects a normal bot token |
| `TELEGRAM_API_BASE` | ignored | optional | optional | optional | Default `https://api.telegram.org`; HTTP only on localhost or with `TELEGRAM_TEST_ENV=1` |
| `SQLITE_PATH` | optional | optional | optional | optional | Default `./data/tasks.db`; Node/VPS/Docker only, not Durable Object |
| `TASKMAP_RUNTIME` | do not set | do not set for Node; `worker` in Cloudflare build | do not set | do not set | `vps` + `worker` is a config error; `wrangler.jsonc` sets it for Cloudflare |
| `PORT` / `HOSTNAME` | shell/server only | shell/server only | shell/server only | shell/server only | Not TaskMap config; dev 3000/release 3100; bind 127.0.0.1 behind a proxy |

The full `.env` examples are in [`.env.example`](.env.example) (one complete
block per mode; keep exactly one uncommented). `.dev.vars` is only for
`npm run cf:preview` ([`.dev.vars.example`](.dev.vars.example)).

## Authentication, timezone, privacy and limits

- The Mini App exchanges `initData` (`Authorization: tma <initData>`) once at
  `POST /api/telegram/session` for a 12-hour opaque session token. The token
  stays in page memory (not URL or `localStorage`); API calls use
  `Authorization: Bearer <token>`. A reload after the 5-minute `initData` window
  asks the user to reopen the bot.
- `initData` is validated with HMAC-SHA256 and `TELEGRAM_BOT_TOKEN`; duplicate
  keys, payloads over 16 KiB, old `auth_date` (over
  `TELEGRAM_INIT_DATA_MAX_AGE`) and more than 60 seconds in the future are
  rejected. The verified user id is always used, never `initDataUnsafe`.
- Users' timezone is stored in the database. In Telegram/VPS mode it starts with
  `TELEGRAM_DEFAULT_TIMEZONE`; the Mini App offers an explicit **use device
  timezone** action instead of PATCHing on every open. Local mode uses the
  device timezone after opening; a new local user's initial timezone can come from
  `TELEGRAM_DEFAULT_TIMEZONE`. "Today" and daily task start dates use the
  stored timezone (not UTC).
- Task titles and bot messages pass through Telegram's servers and are stored in
  your SQLite database. To erase a user's data, delete their row from `users`
  (tasks, completions, dashboard messages, sessions and outbox jobs cascade);
  failed inbox rows remain visible for inspection. There is no in-bot delete-all
  button. Back up the data volume (including WAL files) regularly.
- `GET /api/ready` reports DB, migrations, config, worker and polling checks
  (without calling the external Bot API). In VPS polling it also reports
  `polling` and `pollingError` as information; a temporary `getUpdates` error
  does not fail readiness. `GET /api/health` stays a process health check.
- In local mode the API is unauthenticated: bind to `127.0.0.1` and do not expose
  it publicly. In Telegram/VPS modes every API call except `/api/health`,
  `/api/ready`, `/api/telegram/session` and `/api/telegram/webhook` requires a
  Bearer session. The webhook (only in `telegram` or VPS webhook) requires
  `X-Telegram-Bot-Api-Secret-Token`; in VPS polling it returns 404 so a stale
  Telegram webhook cannot deliver twice.

## Data, migrations and backup

- A single Node/VPS SQLite database `data/tasks.db` (or `SQLITE_PATH`) is used by
  local, Docker and all Node Telegram modes. Cloudflare uses the Durable Object
  SQLite database instead; they are not synchronized.
- Versioned migrations (`schema_migrations`) run automatically on startup; no
  manual migration step is needed. Tables: `tasks`, `task_completions`,
  `task_exclusions`, `task_events`, `task_operations`, `users`,
  `dashboard_messages`, `telegram_inbox`, `telegram_outbox`,
  `telegram_sessions`, `telegram_poll_state`, `worker_state`.
- Existing local data is assigned to the local user; old dedup rows move to
  `telegram_inbox` as `legacy/done`. The latest schema adds
  `dashboard_messages.pending_data` and `telegram_poll_state` for VPS polling.
- Back up the Node `data/` folder (including WAL files) or the Cloudflare
  Durable Object export/PITR. Deleting the data folder resets the app.
- Creating tasks through the API is limited to 10 per minute and 5,000 stored
  tasks per account in `telegram`/`vps` modes; existing data above the cap can
  still be read, ticked and deleted. `PATCH /api/tasks/[id]` accepts `{title}`
  or `{date, done, version?}`; a stale `version` returns `409` and the UI
  reloads. `POST /api/tasks` accepts `Idempotency-Key` so retries after a lost
  response return the same task. Stats ranges over 800 days return 400.

## API

| Endpoint | Description |
| --- | --- |
| `GET /api/health` | Process health check (`{"ok": true}`), public |
| `GET /api/ready` | DB, migrations, config, worker and polling checks; public |
| `POST /api/telegram/session` | Exchange Mini App `initData` for a 12-hour session token |
| `POST /api/telegram/webhook` | Telegram webhook (only `telegram` or VPS webhook; 404 in VPS polling) |
| `GET /api/me` | Current user, settings and server-side "today" |
| `PATCH /api/me` | Update only `{timezone}` and/or `{settings}` in a transaction |
| `GET /api/tasks?date=` | Tasks for a day (`YYYY-MM-DD`, Gregorian), each with `version` |
| `POST /api/tasks` | Create `{title, type, date}`; optional `Idempotency-Key` |
| `PATCH /api/tasks/[id]` | Either `{title}` or `{date, done, version?}`; `409` on stale version |
| `DELETE /api/tasks/[id]?date=&scope=today\|all` | Remove one day or the whole daily series |
| `GET /api/stats?from=&to=` | Per-day `{total, done}` counts over a range (max 800 days) |

Dates in the API are Gregorian `YYYY-MM-DD` keys; the UI converts them to Jalali
for display. "Today" is computed in the stored timezone; daily tasks created
from a past day start today, and from a future day start that day. They never
start in the past.

## Mode switching and interaction rules

- **Local ↔ Telegram/VPS:** local has its own local user and unauthenticated API;
  Telegram/VPS users are separate and authenticate with Telegram sessions. There
  is no automatic copy of local tasks to Telegram users. Configure the target
  mode's variables and restart; run `telegram:setup` once for a Telegram mode.
- **Telegram ↔ VPS (Node, same bot token and database):** the bot key stays the
  same, so dashboard/session rows are compatible. Stop the old process, set the
  new mode/transport and restart. Moving to VPS polling must run
  `npm run telegram:setup` to delete the old webhook; moving to webhook must run
  setup to set it. Never run a poller and a webhook for the same bot token
  simultaneously.
- **VPS polling ↔ VPS webhook:** change `TELEGRAM_VPS_TRANSPORT`, restart, run
  setup again (delete vs set webhook). Data stays in the same `data/tasks.db`;
  pending inbox rows are processed once when the new transport starts.
- **Cloudflare Worker ↔ VPS:** the same token can point to only one webhook or
  poller at a time; stop/disable one before switching. The data stores are
  separate (Durable Object vs `data/tasks.db`) and there is no automatic sync.
  Cloudflare uses `wrangler.jsonc` and `telegram:setup:cf`; VPS uses `.env` or
  shell variables and `telegram:setup`. Move data manually (export/import) if
  needed.
- **Cloudflare Worker ↔ Cloudflare preview:** preview uses `.dev.vars`; its
  storage is preview Durable Object storage, separate from production. Do not
  point a production bot webhook at the preview.

## Troubleshooting

- `503` configuration page or `/api/ready` `config: false`: a required variable
  is missing/invalid or `TASKMAP_MODE` is missing with a connection variable;
  fix the running server's environment and restart. `npm run telegram:setup`
  prints the failed readiness checks.
- `getUpdates: Conflict … while webhook is active` or `terminated by other
  getUpdates request`: a webhook is still active or a second poller is running.
  Run `npm run telegram:setup` in `vps` polling (it deletes the webhook) and
  keep one poller. Never run VPS polling while the Cloudflare webhook is active.
- `getUpdates: Unauthorized` with `:test` in the log: `TELEGRAM_TEST_ENV=1`
  sends every Bot API call to the Telegram test environment
  (`/bot<token>/test/`), which rejects a normal bot token. Set
  `TELEGRAM_TEST_ENV=0` for a real bot and restart.
- `getUpdates: Unauthorized` with a real token: the bot token is wrong or was
  revoked; verify it with @BotFather and upload it again.
- `Server readiness failed … failed checks: polling` no longer happens for a
  temporary polling error; `/api/ready` reports `polling` and `pollingError` as
  information and the server log holds the real message. `failed checks: config`
  means the server environment; `worker` means no worker/heartbeat or a stray
  `TASKMAP_RUNTIME=worker` on a Node run.
- `"next start" does not work with "output: standalone"`: a harmless warning;
  `next start` still serves the app. Use the release package (`./start.sh`) or the
  standalone server for production.
- Mini App does not open: set a public HTTPS `TELEGRAM_WEBAPP_URL`, enable the
  same URL in @BotFather, keep the API on the same origin, and ensure
  `TELEGRAM_INIT_DATA_MAX_AGE` is valid. `http://localhost` is only for local
  testing; Telegram Mini App buttons require HTTPS.
- Sends fail with `403` or a deleted dashboard message: the bot marks the chat
  unavailable, or sends a fresh dashboard message; a fresh `/start` recovers an
  uncertain result. Multiple processes or a duplicate bot token can cause 409.
- FreeMilk preview container data is temporary; use Docker/release with a volume
  or Cloudflare Durable Object for persistent data. Durable Object Free plan has
  daily request/row-write limits; Workers Paid is recommended for production.

## Development

Requirements: Node.js 24+ and npm.

```sh
npm ci               # install dependencies
npm run dev          # start the dev server at http://localhost:3000 (webpack)
```

Other scripts:

```sh
npm run build        # production build (Node standalone output; webpack)
npm run start        # run the production build
npm run typecheck    # tsc for Next and Worker code
npm run test         # node:test (temp SQLite, no real Telegram)
npm run lint         # eslint .
npm run cf:build     # OpenNext Cloudflare build (no deploy)
npm run cf:preview   # local Worker preview with .dev.vars
npm run cf:deploy    # build and deploy to Cloudflare Workers
npm run cf:types    # generate Worker environment types
npm run cf:smoke     # smoke test a local/preview Worker API with a dummy token
npm run telegram:setup # configure commands/menu/webhook (or delete webhook in vps polling)
```

`npm test` covers migrations (fresh/legacy/repeat), callback encoding/limits,
`initData` validation and config errors with temporary SQLite and no real
Telegram calls. CI (`.github/workflows/ci.yml`) runs typecheck, test, lint and
build on pull requests. Live Telegram tests need a real bot token and a public
HTTPS server; they are not part of the unit test suite.

## Releases

Bump `version` in `package.json` (and `package-lock.json`) and push to `main`;
GitHub Actions builds all packages and publishes a Release tagged `v<version>` if
that tag does not exist yet. Pushing a `v*` tag manually also builds and
publishes that tag:

```sh
git tag -a v0.4.0 -m "v0.4.0"
git push origin v0.4.0
```

Assets: `taskmap-windows-x64.zip`, `taskmap-linux-x64.tar.gz`,
`taskmap-macos-x64.tar.gz`. Each contains the Next standalone output, static
assets, a bundled Node.js binary in `runtime/`, and launchers (`start.bat` /
`start.sh`).

## Tech stack

- **Next.js 16.4.6** (App Router, standalone output) + **React 19.2.6**
- **TypeScript 5.9.3**
- **Tailwind CSS v4** with GitHub Primer color tokens as CSS variables
- **better-sqlite3** + **Drizzle ORM** for Node/VPS storage and local mode
- **Drizzle ORM durable-sqlite** + Cloudflare Durable Objects for the Worker
- **Vazirmatn** via `next/font/google` (Arabic subset, real weights)
