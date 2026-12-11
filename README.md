# ExpiresSoon

ExpiresSoon helps UAE small businesses and their HR, PRO and admin staff track licence, visa, insurance, subscription, warranty and document expiry dates — free browser demo, no accounts, no outbound reminders.
Each item has a title, category, expiration date, and notes. Status (*Active* /
*Expiring Soon* / *Expired*) is computed on every request, never stored.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Live demo:** https://expiressoon.netlify.app

Status: demo / not under active development — early-access interest form only.

![ExpiresSoon dashboard (live demo, built-in sample items)](artifacts/expiry-tracker/public/screenshot.png)

## Who it is for / not for

For UAE small businesses and HR, PRO, and admin staff tracking licences, visas,
insurance, and documents — anyone who needs to see at a glance what is active,
expiring soon, or already expired.

Not for teams: there are no accounts or sharing, and ExpiresSoon sends no
outbound reminders or emails. What you get instead is a dashboard that surfaces
urgency — a "needs attention" queue and an "expiring this week" spotlight —
whenever you open it.

## FAQ

**How do I track a licence expiry?**
Add an item with a title, category, expiration date, and optional notes — for
example, your trade licence with its expiry date. ExpiresSoon computes its
status (Active / Expiring Soon / Expired) fresh on every request, so the
dashboard always shows days-remaining truth without a stored status you have
to maintain yourself.

**Will it remind me before something expires?**
No — ExpiresSoon sends no outbound reminders, emails, or alerts today.
Instead, open the dashboard and its needs-attention queue lists overdue and
upcoming items first, while the expiring-this-week spotlight highlights what's
due next. Checking the demo regularly is how you stay ahead; automated alert
delivery is a waitlist topic, not a shipped feature.

**Can my team share one tracker?**
Not yet. There are no accounts and no team sharing: every visitor gets a
private, anonymous room via an HMAC-signed cookie, capped at ten items by
default. That keeps the demo instant and signup-free, but it means one room
per browser session. If multi-user sync ever launches, the early-access
waitlist is where interest is collected.

**What does it cost?**
The live demo is free to use — no signup, no payment. The source code is MIT
licensed, so you can also run your own copy from this repository. There is no
paid plan, support tier, or hosted subscription today; the only ask is
optional: join the early-access waitlist if you want launch updates.

**Where does my data live?**
In a private, ephemeral demo room on the server, identified only by an
HMAC-signed cookie in your browser — no account, no email, no signup. Your
items are scoped to that room, and the API validates the signed session on
every request. Treat the demo as a sandbox for trying the workflow, not
long-term storage.

**Why not just use a spreadsheet?**
A spreadsheet can list dates, but you must maintain the status yourself —
formulas, conditional formatting, sorting by urgency. ExpiresSoon derives
Active / Expiring Soon / Expired status at query time and surfaces it as
dashboard counts, a needs-attention queue, an expiring-this-week spotlight,
plus debounced search and URL-synced status tabs, all computed fresh on every
request.

**What can I track, and which categories are there?**
Anything with an expiry date: licences, visas, insurance, subscriptions, warranties,
documents, software, or health-related items. Categories are free-form, so type your
own or pick a suggestion such as Documents, Subscriptions, Insurance, Software,
Warranties, or Health, then add a title, expiration date, and optional notes for
context.

**Is my demo room private on a shared browser? What does Start fresh do?**
Your room is identified only by a signed cookie in this browser, with no account or
email, so use Start fresh on a shared browser when you finish. That control clears
your room and session; simply refreshing retains the room by design. Do not enter
sensitive or confidential information into the demo.

**Is ExpiresSoon production-ready or actively maintained?**
No. ExpiresSoon is a free browser demo, not a production-ready service, and it is not
under active development. Use it to try the expiry-tracking workflow, and run the
MIT-licensed source yourself if you need control, but expect an ephemeral demo room,
no support tier, and no commitment to ongoing maintenance or fixes.

**How is this different from dedicated UAE compliance tools?**
Dedicated UAE compliance tools are alternatives for teams needing capabilities this
demo does not offer, such as outbound alerts, accounts, sharing, or durable storage.
ExpiresSoon instead fills a simple gap: instant, signup-free expiry status computed
automatically, with a needs-attention queue. See the comparison below for an honest
fit check.

## Spreadsheet or ExpiresSoon?

| Need | Spreadsheet | ExpiresSoon (demo) |
|---|---|---|
| Expiry status derived automatically | No — you maintain formulas/formatting | Yes — Active / Expiring Soon / Expired computed on every request |
| Needs-attention queue / expiring spotlight | Manual sorting by urgency | Yes — needs-attention queue and expiring-this-week spotlight |
| No signup | Yes, if your file is local | Yes — anonymous, signup-free demo room |
| Free / MIT demo | Depends on your tool | Yes — free demo, MIT-licensed source |
| Outbound reminders/alerts | No automatic delivery by default | No |
| Team accounts/sharing | Depends on the tool you choose | No — no accounts or sharing |
| Durable long-term storage | Your own file and backups | No — ephemeral demo room |
| Active maintenance / production support | Depends on your tool/provider | No — demo, not under active development |

