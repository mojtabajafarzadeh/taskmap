# TaskMap

A daily task manager with a GitHub-style contribution heatmap — built for the
Persian (Jalali) calendar, with a fully Persian, right-to-left interface.

In the default **local mode** (no Telegram bot token), tasks are stored locally
in SQLite: no account, no cloud sync, no telemetry — you run the app on your own
machine and your data stays there. In **Telegram mode** (`TELEGRAM_BOT_TOKEN`
set), TaskMap becomes a public multi-user Telegram bot + Mini App; tasks are
stored on your server and isolated per Telegram user (see
[Telegram bot](#telegram-bot-public-multi-user)).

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
- **Standalone releases** — Windows and Linux packages with Node.js bundled;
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

Set `TELEGRAM_BOT_TOKEN` to switch from local single-user mode to Telegram mode.
The API then requires a valid Mini App `initData` (`Authorization: tma <initData>`);
anyone opening the site outside Telegram sees an "open from the bot" screen. Every
Telegram user is registered automatically on first `/start` or Mini App open, and
all tasks/completions/settings are isolated by the verified Telegram user id — no
allowlist. Confirmation is the done tick (`done`); there is no separate approver
role.

### Setup

1. Create a bot with [@BotFather](https://t.me/BotFather) (`/newbot`) and copy its token.
2. Deploy TaskMap on a public HTTPS domain with a persistent disk/volume for SQLite
   (the FreeMilk preview container is temporary and not suitable for real bot data).
3. Set at least:
   - `TELEGRAM_BOT_TOKEN` — bot token (server only; never commit it).
   - `TELEGRAM_WEBHOOK_SECRET` — random secret, only `A-Z a-z 0-9 _ -`, 1–256 chars
     (for example `openssl rand -hex 32`).
   - `TELEGRAM_WEBAPP_URL` — the HTTPS URL of the Mini App (e.g. `https://taskmap.example.com`).
4. Run the setup script once (it sets the webhook with `secret_token`, commands and
   the web_app menu button, then prints `getWebhookInfo`):

   ```sh
   npm run telegram:setup
   # after changing an existing webhook:
   npm run telegram:setup -- --drop-pending
   ```

5. In @BotFather: `/mybots` → your bot → **Bot Settings** → **Configure Mini App**
   → **Enable Mini App**, and set the same `TELEGRAM_WEBAPP_URL`. Keep the Mini App
   on the same domain: Bot API 10.2+ blocks Mini App methods from other origins.
6. Optional: set `TELEGRAM_BOT_USERNAME` (without `@`) so the browser gate can link
   to the bot. Set `TELEGRAM_DEFAULT_TIMEZONE` (default `Asia/Tehran`) and
   `TELEGRAM_INIT_DATA_MAX_AGE` (default `86400` seconds).

Docker example (put an HTTPS reverse proxy in front; Telegram webhooks require
HTTPS on port 443/80/88/8443):

```sh
docker build -t taskmap .
docker run -d --name taskmap --restart unless-stopped -p 8080:8080 \
  -v taskmap-data:/app/data \
  -e TELEGRAM_BOT_TOKEN=... \
  -e TELEGRAM_WEBHOOK_SECRET=... \
  -e TELEGRAM_WEBAPP_URL=https://taskmap.example.com \
  taskmap
```

### Using the bot

- Commands: `/start`, `/today`, `/help`, `/settings`.
- The bot keeps **one dashboard message** per chat and edits it with
  `editMessageText` / `editMessageReplyMarkup`; `/start` edits the existing
  message instead of sending a new one.
- Inline buttons: tick a task = done / undo (this is the confirmation), delete
  with an inline confirmation (one day or the whole series), previous/today/next
  day, stats, refresh, and `web_app` buttons to add a task or open the calendar.
- Inline buttons cannot accept text: full task entry/editing happens in the Mini
  App. The bot also edits the dashboard after Mini App changes (best effort).
- Rapid clicks are coalesced in a per-chat queue and `429 retry_after` is
  respected. If a dashboard message was deleted, the bot sends a fresh one.
- `/help` and `/settings` are shown in the same dashboard message with a back
  button; the bot does not reply with new messages for clicks.

### Authentication, timezone and privacy

- Every Mini App API request sends `Authorization: tma <initData>`. The server
  validates the HMAC-SHA256 signature with `TELEGRAM_BOT_TOKEN`, checks
  `auth_date` age and uses the verified user id (never `initDataUnsafe`).
- Webhook requests must carry `X-Telegram-Bot-Api-Secret-Token` matching
  `TELEGRAM_WEBHOOK_SECRET`; duplicate `update_id`s are ignored.
- Users' timezone is stored in the database. The Mini App syncs the device IANA
  timezone via `PATCH /api/me`; "today" and daily task start dates use the
  stored timezone (not UTC). The bot uses the same timezone.
- Task titles and bot messages pass through Telegram's servers and are stored in
  your SQLite database. To erase a user's data, delete their row from `users`
  (tasks, completions, dashboard messages cascade); there is no in-bot delete-all
  button. Back up the data volume regularly.
- Without `TELEGRAM_BOT_TOKEN`, the app stays in local single-user mode and the
  API is unauthenticated (bind to `127.0.0.1`; do not expose it publicly).

Persian overview, setup checklist and privacy notes:
[docs/telegram-fa.md](docs/telegram-fa.md). The same user-facing guide is
available from the **راهنما** button inside the app and from the bot’s
**📖 راهنمای کامل (Mini App)** button.

## Quick start (release package)

Download the latest release from
[Releases](../../releases) and extract it. Node.js is bundled, so nothing else
is needed.

**Windows**

Double-click `start.bat`, then open <http://127.0.0.1:3100> in your browser.

**Linux**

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
npm run build     # production build (standalone output)
npm run start     # run the production build
npm run typecheck # tsc --noEmit
npm run lint      # eslint .
```

Configuration:

| Variable      | Purpose                                       | Default              |
| ------------- | --------------------------------------------- | -------------------- |
| `SQLITE_PATH` | Path to the SQLite database file              | `./data/tasks.db`    |
| `PORT`        | Dev/production server port                    | `3000` (dev), `3100` (release launchers) |

Tables (`tasks`, `task_completions`, `task_exclusions`, `users`,
`dashboard_messages`, `telegram_updates`) are created/upgraded automatically by
versioned migrations (`schema_migrations`) on startup — no manual migration step
is needed. Existing local data is assigned to the local user.

## API

| Endpoint                 | Description                                                       |
| ------------------------ | ----------------------------------------------------------------- |
| `GET /api/health`        | Health check (`{"ok": true}`), public                             |
| `GET /api/me`            | Current user, settings and server-side "today"                    |
| `PATCH /api/me`           | Update `{timezone, settings}` (timezone is IANA, settings are `intensityMode`/`fixedMax`) |
| `GET /api/tasks?date=`   | Tasks for a day (`YYYY-MM-DD`, Gregorian)                         |
| `POST /api/tasks`        | Create a task `{title, type, date}`                               |
| `PATCH /api/tasks/[id]`  | Set completion `{date, done}`                                     |
| `DELETE /api/tasks/[id]?date=&scope=today\|all` | Remove one day, or the whole series |
| `GET /api/stats?from=&to=` | Per-day `{total, done}` counts over a range (max 800 days)      |

In Telegram mode every API call except `/api/health` and
`/api/telegram/webhook` requires `Authorization: tma <initData>` (a valid
Mini App payload); the webhook requires `X-Telegram-Bot-Api-Secret-Token`.
In local mode there is one local user and no authentication.

Dates in the API are Gregorian `YYYY-MM-DD` keys; the UI converts them to
Jalali for display. "Today" is computed in the user's stored timezone: in local
mode the Mini App/browser syncs the device timezone to the local user, and in
Telegram mode each user has their own stored timezone (default
`Asia/Tehran`). The UI refreshes "today" at local midnight and when the tab
regains focus. Daily tasks created from a past day start today; created on a
future day, they start on that day. They never start in the past.

## Releasing

Bump `version` in `package.json` (and `package-lock.json`) and push to `main`;
GitHub Actions builds both packages and publishes them on a new Release tagged
`v<version>` if that tag does not exist yet. Pushing a `v*` tag manually also
builds and publishes that tag:

```sh
git tag -a v0.2.1 -m "v0.2.1"
git push origin v0.2.1
```

Assets produced per release: `taskmap-windows-x64.zip` and
`taskmap-linux-x64.tar.gz`. Each contains the Next.js standalone output, the
static assets, a bundled Node.js binary in `runtime/`, and launcher scripts
(`start.bat` / `start.sh`).

## Tech stack

- **Next.js 16.4.6** (App Router, standalone output) + **React 19.2.6**
- **TypeScript 5.9.3**
- **Tailwind CSS v4** with GitHub Primer color tokens as CSS variables
- **better-sqlite3** + **Drizzle ORM** for local storage
- **Vazirmatn** via `next/font/google` (Arabic subset, real weights)
