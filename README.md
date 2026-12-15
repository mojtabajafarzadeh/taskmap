# TaskMap

A daily task manager with a GitHub-style contribution heatmap — built for the
Persian (Jalali) calendar, with a fully Persian, right-to-left interface.

Tasks are stored locally in SQLite. No account, no cloud sync, no telemetry:
you run the app on your own machine and your data stays there.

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

Tables (`tasks`, `task_completions`, `task_exclusions`) are created
automatically on first run — no migration step needed.

## API

| Endpoint                 | Description                                                       |
| ------------------------ | ----------------------------------------------------------------- |
| `GET /api/health`        | Health check (`{"ok": true}`)                                     |
| `GET /api/tasks?date=`   | Tasks for a day (`YYYY-MM-DD`, Gregorian)                         |
| `POST /api/tasks`        | Create a task `{title, type, date}`                               |
| `PATCH /api/tasks/[id]`  | Set completion `{date, done}`                                     |
| `DELETE /api/tasks/[id]?date=&scope=today\|all` | Remove one day, or the whole series |
| `GET /api/stats?from=&to=` | Per-day `{total, done}` counts over a range                     |

Dates in the API are Gregorian `YYYY-MM-DD` keys; the UI converts them to
Jalali for display. "Today" is the local calendar date of the machine running
TaskMap — the browser and the local server both use local time, never UTC. The
UI refreshes "today" at local midnight and when the tab regains focus. Daily
tasks created from a past day start today; created on a future day, they start
on that day. They never start in the past.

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
