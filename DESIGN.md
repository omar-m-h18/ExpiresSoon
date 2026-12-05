# ExpiresSoon — Design

| | |
|---|---|
| **Author** | Omar |
| **Status** | Current — describes the anonymous demo shipped on `main` |
| **Last updated** | 2026-12-05 |
| **Product stage** | Validation instrument, not the final product |
| **Style** | [Design Docs at Google](https://www.industrialempathy.com/posts/design-docs-at-google/) |

This document records the design of the ExpiresSoon demo and, more importantly,
the trade-offs behind it. It is a living design doc: if a change alters tenancy,
the API contract, or the status model, update this file in the same change.

## 1. Context and scope

ExpiresSoon tracks things that expire — licences, subscriptions, documents,
insurance, warranties — and answers one question in plain language: *what is
about to lapse?* The audience is the owner or operator of a small business who
keeps renewal dates in a spreadsheet, a calendar, a filing cabinet, or their
head.

The repository ships an **anonymous public demo**, not the functional product.
Its job is to put a real operator inside the real workflow, let them feel urgency
computed against the calendar, and collect a demand signal through a waitlist
form. Whether the product becomes hosted accounts, self-hosted software, or both
is deliberately undecided.

**In scope:** the design as shipped on `main` — the React single-page app, the
Express API, the Postgres schema, the anonymous-room model, and the build and
deploy pipeline.

**Out of scope:** the future product (accounts, notifications, billing,
multi-user collaboration), and any claim that the demo measures retention,
revenue, or usage. Those signals do not exist here and must not be implied.

### Constraints

- **Cost:** free or near-free infrastructure. The demo runs on Netlify (static
  web), Render (API), and Neon (Postgres). Cold-visit writes and per-visitor
  storage are therefore budget concerns, not abstractions.
- **Privacy shape:** no accounts, no email capture inside the app, and no
  third-party font or form assets on page load. Fonts are self-hosted; the
  waitlist provider is loaded only when a visitor opens the form.
- **Scale:** a single small API instance. No queue, no cache tier, no
  multi-region story.
- **Team:** one maintainer plus AI-assisted changes. Verification must be cheap
  and automatable, because there is no review bench.
- **Stage:** the demo must be honest about being a demo. It must not dress up
  unbuilt capabilities as product.

## 2. Goals and non-goals

### Goals

- **G1 — Make the calendar legible.** Compute `active` / `expiring_soon` /
  `expired` from the item's expiration date on every read, so the answer is
  always current without a background job.
- **G2 — Let a visitor feel the workflow within one action.** An empty room is
  the default; the first-run experience must lead to a first item without a
  signup wall.
- **G3 — Keep rooms private by construction.** A visitor must not be able to
  read, edit, or reset another visitor's room, and the operator must not need to
  store personal data to achieve that.
- **G4 — Spend nothing on cold visitors.** A visitor who looks and leaves should
  cause no database writes and no seed data.
- **G5 — Keep one contract.** The OpenAPI document is the source of truth for
  the client hooks and the server's Zod schemas.
- **G6 — Be operable and verifiable by one person.** Health checks, structured
  logs, graceful shutdown, a typecheck gate, and CI that exercises a real
  Postgres.
- **G7 — Respect the visitor.** Accessible, mobile-first, reduced-motion aware,
  and free of privacy-leaking defaults.

### Non-goals

These are things that could reasonably be goals but are explicitly not goals
for this stage:

- **Accounts, authentication, and multi-user rooms.** The waitlist form asks
  whether people want them; building them first would invalidate the experiment.
- **Durable storage or backups.** A room is a browser session, not a record.
  Losing it is acceptable and is communicated as such.
- **Email, push, or calendar notifications.** Reminder delivery is a product
  hypothesis, not a demo feature.
- **Billing, plans, or pricing.** There is no price and no plan.
- **Horizontal scaling and high availability.** One API instance is an accepted
  single point of failure.
- **Localization.** The interface is English-only for now; Arabic/RTL is a
  roadmap item, not a current requirement.
- **Native apps and a public third-party API.** The web demo is the whole
  surface.

## 3. System context

```mermaid
flowchart LR
  V[Visitor browser] -->|HTTPS| N[Netlify static SPA]
  N -->|"/api/* proxy"| R[Render Express API]
  R -->|SQL over TLS| P[(Neon Postgres)]
  V -.->|"opens waitlist"| T[Tally.so form]
  G[GitHub Actions] -->|"deploy on main"| N
  G -->|"ephemeral Postgres 16"| C[(CI database)]
```

| Component | Responsibility |
|---|---|
| `artifacts/expiry-tracker` | React 19 + Vite 7 SPA, Tailwind 4, Wouter, TanStack Query v5 |
| `artifacts/api-server` | Express 5 API on Node 24, Pino logging, Drizzle access |
| `lib/db` | Drizzle schema and `pg` pool; fails fast without `DATABASE_URL` |
| `lib/api-spec` | OpenAPI 3.1 contract and Orval codegen |
| `lib/api-zod` / `lib/api-client-react` | Generated server schemas and client hooks (never hand-edited) |
| Netlify | Static hosting and `/api/*` reverse proxy |
| Render | API process |
| Neon | Managed Postgres |
| Tally.so | Hosted waitlist form, lazily injected |

The SPA and API share an origin in production because Netlify proxies `/api/*`
to Render. That keeps the session cookie first-party and removes CORS from the
normal request path. In development there is no Vite proxy, so the SPA must be
given `VITE_API_BASE_URL` explicitly.

## 4. Design overview

The system is a small, contract-first monorepo:

```text
lib/api-spec/openapi.yaml
        │  Orval
        ├──────────────► lib/api-zod          (server request/response schemas)
        └──────────────► lib/api-client-react (client hooks + fetch mutator)
                                 │
artifacts/expiry-tracker ────────┘        artifacts/api-server
        React SPA                         Express routes → repository → Postgres
```

The important boundaries:

- The **browser never talks to Postgres** and holds no authoritative state. URL
  query parameters hold filters; TanStack Query holds server state.
- **Every item query is scoped by `ownerId`**, derived only from a signed cookie.
  There is no endpoint that accepts an owner identifier from the client.
- **Status is derived, never stored**, in one module used by every read path.
- **Seed data is opt-in.** New rooms are empty; the only writer of sample items
  is an explicit reset endpoint.

### Request lifecycle

```mermaid
sequenceDiagram
  participant B as Browser
  participant N as Netlify
  participant A as Express
  participant D as Postgres
  B->>N: GET /api/items
  N->>A: proxy
  A->>A: requireSession: verify or mint signed cookie
  A->>A: rate limit by IP
  A->>D: SELECT ... WHERE owner_id = req.ownerId
  D-->>A: rows
  A->>A: enrichItem: compute status per row
  A-->>B: JSON with derived status and days_remaining
```

Middleware order matters and is fixed in `artifacts/api-server/src/app.ts`:
`trust proxy` → Helmet → CORS → JSON body parser → cookie parser →
`requireSession` → global `/api` limiter → root health check → API router →
central error handler.

## 5. Detailed design

### 5.1 Anonymous rooms and tenancy

A room is a UUID stored in the `expiresoon_demo` cookie. The cookie is:

- **Signed:** `<uuid>.<base64url HMAC-SHA256>`; verification uses a
  constant-time comparison and rejects malformed values.
- **`HttpOnly` and `SameSite=Lax`:** script cannot read it, and cross-site form
  posts do not carry it.
- **`Secure` in production.**
- **A session cookie:** no `Max-Age` or `Expires`; the room ends when the
  browser session ends.

In production the API refuses to boot without `SESSION_SECRET`. Development and
test use a fixed insecure fallback so local setup stays trivial. Rotating the
secret invalidates every existing room; each environment gets its own.

`requireSession` does **no database work and no seeding**. It verifies the
cookie or mints a new one, sets `req.ownerId`, and continues. This is the core
cost decision: an anonymous cold visit costs zero writes. The price is that the
demo cannot recover a room if the cookie is cleared, and a shared browser shares
a room. Both are acceptable for a disposable demo.

`ownerId` is the tenancy key for every row. The repository interface
(`IItemsRepository`) accepts it on every method; there is no unscoped read or
write in the API. Forging a room requires forging the HMAC, not guessing a UUID.

### 5.2 Data model and repository

`items` is intentionally small:

| Column | Type | Notes |
|---|---|---|
| `id` | `text` PK | UUID generated in Postgres |
| `owner_id` | `text` NOT NULL | Room key; every query filters on it |
| `title` | `text` NOT NULL | Required display name |
| `category` | `text` NULL | Free-form grouping |
| `expiration_date` | `date` (string mode) | Calendar date, no time |
| `notes` | `text` NULL | Optional detail |
| `created_at`, `updated_at` | `timestamptz` | Server defaults |

One composite index, `(owner_id, expiration_date)`, serves the list and
dashboard paths. Search is `ILIKE '%term%'` and cannot use a B-tree index; it is
bounded instead by the per-room cap and the client debounce. The LIKE pattern is
escaped so `%`, `_`, and `\` are literal.

The repository returns plain objects and maps rows to the snake_case API shape.
Status filtering happens **in memory** after the owner-scoped query, because
status is not a column. With a 10-item cap this is cheaper than adding a
generated column or a background updater; the trade-off would change at a
larger per-room limit.

The `leads` table exists in the schema but no route is mounted; lead capture is
delegated to Tally. The table is retained for a possible first-party form, but
it is not part of the live contract.

### 5.3 Reset and seeding

`POST /api/session/reset` is the only path that writes sample data. It:

1. Is rate-limited per IP.
2. Allocates a new room ID, so the old room's rows are never reused for the
   new room.
3. Deletes the old room's rows and inserts four today-relative sample items in
   one transaction.
4. Takes `pg_advisory_xact_lock(hashtext(ownerId))` and re-checks inside the
   transaction, so duplicate concurrent resets cannot double-seed.
5. Sets the new cookie only after the transaction commits.

Duplicating the seed operation is guarded in-process as well. The in-process
guard is an optimisation; the advisory lock is the correctness mechanism.

### 5.4 Status engine

`computeStatus(expirationDate)` is the single definition of urgency:

```text
days_remaining = round((expiry_at_utc_midnight - today_at_utc_midnight) / 86_400_000)
expired        when days_remaining < 0
expiring_soon  when 0 <= days_remaining <= EXPIRING_SOON_DAYS
active         otherwise
```

- `EXPIRING_SOON_DAYS` defaults to 30 and is environment-configurable.
- `EXPIRING_THIS_WEEK_DAYS` defaults to 7 and drives only the dashboard's
  "this week" bucket.
- The day delta is computed from UTC midnights built out of local calendar
  components, so a DST transition or server timezone cannot shift the boundary
  by a partial day.
- `enrichItem` maps a database row to the API shape and appends `status` and
  `days_remaining`.

Because status is derived, there is no scheduled job, no stored status to drift,
and no write on read. The API summary derives counts from the same function, so
the list and the dashboard cannot disagree.

**Failure mode:** `computeStatus` is not a validator. An invalid string yields
`NaN` days, every comparison is false, and the item would read as `active`.
The API therefore validates the date at the boundary (`isValidDateOnly` rejects
impossible dates such as `2026-02-31`, which `Date.parse` would silently roll
over). Any future caller must go through that boundary.

### 5.5 API surface

| Method | Path | Behaviour |
|---|---|---|
| `GET` | `/healthz`, `/api/healthz` | Liveness; the root route sits outside the limiter |
| `GET` | `/session` | Confirms the signed session layer is alive |
| `POST` | `/session/reset` | Rotates room, replaces contents with 4 samples |
| `GET` | `/items` | Filters: `search`, `status`, `sort=asc\|desc` |
| `POST` | `/items` | `201`; `409` when the room cap is reached |
| `GET` | `/items/summary` | Status counts plus `expiring_this_week` |
| `GET` | `/items/:id` | Owner-scoped; `404` otherwise |
| `PATCH` | `/items/:id` | Partial update; `400` on empty updatable set |
| `DELETE` | `/items/:id` | `204` with no body |

Notes and accepted trade-offs:

- `/items/summary` is registered before `/items/:id`; otherwise `"summary"`
  would be parsed as an ID.
- `POST /items` is capped at `MAX_ITEMS_PER_OWNER` (default 10). The count check
  is a soft cap: two exact-concurrent creates can both pass. The goal is abuse
  bounding, not exact accounting.
- Request bodies and query parameters are validated by generated Zod schemas,
  plus hand-written field checks the generated schemas do not express (real
  calendar date, field lengths, search length).
- The delete path returns an empty `204`; the generated fetch mutator
  special-cases `204`/`205` instead of calling `response.json()`.
- Errors are centralised: known 4xx statuses pass through, unknown failures
  become `500` with a generic body; 5xx are logged at `error`, 4xx at `warn`.
- **Known contract drift:** the spec still declares an unmounted `/leads` path,
  documents the reset endpoint at a different path than the server implements,
  and includes `ownerId` in `SessionInfo` while the server deliberately omits
  it. The code is authoritative; the next contract change should reconcile
  these.

### 5.6 Web client

Routes are flat and explicit: `/` (landing), `/demo` (dashboard),
`/demo/items`, `/demo/items/new`, `/demo/items/:id/edit`, and a catch-all.
Nested routes were avoided because Wouter's fall-through made the demo shell
harder to reason about.

- **Data layer:** Orval-generated TanStack Query hooks call `/api` through one
  `customFetch` mutator that sends `credentials: "include"`, aborts after 60
  seconds, retries once only on a quick network failure (Render cold start),
  and never retries an HTTP error or a consumed timeout.
- **URL as state:** the status filter is read from `?status=` and re-synced on
  navigation; search input is debounced by 300 ms before querying, because each
  term runs an unindexed scan.
- **Empty rooms:** the first-run experience is a three-step tour — pick a
  preset, watch the status badge change, add a first item. Dismissal is stored
  in `sessionStorage` with a replay link. The reset endpoint exists, but the
  sample-data button is currently concealed; a cold room stays empty.
- **Rendering:** loading and error states are explicit (skeletons, retry
  actions); the theme defaults to light and only switches to dark on an
  explicit stored preference; motion is disabled under
  `prefers-reduced-motion`; status is never conveyed by colour alone.
- **Assets:** DM Sans and Outfit are self-hosted. The Tally embed is injected
  only when a waitlist CTA is activated, so a passive visit makes no request to
  a third party.

### 5.7 Limits and abuse control

All limits live in `artifacts/api-server/src/config/index.ts`:

| Limit | Default | Scope |
|---|---|---|
| `MAX_ITEMS_PER_OWNER` | 10 | Per room; `409` beyond |
| `RATE_LIMIT_MAX_GLOBAL` | 300 | Requests per IP per 60 s across `/api` |
| `RATE_LIMIT_MAX_RESET` | 10 | Session resets per IP per 60 s |
| `RATE_LIMIT_MAX_ITEM_WRITES` | 60 | Item creates per IP per 60 s |

The limiter is a hand-rolled fixed-window map keyed on `req.ip`, with a 50k-key
cap and periodic sweep. It is **in-process**, so behind N replicas the effective
limit is N×. It is correct only because `trust proxy` is set to exactly `1`:
adding or removing a proxy hop would either collapse all clients into one
bucket or make `X-Forwarded-For` spoofable.

### 5.8 Build, deployment, and verification

- **Web:** Netlify runs the Vite build for `@workspace/expires-soon` and
  publishes `artifacts/expiry-tracker/dist/public`. `_redirects` proxies
  `/api/*` to the Render host and falls back to `index.html` for SPA routes.
- **API:** Express on Render. Neon provides Postgres over TLS; TLS verification
  is on by default and can be disabled explicitly for a provider that requires
  it. The process handles `SIGTERM`/`SIGINT` by draining for up to 10 seconds
  and closing the pool.
- **CI:** GitHub Actions on Ubuntu 24.04 and Node 24 runs typecheck, applies
  the Drizzle schema to an ephemeral Postgres 16, then runs Vitest. DB-backed
  suites are gated on `RUN_DB_TESTS=1` and a real `DATABASE_URL`; the CI job
  sets both.
- **Deploy gate:** on `main` only, after tests pass, Netlify deploys with a
  stale-bundle tripwire, a short CDN wait, a live bundle comparison, and a
  `/api/session` probe. The job is configured to fail rather than silently pass
  when deploy credentials are missing.
- **Primary local gate:** `pnpm run typecheck`. There is no linter or formatter.
  Unit and DB-backed Vitest suites cover the API; there is no browser E2E job.

## 6. Key trade-offs

| Decision | Alternative | Why this wins here | Cost accepted |
|---|---|---|---|
| Signed-cookie anonymous rooms | Accounts with email signup | No PII, no auth surface, no support burden, and a visitor reaches the workflow immediately | Rooms are disposable and per-browser; no cross-device state |
| Status derived per read | Stored status + scheduled recompute | Always correct; no job, no drift, no write amplification | Small CPU cost per request, in-memory status filtering |
| Empty rooms by default | Seed every new room | Zero writes for cold visitors, which is the free-tier constraint | First-run experience must carry onboarding |
| Postgres + Drizzle | Embedded SQLite or an ORM-less query layer | Managed durability, relational scoping, typed schema, free Neon tier | Network cold starts and a DB dependency |
| OpenAPI-first codegen | Hand-written shared TypeScript types | One contract for server validation and client hooks | Codegen step, generated-file discipline, occasional drift |
| Static SPA + Netlify proxy | SSR or separate API origin | Cheapest hosting; first-party cookie; no CORS in production | Proxy file is a deployment coupling; SPA needs JS |
| In-process fixed-window limiter | Redis or edge rate limiting | No extra service to run or pay for | Only correct at one replica; `trust proxy` must stay exact |
| 10-item room cap | Unlimited demo data | Bounds abuse, storage, and unindexed search cost | Limits how much a serious evaluator can model |
| Self-hosted fonts and lazy Tally | CDN fonts and a static form script | Passive visits leak nothing to third parties | More asset plumbing; a deliberate form interaction is required |

## 7. Alternatives considered

These were documented decisions, not hypotheticals. The decision log is
`decision documentation.md`; UI alternatives with reasons live in
[`ROADMAP.md`](ROADMAP.md).

- **Auto-seed every new room** — rejected. It turns every cold visit into
  writes against a free-tier database. The follow-on idea of a
  `SEED_SAMPLE_DATA` environment flag was also rejected: as the log puts it, "a
  flag is a way to forget", and two code paths would diverge. Instead, seeding
  lives behind an explicit reset endpoint, and the seed module is isolated so it
  does not become part of the room contract.
- **A first-party waitlist backed by `/api/leads`** — rejected for this stage.
  The `leads` table and the spec path remain, but the live flow uses Tally: no
  email storage, no unsubscribe/retention obligations, and the form can change
  without a deploy. The cost is a third-party dependency at the moment of
  conversion.
- **Room cleanup now** — deferred. Storage is cheaper than the write compute
  that would be needed to find and delete idle rooms, and cleanup is the easiest
  place to cause data loss. The accepted risk is unbounded accumulation of
  abandoned rows.
- **Shipping self-hosting now** — deferred. The schema, status engine, and UI
  are intended to port; the anonymous-room and cookie layer is not. Building the
  self-hosted packaging before demand is proven would harden the wrong surface.
- **Keeping the sample-data button visible** — rejected for now. It competed
  with the first-run tour and encouraged browsing examples instead of adding a
  real item. The endpoint remains for tests and future onboarding.
- **UI patterns** — asymmetric radii, scroll-snap dashboards, a split add/edit
  form, a restructured tour, and a dashboard chart were each considered and
  rejected; `ROADMAP.md` records the reasons. They are omitted here because they
  do not change the system's contract, tenancy, or cost model.

## 8. Cross-cutting concerns

### Security

- Room integrity rests on an HMAC-signed cookie, verified in constant time; the
  signing secret is mandatory in production.
- Every repository method takes `ownerId`; there is no client-supplied owner
  parameter and no unscoped query.
- Helmet sets security headers; production CORS is restricted to
  `FRONTEND_URL`, and the API refuses to start if it is missing.
- Inputs are validated twice: generated Zod schemas for shape, hand-written
  checks for calendar validity and lengths. LIKE input is escaped.
- The per-IP limiter and room cap bound abuse, with the single-replica and
  `trust proxy` caveats noted above.
- No authentication exists by design. The demo must not be treated as a store
  of sensitive records; the room model is the security boundary.

### Privacy

- No accounts, no email in the app, and no analytics or tracking dependency.
  A room contains the visitor's item data plus a random room ID, and is
  disposable.
- Fonts are self-hosted; the Tally embed is loaded on interaction, so a passive
  page view makes no request to Tally or a font CDN.
- The waitlist form states its purpose next to the CTA and collects only an
  email.
- **Open gaps:** there is no privacy policy or terms page, no documented
  retention/erasure procedure, and no DPAs/SCCs for the hosting and form
  providers. These are tracked in `ROADMAP.md` and must close before the demo is
  presented as a data-holding product.

### Reliability and observability

- `/healthz` is available at the root and under `/api`; the root route is
  outside the limiter so frequent probes do not consume the budget.
- Pino emits structured logs; 5xx responses are logged with the error object,
  4xx at `warn`.
- The DB pool fails fast without `DATABASE_URL` and has connection, query, and
  idle timeouts, so a dead database errors instead of hanging.
- Graceful shutdown drains in-flight work and closes the pool; Render sends
  `SIGTERM` on every deploy.
- The client retries exactly once on a quick network failure, covering Render
  cold starts without duplicating writes or retrying HTTP errors.
- **No APM, tracing, or alerting** is configured. At this stage, logs and the
  health probe are the observability budget.

### Accessibility

- Semantic HTML, keyboard-reachable controls, visible focus, and WCAG AA
  contrast for text and status colours.
- Status is always paired with a word or icon; colour alone is never the signal.
- Motion respects `prefers-reduced-motion` (the loading spinner is exempt).
- The layout is mobile-first; the demo is usable without a mouse.

### Performance and cost

- The 10-item cap bounds every owner-scoped query and the unindexed search
  scan; the client debounces search by 300 ms.
- Status computation is O(items) per request with a 10-item ceiling.
- Static assets are served by Netlify's CDN; the API is the only dynamic hop.
- Cold starts are treated as a normal condition: retry once in the client,
  health checks for probes, no server-side warm-up machinery.

### Testing and verification

- `pnpm run typecheck` is the primary gate. It builds referenced projects and
  typechecks every package.
- Vitest covers status computation, validation, repository behaviour, routes,
  and session signing; DB-backed suites are opt-in locally and always on in CI.
- CI applies the schema with `drizzle-kit push` against a fresh Postgres 16.
- There is no linter, formatter, or browser E2E suite. For UI changes, manual
  verification and the deploy smoke checks are the safety net.

## 9. Risks and open questions

| Risk | Impact | Current mitigation / status |
|---|---|---|
| In-process rate limiter | Limits multiply by replica count; memory is per instance | Accepted while single-replica; do not scale out without replacing it |
| `trust proxy = 1` | A changed proxy topology breaks IP keying or enables spoofing | Documented; revisit with any hosting change |
| Rooms are not durable | Clearing cookies or rotating `SESSION_SECRET` loses data | Accepted and communicated; demo data is disposable |
| No migration files | `drizzle-kit push` mutates the live schema; a bad change is hard to roll back | Accepted at current size; introduce migrations before the schema grows |
| Contract drift | Generated clients and docs can disagree with the server | Code is authoritative; reconcile the spec before the next contract change |
| Fail-open date parsing | Invalid dates could be classified as `active` | Route-level validation rejects them; future callers must not bypass it |
| Search is unindexed | Cost grows with rows and term length | Bounded by cap and 200-character limit; no `pg_trgm` yet |
| Deploy configuration lives outside the repo | Netlify proxy target and Render/Neon settings can drift unnoticed | Deploy job probes the live site; `_redirects` is the visible source |
| Privacy compliance gaps | Cannot present the demo as a data-holding product yet | Tracked in `ROADMAP.md`; waitlist uses Tally |
| Demo cap of 10 items | A serious evaluator cannot model a full portfolio | Hypothesis under test; the waitlist asks whether more is needed |

Open questions, deliberately unresolved:

- Does the demand signal justify accounts, self-hosting, or both? The demo is
  designed not to presume an answer.
- Which notification channel (email, calendar, push) is the real product, if
  any?
- What retention and erasure policy applies once rooms or leads become durable?
- Does the name survive beyond the validation stage?

## 10. Status and next steps

The design on `main` is implemented and deployed as the anonymous demo. This
document is the entry point for the thinking behind it; setup and commands live
in [`README.md`](README.md) and [`AGENTS.md`](AGENTS.md), operational context in
[`KNOWLEDGE.md`](KNOWLEDGE.md), product intent in
[`artifacts/expiry-tracker/PRODUCT.md`](artifacts/expiry-tracker/PRODUCT.md),
and planned work plus rejected UI approaches in [`ROADMAP.md`](ROADMAP.md).

Before changing tenancy, the API contract, or the status model, update this
document in the same change. If a future decision supersedes a section, add the
replacement and link it here rather than silently rewriting history.

## References

- Malte Ubl, [Design Docs at Google](https://www.industrialempathy.com/posts/design-docs-at-google/)
- [`README.md`](README.md) — setup, commands, API table
- [`AGENTS.md`](AGENTS.md) — repository conventions and gotchas
- [`KNOWLEDGE.md`](KNOWLEDGE.md) — architecture and operations notes
- [`ROADMAP.md`](ROADMAP.md) — planned work and rejected approaches
- [`decision documentation.md`](decision%20documentation.md) — numbered decisions
- [`lib/api-spec/openapi.yaml`](lib/api-spec/openapi.yaml) — the contract
- [`artifacts/expiry-tracker/PRODUCT.md`](artifacts/expiry-tracker/PRODUCT.md) — product intent and constraints