For teams needing the missing capabilities above, dedicated UAE compliance tools such as sanad (document-expiry & compliance tracker for UAE companies) and wajib (UAE compliance/deadline engine) are alternatives to consider.

## What it does

- Full CRUD over tracked items.
- Status derived at query time: expired (< today), expiring soon (<= 30 days, configurable), active otherwise.
- Dashboard with status counts, a "needs attention" queue, and an "expiring this week" spotlight.
- Debounced search (title/category) and URL-synced status tabs.
- 3-step interactive first-run tour on an empty room.
- Light/dark theme, mobile-first layout.
- OpenAPI-first: one spec, generated client hooks and Zod schemas.
- Anonymous demo: an HMAC-signed cookie maps each visitor to a private, ephemeral room. No accounts.
- Early-access waitlist via a Tally.so modal.

## Stack

| Layer | Choice |
|---|---|
| Frontend | React 19, Vite 7, Tailwind 4, Wouter, TanStack Query v5 |
| Forms | React Hook Form + Zod |
| API | Express 5 on Node 24 (ESM), Pino logging |
| Database | PostgreSQL + Drizzle ORM |
| Contract | OpenAPI 3.1 |
| Monorepo | pnpm workspaces |

## Run it

Requires Node 24+, pnpm 10.30.3 (via Corepack), and a PostgreSQL server (CI runs Postgres 16).

```bash
git clone https://github.com/omar-m-h18/ExpiresSoon
cd ExpiresSoon
pnpm install
pnpm --filter @workspace/db run push
```

Config is read from `process.env` (there is no dotenv). See `.env.example`. Minimum:

```bash
export DATABASE_URL="postgresql://postgres:password@localhost:5432/expiresoon"
export PORT=3001
```

In production also set `SESSION_SECRET` (generate with `openssl rand -base64 32`) and
`FRONTEND_URL` — the API refuses to start without them.

Two terminals:

```bash
# API
pnpm --filter @workspace/api-server run build
NODE_ENV=development pnpm --filter @workspace/api-server run start

# Web (port 3000)
export VITE_API_BASE_URL="http://localhost:3001"   # required: there is no Vite dev proxy
pnpm --filter @workspace/expires-soon run dev
```

On Windows/PowerShell the API `dev` script fails (it uses bash `export`) — build
then `start`, setting `$env:NODE_ENV="development"` first.

## Verify

```bash
pnpm run typecheck                                # primary gate; there is no linter or formatter
pnpm --filter @workspace/api-server test          # Vitest
RUN_DB_TESTS=1 DATABASE_URL="postgresql://..." \
  pnpm --filter @workspace/api-server test        # DB-backed suites; without this they skip
```

## Deploy

- Web: static Vite build on Netlify (`netlify.toml`); `public/_redirects` proxies `/api/*` to the API so there is a single origin.
- API: Express on Render.
- DB: Neon serverless Postgres.
- CI (`.github/workflows/ci.yml`): typecheck -> drizzle push -> Vitest, then a Netlify deploy on `main` only.

## API

Base path `/api`. Contract: `lib/api-spec/openapi.yaml`.

| Method | Path | Notes |
|---|---|---|
| GET | `/healthz` | Also served at root `/healthz`. |
| GET | `/session` | Confirms the session layer is alive (the signed cookie is validated on every request). |
| POST | `/session/reset` | Clears the room, writes 4 sample items. |
| GET | `/items` | Filters: `search`, `status`, `sort`. |
| POST | `/items` | Capped at `MAX_ITEMS_PER_OWNER` (default 10) -> 409 when full. |
| GET | `/items/summary` | Status counters. |
| GET/PATCH/DELETE | `/items/:id` | DELETE returns 204. |

Regenerate the client and Zod schemas:
`pnpm --filter @workspace/api-spec run codegen`.

## Layout

```
ExpiresSoon/
├── artifacts/
│   ├── api-server/       # Express 5 API         (@workspace/api-server)
│   └── expiry-tracker/   # React + Vite SPA      (@workspace/expires-soon)   <- legacy folder name
├── lib/
│   ├── api-spec/         # openapi.yaml (source of truth)
│   ├── api-zod/          # generated Zod schemas
│   ├── api-client-react/ # generated TanStack Query hooks
│   └── db/               # Drizzle client + schema
├── docs/archive/         # finished point-in-time records
├── AGENTS.md             # commands + gotchas for coding agents
├── KNOWLEDGE.md          # architecture and operations
├── ROADMAP.md            # planned work + rejected approaches
├── CONTRIBUTING.md       # how to contribute
├── CHANGELOG.md          # notable changes, newest first
└── decision documentation.md   # ADR log
```

## Read next

- `AGENTS.md` — repo commands, package names, gotchas (start here if you are an agent).
- `KNOWLEDGE.md` — architecture, demo model, hosting, CI.
- `ROADMAP.md` — planned work and deliberately rejected ideas.
- `CONTRIBUTING.md` — how to contribute.
- `README.STE100.md` — technical specification and user manual (ASD-STE100).

## License

MIT (c) ExpiresSoon Contributors
