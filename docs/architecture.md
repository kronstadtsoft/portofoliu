# System reference

How Portofoliu is put together: the five workers, the Cloudflare resources they bind, the
public CMS origin and its limits, the deploy order, and the production secrets. The
[README](../README.md) is the short version and carries the procedures to
[run it locally](../README.md#run-it-locally) and to
[self-host it](../README.md#self-host-on-your-own-cloudflare-account). The app READMEs and the
rest of `docs/` go deeper on each part.

## Architecture

```
 browser ──▶ portfolio-web ──CMS──▶ portfolio-cms ──▶ D1 (portfolio-db-eu)
                  │                   ▲  ▲  │      ──▶ R2 (artifacts, erasure ledger)
                  │ PRICES            │  │  └─MCP (GrantErasure)─▶ portfolio-mcp
                  ▼                   │  │
          portfolio-prices ──CMS──────┘  └──CMS── portfolio-mcp ◀── MCP client
             │       │                         (as the member, with their key)
             │       └─BACKUP (/watchdog)─▶ portfolio-backup ──D1 REST export──▶ R2 (backups)
             ▼
   Yahoo Finance, quote.cnbc.com, bvb.ro, api.gold-api.com   (quotes)
   frankfurter.dev, then open.er-api.com                     (FX)
```

`portfolio-cms` is the only worker that binds D1 and the uploads bucket, and the only one that
reads or writes the ledger. `web`, `mcp` and `prices` reach it over service bindings, so none of
them holds a database credential. The other R2 bindings are narrow: `cms` and `backup` both bind
the erasure ledger, `backup` binds the backup bucket, and `prices` binds its own operations
bucket. `backup` reaches D1 only through Cloudflare's REST export API, with its own token.

Outbound traffic to the price sources comes from `prices`, and from `cms` when it checks a new
`holdings.symbol` against the same source chain (`@portfolio/shared/quotes`).
`web` asks Yahoo's search alone, when a member looks for a share or fund by name or has an
import find the symbols of its ISINs
(`@portfolio/shared/instruments`, which keeps the price sources out of its bundle).

| Worker             | Host                                                | Source        |
| ------------------ | --------------------------------------------------- | ------------- |
| `portfolio-web`    | <https://portofoliu.app> (`WEB_ORIGIN`)             | `apps/web`    |
| `portfolio-cms`    | <https://cms.portofoliu.app> (`CMS_ORIGIN`)         | `apps/cms`    |
| `portfolio-mcp`    | <https://mcp.portofoliu.app> (`MCP_ORIGIN`)         | `apps/mcp`    |
| `portfolio-prices` | <https://prices.portofoliu.app> (`PRICES_ORIGIN`)   | `apps/prices` |
| `portfolio-backup` | <https://backup.portofoliu.app> (`BACKUP_ORIGIN`)   | `apps/backup` |

The origins are constants in `packages/shared/src/types.ts`. Every worker is a Workers Custom
Domain, declared as `routes` in its own `wrangler.jsonc`; Cloudflare creates the DNS record and
the certificate on deploy. Every worker sets `"workers_dev": false`, so its `*.workers.dev`
address answers 404. That matters for the session: the cookie is `__Host-` prefixed, and a
second entrance on a public suffix would mint sessions there. The choice of hosts is recorded in
[ADR-008](adr/008-five-hosts-and-the-registry-listing.md).

`web` sits on the apex and `cms` on a subdomain, and the session design does not depend on
that. `portfolio-web` issues `__Host-payload-token`, whose prefix forbids a `Domain` attribute
and pins the cookie to the apex alone; the browser never sends it to the CMS host, and the CMS
never sees a member's browser cookie. `web` forwards the token itself, over the service
binding, as `payload-token`. Payload's own cookie config leaves `domain` unset for the same
reason: setting it would widen the CMS session across the registrable domain and buy nothing.

`.app` is on the HSTS preload list, so browsers refuse plaintext to these hosts before a request
is made. The workers send the HSTS header as well, for clients without the preload list and for
a copy on another domain.

The admin panel at `/admin` on the CMS host is the owner's door and nothing else. Members do
all their editing in `web` and are never shown this address; the app links to it only when the
signed-in role is `owner`. On the hosted service, Cloudflare Access sits in front of `/admin`
and `/api/users/login`, and `apps/cms/src/auth/accessGate.ts` repeats the check inside the
worker when `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are set: on the public origin a session is
honoured only next to a valid Access token, while API keys and service-binding callers are not
gated. With both variables unset the check is off. A self-hoster chooses their own protection
for the admin.

The web routes are registered in `apps/web/app/routes.ts`; [`apps/web/README.md`](../apps/web/README.md#sessions-and-the-authed-layout) explains which sit behind a session.

| Path              | What it is                                                                  |
| ----------------- | --------------------------------------------------------------------------- |
| `apps/cms`        | Payload v3 + Next on `@opennextjs/cloudflare`. Owns D1 and the uploads.     |
| `apps/web`        | React Router SSR front end. Reads and writes everything through the CMS.    |
| `apps/mcp`        | MCP server and OAuth provider. Owns no data; acts only as a member.         |
| `apps/prices`     | Price refresh, housekeeping, weekly report, alerting. Owns no ledger data.  |
| `apps/backup`     | Nightly D1 export to R2 and the erasure-ledger pruner.                      |
| `packages/shared` | Wire contracts, closed vocabularies, the valuation math and the quote sources. |
| `scripts/`        | Maintenance programs run by hand with Bun, and the deploy guard and drift check. |

`packages/shared` holds what more than one worker has to agree on: the vocabularies
(currencies, holding kinds, statuses), the starter content (the methodology skeleton and the
starter checklist templates), and the pure valuation math (`computeNetWorth`, the FX
conversion, the `ageIn*` clock helpers). `web` and `prices` both run `computeNetWorth`, which is
what keeps the dashboard and the stored snapshot from disagreeing about what a holding is worth.

Shared dependency versions are pinned once in the `catalog:` block of `pnpm-workspace.yaml`.
Change them there, not per package.

## Cloudflare resources

| Resource | Name                       | Binding          | Bound in              | Notes                                     |
| -------- | -------------------------- | ---------------- | --------------------- | ----------------------------------------- |
| D1       | `portfolio-db-eu`          | `D1`             | cms                   | EU jurisdiction. `backup` names its id in `D1_DATABASE_ID` for the REST export |
| R2       | `portfolio-artifacts`      | `R2`             | cms                   | EU jurisdiction; uploaded documents       |
| R2       | `portfolio-erasure-ledger` | `ERASURE_LEDGER` | cms, backup           | EU jurisdiction; account erasure records  |
| R2       | `portfolio-ops`            | `OPS`            | prices                | EU jurisdiction; alert state, heartbeats, weekly reports |
| R2       | `portfolio-backups`        | `BACKUPS`        | backup                | EU jurisdiction; nightly D1 dumps and the backup heartbeat |
| Assets   | `.open-next/assets`        | `ASSETS`         | cms                   | Static assets                             |
| KV       | `OAUTH_KV`                 | `OAUTH_KV`       | mcp                   | OAuth grants and tokens. Cannot be EU-pinned; see below |
| Service  | `portfolio-cms`            | `CMS`            | web, mcp, prices      | All data access                           |
| Service  | `portfolio-mcp`            | `MCP`            | cms                   | `GrantErasure` entrypoint: account erasure revokes the member's OAuth grants |
| Service  | `portfolio-prices`         | `PRICES`         | web                   | The dashboard's refresh button            |
| Service  | `portfolio-backup`         | `BACKUP`         | prices                | Read-only `/watchdog` aggregation         |
| Email    | Cloudflare Email Sending   | `EMAIL`          | cms, prices, backup   | Outbound mail from the zone               |
| Zone     | `portofoliu.app`           | —                | all five              | Free plan. Custom domains, Email Sending, Email Routing |

`OAUTH_KV` is the one store outside the EU, and it cannot be moved: Cloudflare does not support
jurisdictional restrictions for Workers KV, which replicates globally by design. It holds OAuth
grants, hashed tokens, client registrations and, encrypted inside a grant, the personal API key
minted at consent. It holds no ledger data: `mcp` reads every holding, valuation, note and
document from the CMS per request and stores none of it. The published privacy notice
(`apps/web/app/routes/privacy.tsx`, served at `/privacy`) tells members this.

Outbound email needs no secret: `send_email` is a binding, and the zone is onboarded once
(`wrangler email sending enable <zone>`). On the hosted zone, Email Routing forwards `privacy@`
and `contact@` to the operator's inbox and drops every other address. Payload sends through
the adapter in `apps/cms/src/email/cloudflare.ts`; see
[`apps/cms/README.md`](../apps/cms/README.md#email).

Rate limits. The Workers binding accepts a period of 10 or 60 seconds and nothing else, so each
of these is a per-minute ceiling. Namespace ids must be unique within the account.

| Binding                        | Namespace | Worker | Limit and key                                              |
| ------------------------------ | --------- | ------ | ---------------------------------------------------------- |
| `SIGNUP_LIMITER`               | 1001      | web    | 2/60s per IP on `POST /signup`                             |
| `RECOVERY_LIMITER`             | 1002      | web    | 3/60s per IP on recovery actions                           |
| `LOGIN_LIMITER`                | 1003      | web    | 8/60s per IP on `POST /login`                              |
| `EXPORT_LIMITER`               | 1004      | web    | 2/60s per member on the data export and on Refresh         |
| `SIGNUP_ALL_LIMITER`           | 1005      | web    | 10/60s on `POST /signup`, one key for every caller         |
| `LOGIN_ACCOUNT_LIMITER`        | 1006      | web    | 10/60s per address on `POST /login`                        |
| `PUBLIC_AUTH_LIMITER`          | 2001      | cms    | 8/60s per IP on the public `/api/users/login`              |
| `PUBLIC_API_LIMITER`           | 2002      | cms    | 600/60s per IP on the rest of the public `/api`            |
| `FREE_KEY_LIMITER`             | 2003      | cms    | 60/60s per personal API key on a `free` plan               |
| `PLUS_KEY_LIMITER`             | 2004      | cms    | 300/60s per personal API key on a `plus` plan              |
| `PASSWORD_CHECK_LIMITER`       | 2005      | cms    | 5/60s per account on current-password checks               |
| `PUBLIC_LOGIN_ADDRESS_LIMITER` | 2006      | cms    | 30/60s per address on the public `/api/users/login`        |
| `PUBLIC_REGISTER_LIMITER`      | 3001      | mcp    | 5/60s per IP on `POST /register`                           |
| `PUBLIC_AUTHORIZE_LIMITER`     | 3002      | mcp    | 20/60s per IP on `GET /authorize` and the callback         |
| `PUBLIC_TOKEN_LIMITER`         | 3003      | mcp    | 120/60s on `POST /token`                                   |

Turnstile: one managed widget on `web`, verified server-side. It guards signup, forgot-password
and resending a verification link, and `POST /login` once one address has drawn repeated
attempts.

## The public CMS origin

The CMS host is reachable from the internet: the admin panel lives there, and so does the
API-key surface [`docs/api.md`](api.md) describes. Without a guard, Payload's anonymous auth
endpoints could be called directly, routing around every limiter in `apps/web` (those guard only
`web`'s own forms). An anonymous caller could burn the Cloudflare email quota or spray passwords
across many addresses; Payload's `maxLoginAttempts` is per account and cannot see one IP trying
many accounts.

`apps/web` reaches the CMS over a service binding, which never touches the public internet, and
puts the front-door header (`SIGNUP_SECRET`) on every call. `apps/cms/src/middleware.ts` runs
before Payload on every route except Next's static output and uses that difference:

| Path | Front-door caller | Public caller |
| ---- | ----------------- | ------------- |
| `/api/users/login` | passes, unlimited | 8 per minute per IP, 30 per minute per address |
| `/api/users`, `/api/users/<id>`, `/me`, `/access`, `/logout`, `/refresh-token`, `/change-password`; every collection and root endpoint listed in `src/auth/publicApi.ts` | passes, unlimited | 600 per minute per IP, then the per-key plan limit for a personal API key |
| every other `/api/users/*` (forgot-password, reset-password, verify, resend-verification, first-register, unlock, …), any other `/api` path, and any path that does not decode one unambiguous way | passes | **403** |
| `/admin`, pages, assets | untouched | untouched (the Access gate applies to sessions) |

`MCP_FRONT_DOOR_SECRET` is a second, narrower header. `mcp` carries it to
`/api/api-keys/grant` (mint a member's key after consent) and `/api/api-keys/retire` (retire it
when the connection ends), and those two endpoints check it themselves; it opens nothing else.

`apps/prices` is a third caller and sits in neither column. It reaches the CMS over a service
binding with its API key and never the front-door secret: that secret also unlocks account
creation and recovery, which a price refresh has no business holding. It is still not metered,
because the limiters are per IP and a service-binding request carries no `CF-Connecting-IP`.
The edge sets that header on all public traffic and a client cannot suppress it, so its absence
is how the middleware recognises a first-party caller.

The refused paths are exactly the endpoints that serve only `apps/web`. Every emailed link
points at the web app (`src/email/templates.ts` builds them from `WEB_ORIGIN`), so password
reset and email confirmation work: they arrive at the web host, which calls the CMS over the
binding. Login is not refused, because the admin's own sign-in form posts to `/api/users/login`
from the browser. `POST /api/users` is not refused either; Payload's own access check on it
(owner or front door) keeps the admin's "create user" form working.

Cloudflare WAF rate-limiting rules cannot do better on a Free-plan zone: the counting period is
plan-gated (Free allows 10 seconds, Pro one minute, Business ten, an hour is Enterprise-only).
The per-minute limits above are what the platform offers. `apps/web/README.md` records this as
an accepted residual risk.

### What this does not close

- **A per-minute ceiling is not an hourly cap.** An attacker pacing at 7 logins a minute from
  one IP, or spreading across many IPs, stays under it indefinitely. The limits stop a loop,
  not a patient adversary.
- **The rate limiter is per Cloudflare location and eventually consistent** by design. Treat
  the numbers as a ceiling on sustained abuse, not an exact count.
- **`SIGNUP_SECRET` is a shared bearer value, not authentication.** Anyone who learns it can do
  everything `apps/web` can, including reaching the refused endpoints. It is a Worker secret on
  `cms` and `web` and never leaves them, but it is one value, not a per-request signature, and
  there is no replay protection.
- **Every limiter fails open.** If the binding is missing or throws, the request is allowed: a
  limiter outage degrades to an unmetered site rather than a locked-out one, an
  availability-over-security choice at this scale. Every such request writes an error-severity
  line naming the binding, and a missing binding is worded differently from one that failed.
  `withinRateLimit` in `packages/shared/src/rateLimits.ts` decides this for every worker. Read
  those lines in Workers Logs or with `wrangler tail --status error`; see
  [Alerting](operations.md#alerting-and-what-it-cannot-see).
- **The middleware fails open on rate limiting under `next dev`**, which has no Cloudflare
  context. The refusals need no binding and work everywhere.
- **`/admin` pages are not rate limited**, only `/api`. The admin's login goes through the
  limited endpoint, but an unauthenticated flood of admin page renders is not counted by the
  worker.
- **The email quota is still reachable through `apps/web`** at 3 forgot-password requests per
  minute per IP. Turnstile raises the cost of automating that; it does not make it impossible.
- **None of these is a per-account limit.** A single active member can still exhaust their
  own quotas (below) as fast as the rate limiter allows.

### Per-tenant quotas

`apps/cms/src/hooks/quota.ts` enforces per-tenant ceilings on create, so one active member
cannot fill D1 or R2 without limit: among them 20 accounts, 300 holdings, 200 research notes,
100 tags, 500 calendar entries, 50 documents, 10 personal API keys, 200 MB of uploads in total
and 25 MB per file. The file holds the full list. The refusal is a plain sentence naming the
limit. The owner's account has the same ceilings multiplied by ten, which is generous and still
finite; the ceiling belongs to the account, not the surface, so the owner's own `pat_` key is
bound by the owner's numbers. Only the `agent` identity is exempt, because it writes for no
member. Updates are never blocked: a member at the ceiling can still edit what they have.

The numbers sit far above ordinary use and far below what costs anything: 200 MB against R2's
10 GB free tier is fifty tenants before the bucket bills. They live in code, not in the schema,
so raising one is a redeploy, not a migration.

## The sample portfolio

`/sample` sets a session cookie, and from then on `cmsReader` in `apps/web` answers from an
invented ledger (`app/lib/sample/`) in place of the CMS. Every page therefore works at its own
address, and a new page needs no sample version, only rows in `ledger.server.ts` if it reads a
collection that has none. The reader understands the filters the pages use and throws on any other.

A session always wins over the cookie. `refuseSampleWrites` stops every form before its action
runs, so a visitor cannot make the server look up a price. The pages about a membership (settings,
assistant, connect) are not part of the sample and ask for a sign-in as usual.

## Two languages

The website is in English and Romanian. [ADR-021](adr/021-the-website-in-romanian.md) has the
reasons. `workers/app.ts` finds the language of each request and keeps it in an
`AsyncLocalStorage`, so a loader, an action and the page itself all read it from
`currentLanguage()`. The browser reads it from `<html lang>`.

| To show | Use |
|---|---|
| A text on a page or in an answer of the server | `t('…', { name })` |
| A text with a link or an element in it | `rich('… <a>…</a>', { a: … })` |
| A number with its noun | `counted(n, 'holding', 'holdings')` |
| A text in a constant, written down before there is a page | `phrase('…')`, then `said(…)` where it is shown |
| An answer of the CMS or a label of `packages/shared` | `said(…)`, with its Romanian in `ro/answers.ts` |

A Romanian text writes `{count:de}` where the noun after the number may need its "de", as in
"20 de rânduri".

Never call `t` at the top of a module: it runs once, before any request. Never pass what a member
wrote through `said`: a holding named "Cash" would change its name.

## Files in the imports

The imports of holdings and of past transactions read one kind of input: rows of text, with a tab,
a comma or a semicolon between the columns. A file of another kind becomes such text first, in
`apps/web/app/lib/list-upload.server.ts`, so every later step and the phone app are the same for
all of them. The first bytes of the file decide its kind, because brokers often give a web page or
plain text the name `.xls`.

- **Excel (`.xlsx`).** `unzip.server.ts` and `workbook.server.ts` read the visible sheets in the
  worker with `DecompressionStream`, without a library. Dates come out as `2026-12-28`. A figure
  that Excel stores is exact, and the text says so as a formula would, `=7.25`: it is never read
  with another decimal mark, and it settles nothing about figures in the same list that were typed
  as text, such as `1.500`. The words that only the format of the cell shows go beside the
  figure, so that `150 zł` is never taken for 150 in the member's own currency. A formula that
  failed stays as its error, so that its row is reported.
- **The holdings of a fund.** The page about the sectors and countries of a fund reads its file the
  same way, with a limit sixteen times as high, and `fundFile.ts` in `packages/shared` adds up the
  weights. The result fills the form, and nothing is stored until the member saves it. The member
  brings the file because the houses do not allow another service to fetch and show their data.
  The 250 largest companies are saved in `contents` on the holding. They are not a collection of
  their own, so that access, export, history and erasure cover them without more rules, and every
  list of holdings leaves the field out. `fundContents.ts` adds up what the member owns of each
  company and what two funds have in common. The houses print one company in several ways, so a
  company is known by its name without the legal form and the class of shares, or by its ISIN, and
  all lists are linked before anything is added up. Equal names with ISINs of two countries are two
  companies. The ticker of a share that the member owns counts only when the first word of the name
  is the same too, since `SAN` is one company in Madrid and another in Paris.
- **A web page with tables.** Each table counts as a sheet, and tables with the same headings, such
  as one for each account, count as one.
- **Older Excel files and files with a password.** They are refused with the way out.
- **PDF.** It is read in the browser with `pdfjs-dist`, which loads only when a PDF is chosen, and
  the file is never sent. A PDF has places on a page and no cells, so `pdf-list.ts` looks for the
  row of headings that the import knows, finds the columns from the cells of all rows, and then
  matches the two. Matching each figure with the closest heading is not enough: figures stand at
  the right of a column whose heading often stands at its left, next to the following one.
  A currency beside a figure, or in a title such as `Positions in GBP`, goes with its rows, and a
  table of the same kind with other headings is named on the page as not read.
  The result goes into the box for a pasted list, where the member can compare it with the
  statement. Two figures that cannot be told apart are written `10 / 150`, so that the row is
  reported and never read as one figure. A scanned page has no text and is refused.

In a file with several sheets, `fitsHoldings` and `fitsHistory` choose the one to read by its
headings, and the page names it. A sheet of closed positions is not taken for the open ones.

A file can come from anyone who has an account, so the reader only moves forward through it and
stops at the first tag that never ends (`markup.ts`). A workbook stops at 2 MB, everything it
unpacks to at 16 MB, and the text of the list at the same size as pasted text.

## Builds need no credentials

Builds, typechecks, type generation and tests run without Cloudflare credentials. No top-level
binding is marked `remote`, so they use miniflare seeded from the committed migrations, and the
`ci` job holds no Cloudflare secret. The checks a change has to pass are in
[`CONTRIBUTING.md`](../CONTRIBUTING.md).

### One-off scripts

`scripts/` holds maintenance programs run by hand with Bun. Those that talk to a deployed CMS
use its REST API with the keys in `apps/cms/.admin-credentials.local`.

`scripts/seed.ts` fills an empty CMS with clearly labelled sample data and provisions the `agent`
machine user that `apps/prices` runs as. It is idempotent: every record is matched on its
natural key, the agent user is skipped if it exists, and the `AGENT_*` block in the credentials
file is rewritten in place, so no run can rotate a working key out from under `apps/prices`.
Against a local CMS it also writes invented prices and FX rates for the sample symbols; against
any other CMS it skips them and lets the price cron write real ones. `CMS_URL` defaults to
`http://localhost:3000`; any other host is refused unless `--production` is passed as well, so
writing sample data into a live database takes two deliberate acts. Its per-collection totals
come from `COLLECTION_SLUGS` in `@portfolio/shared`: a collection added to
`apps/cms/src/payload.config.ts` must be added there too, or it is missing from the report.

## Deploy order

Production follows `main`: the `deploy` job of `.github/workflows/ci.yml` runs
`pnpm run deploy:workers` and then checks that each worker serves the new commit on
`GET /version`. `pnpm run deploy` runs the same script from a clean checkout of `main`, after
`scripts/deploy-guard.ts` refuses a dirty tree or a HEAD that is not `origin/main`. Use
`pnpm run deploy`: a bare `pnpm deploy` is pnpm's own command. The first deploy on a new
account needs a bootstrap order of its own, because a service binding's target must exist
before anything can bind it; that procedure is in the
[README](../README.md#self-host-on-your-own-cloudflare-account).

The root script runs, in this order:

1. **`backup`.** `prices` binds it, and the `cms` step calls its `POST /backup` for the
   pre-migration restore point.
2. **`web` build.** Built before `cms` ships, so the window between the `cms` and `web` uploads
   is one upload long.
3. **`cms`.** Builds the worker, then `deploy:database`: the pre-migration backup (skipped when
   nothing is pending), `payload migrate` against the remote D1, and `PRAGMA optimize`. Only
   then does it upload the worker. This is the only code path in the repo that changes
   production data.
4. **`web` upload.** Binds `cms` and `prices`. A `cms` that changes what the front door may
   reach can refuse the older `web` until this lands, so the two go back to back. If a deploy
   has to be abandoned between them, ship `web` before walking away.
5. **`mcp`.** Binds `cms` and redirects members to `web` for consent, so it ships after both:
   a member who reaches consent on a `web` without the new `/connect` route loses the OAuth
   flow.
6. **`prices`.** Binds `cms` and `backup`; nothing user-facing waits on it.

**One edge runs the other way.** `cms` binds `portfolio-mcp`'s `GrantErasure` entrypoint, and
Wrangler rejects an upload that names an entrypoint the target does not export. A change that
introduces or renames that entrypoint must ship `mcp` first:

```bash
pnpm --filter mcp deploy   # only when the entrypoint is new or renamed
pnpm run deploy
```

Forgetting that is recoverable but not free. The `cms` step migrates before it uploads, so a
rejected upload leaves a migrated database under the older worker code. Ship `mcp`, then rerun
the `cms` deploy: `payload migrate` is a no-op the second time, and
`pnpm --filter cms run deploy:app` ships the code alone when nothing is pending. The root script
does not put `mcp` first in general, because the consent-route constraint in step 5 holds on
every deploy.

Deploying `web`, `mcp` or `prices` against a CMS that has not been migrated gives a worker that
asks for fields that do not exist. The migration rules, backup and restore, and recovery from a
half-applied migration are in [`docs/operations.md`](operations.md#migration-rules).

A brand-new custom domain refuses connections for a minute or two while Cloudflare provisions
its certificate; poll it rather than assuming the deploy failed. `deploy:database` needs a
Cloudflare token with a D1 scope; see [Token scopes](operations.md#token-scopes).

## Secrets

Three places, each with one job.

| Where                                   | Scope              | What lives there                                         |
| --------------------------------------- | ------------------ | -------------------------------------------------------- |
| `wrangler secret put … --name <worker>` | Deployed workers   | The real values. Set per worker; not readable back.      |
| `<app>/.dev.vars` (+ `apps/cms/.env`)   | Local dev only     | Local copies, gitignored. See [Run it locally](../README.md#run-it-locally). |
| `apps/cms/.admin-credentials.local`     | Your machine only  | Operator credentials, gitignored by the `*.local` rule.  |

`apps/cms/.admin-credentials.local` collects the values the operator's scripts read:
`scripts/create-first-owner.ts` writes the owner's `EMAIL`, `PASSWORD` and Payload `API_KEY`;
`scripts/seed.ts` adds `AGENT_EMAIL`, `AGENT_PASSWORD` and `AGENT_API_KEY`; the
installation below adds `REFRESH_TOKEN` and `ADMIN_TOKEN` once the owner exists. `pnpm --filter cms backup:database`
reads `ADMIN_TOKEN` from the environment first and from this file second.

Each worker reads exactly these:

| Secret                       | Installed on                     | Purpose |
| ---------------------------- | -------------------------------- | ------- |
| `PAYLOAD_SECRET`             | `portfolio-cms`                  | Signs sessions and encrypts the stored Payload API keys |
| `SIGNUP_SECRET`              | `portfolio-cms`, `portfolio-web` | The front-door header on every `web` → `cms` call; same value on both |
| `MCP_FRONT_DOOR_SECRET`      | `portfolio-cms`, `portfolio-mcp` | Lets `mcp` call `/api/api-keys/grant` and `/api/api-keys/retire`; same value on both |
| `MCP_CONSENT_REQUEST_SECRET` | `portfolio-web`, `portfolio-mcp` | Seals the MCP consent *request*; same value on both |
| `MCP_GRANT_SIGNING_KEY`      | `portfolio-web` **only**         | Ed25519 private key that signs the consent *grant* |
| `MCP_GRANT_PUBLIC_KEY`       | `portfolio-cms`, `portfolio-mcp` | The public half; verifies a grant, cannot make one |
| `TURNSTILE_SITE_KEY`         | `portfolio-web`                  | The widget's public key, rendered into the page |
| `TURNSTILE_SECRET`           | `portfolio-web`                  | Server-side `siteverify` |
| `REFRESH_TOKEN`              | `portfolio-web`, `portfolio-prices` | Authorises `POST /refresh` (`x-refresh-token`); same value on both |
| `AGENT_API_KEY`              | `portfolio-prices`               | The `agent` user's Payload API key, for the CMS |
| `ADMIN_TOKEN`                | `portfolio-prices`, `portfolio-backup` | Operator-only `x-admin-token`: `/report`, `/housekeeping` and detailed `/health` on prices; `/backup` on backup |
| `ALERT_TO`                   | `portfolio-prices`, `portfolio-backup` | Operator mailbox for failure notices |
| `APNS_KEY`, `APNS_KEY_ID`, `APNS_TEAM_ID` | `portfolio-prices` | Apple's push key (`.p8` text), its id and the team id. Optional: without them no alert goes to iPhones |
| `FCM_SERVICE_ACCOUNT`        | `portfolio-prices`               | JSON key of a Google service account that may only send Firebase messages. Optional, as above, for Android |
| `CF_ACCOUNT_ID`              | `portfolio-backup` **only**      | The account that holds the D1 database |
| `CF_API_TOKEN`               | `portfolio-backup` **only**      | Cloudflare API token with `D1: Edit` and nothing else, for the nightly export |

`portfolio-mcp` holds no `SIGNUP_SECRET`: the front door unlocks account creation and recovery,
and `mcp` needs neither.

The two workers check `ADMIN_TOKEN` independently and never send it to each other, so the
values need not match. Use one value anyway: the commands in [`operations.md`](operations.md)
read one `ADMIN_TOKEN`, and the pre-migration backup (the `ADMIN_TOKEN` repository secret in CI,
or the credentials file on a laptop) presents it to `portfolio-backup`, so that copy must equal
the one installed on `portfolio-backup`.

`SIGNUP_SECRET` does more than its name says: it is the front-door header, and the CMS treats a
request carrying it as coming from `web` rather than from the public internet (see
[The public CMS origin](#the-public-cms-origin)).

**The MCP consent baton is asymmetric on one of its two legs.** The *grant*, the token that
names a `userId` and lets the CMS mint a key for that account, is signed by an Ed25519 private
key only `portfolio-web` holds, because `web` is the only worker with the member's session and
so the only one that can say "this person approved this". `cms` and `mcp` hold only the public
half, so neither can forge a grant naming an arbitrary account. The *request* leg, the token
`mcp` redirects to `/connect` with, stays a symmetric HMAC: forging one buys an attacker nothing
but a consent screen the member still has to approve. `bun scripts/mcp-grant-keypair.ts` prints
the pair, both halves base64 of the DER WebCrypto exports (PKCS#8 private, SPKI public).

The whole installation, once per environment, before the first deploy. Run it from the
repository root:

```bash
put() { printf '%s' "$2" | npx wrangler secret put "$1" --name "$3"; }

npx wrangler secret put PAYLOAD_SECRET --name portfolio-cms     # paste: openssl rand -hex 32

SIGNUP=$(openssl rand -hex 32)
put SIGNUP_SECRET "$SIGNUP" portfolio-cms
put SIGNUP_SECRET "$SIGNUP" portfolio-web

MCP_DOOR=$(openssl rand -hex 32)
put MCP_FRONT_DOOR_SECRET "$MCP_DOOR" portfolio-cms
put MCP_FRONT_DOOR_SECRET "$MCP_DOOR" portfolio-mcp

ASK=$(openssl rand -hex 32)
put MCP_CONSENT_REQUEST_SECRET "$ASK" portfolio-web
put MCP_CONSENT_REQUEST_SECRET "$ASK" portfolio-mcp

KEYPAIR=$(bun scripts/mcp-grant-keypair.ts)
put MCP_GRANT_SIGNING_KEY "$(echo "$KEYPAIR" | grep -A1 'MCP_GRANT_SIGNING_KEY (' | tail -1)" portfolio-web
GRANT_PUBLIC=$(echo "$KEYPAIR" | grep -A1 'MCP_GRANT_PUBLIC_KEY (' | tail -1)
put MCP_GRANT_PUBLIC_KEY "$GRANT_PUBLIC" portfolio-cms
put MCP_GRANT_PUBLIC_KEY "$GRANT_PUBLIC" portfolio-mcp
unset KEYPAIR

npx wrangler secret put TURNSTILE_SITE_KEY --name portfolio-web  # paste the sitekey
npx wrangler secret put TURNSTILE_SECRET --name portfolio-web    # paste the secret

REFRESH=$(openssl rand -hex 32); ADMIN=$(openssl rand -hex 32)
printf 'REFRESH_TOKEN=%s\nADMIN_TOKEN=%s\n' "$REFRESH" "$ADMIN" > apps/cms/.operator-tokens.local
put REFRESH_TOKEN "$REFRESH" portfolio-web
put REFRESH_TOKEN "$REFRESH" portfolio-prices
put ADMIN_TOKEN "$ADMIN" portfolio-prices
put ADMIN_TOKEN "$ADMIN" portfolio-backup

read -r -p 'Alert mailbox: ' ALERT_TO
put ALERT_TO "$ALERT_TO" portfolio-prices
put ALERT_TO "$ALERT_TO" portfolio-backup

npx wrangler secret put CF_ACCOUNT_ID --name portfolio-backup    # paste the account id
npx wrangler secret put CF_API_TOKEN --name portfolio-backup     # paste a D1:Edit-only token
```

`AGENT_API_KEY` can only come later: `scripts/seed.ts` creates the price engine's user and
writes its key to `apps/cms/.admin-credentials.local` once the CMS is deployed (step 5 of
[Self-host](../README.md#self-host-on-your-own-cloudflare-account)). `create-first-owner.ts`
rewrites that file, which is why the script above parks the two tokens in
`apps/cms/.operator-tokens.local` (gitignored). After step 5:

```bash
cat apps/cms/.operator-tokens.local >> apps/cms/.admin-credentials.local && rm apps/cms/.operator-tokens.local
grep '^AGENT_API_KEY=' apps/cms/.admin-credentials.local | cut -d= -f2- \
  | npx wrangler secret put AGENT_API_KEY --name portfolio-prices
```

The CMS does not start without `PAYLOAD_SECRET`, and an MCP consent cannot complete until
`MCP_FRONT_DOOR_SECRET`, `MCP_CONSENT_REQUEST_SECRET` and the grant keypair all match. Never install `MCP_GRANT_SIGNING_KEY` on any
worker but `portfolio-web`, and never put `CF_API_TOKEN` anywhere but `portfolio-backup`: it
can export the whole database.

For the CI deploy, set the repository secrets `CLOUDFLARE_API_TOKEN` (see
[Deploy procedure](operations.md#deploy-procedure)) and `ADMIN_TOKEN` (the same value as on
`portfolio-backup`), and change `CLOUDFLARE_ACCOUNT_ID` in `.github/workflows/ci.yml` to your
account.

**Turnstile.** Create one managed widget for your web host (the token needs
`challenge-widgets.write`), and take `sitekey` and `secret` from the output:

```bash
npx wrangler turnstile widget create "portofoliu" --domain <your web host> --mode managed --json
```

**Pre-clearance must stay off** (`clearance_level: no_clearance`, the default). Off, the widget
issues a one-time token per form and sets no cookie. On, it adds a `cf_clearance` cookie, and
the privacy notice's list of cookies would no longer be true. `apps/web/e2e/turnstile.spec.ts`
asserts the browser holds no cookie on those screens and that Cloudflare is the only other host
the pages talk to; rerun it after installing real keys.

Locally, `apps/web/.dev.vars` carries Cloudflare's public
[testing keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/), which
always pass. `turnstile.server.ts` accepts a testing-key result only under
`import.meta.env.DEV`, and that branch is removed from the deployed bundle.

**Rotation.** Rotating `PAYLOAD_SECRET` invalidates every session and every Payload API key,
because the stored keys are encrypted with it; re-issue `AGENT_API_KEY` in the same window.
It also ends the codes of every authenticator app set up for two-step sign-in. A member's recovery
codes still work; for a member without one, delete their row in the admin's `two-step` list.
A secret shared by two workers is rotated on both, back to back; between the two `put`s, the
calls that depend on it fail.

## A day in the life

1. Every 15 minutes, the cron on `portfolio-prices` reads every account's `user-settings` row
   and open holdings from the CMS, resolves a quote per price-feed symbol through the source
   chain, and refreshes the FX rates those quotes need. A quote or rate that is new becomes a
   row; one that is not newer confirms the stored row instead (see
   [Staleness thresholds](operations.md#staleness-thresholds)).
2. It runs `computeNetWorth` over the holdings, the latest prices and the latest FX rates, and
   upserts one `snapshots` row per account per UTC day. A run that could value fewer holdings
   than the stored row still writes, and records the degradation in `price-fetch-log`, because
   a day with a known hole beats a day missing from the history. The only account that gets no
   row is one whose holdings could not be read at all.
3. The dashboard does not read snapshots for today's number. It runs the same
   `computeNetWorth` over live CMS reads on every page load, so the figure is current to the
   last successful refresh. Snapshots are the history behind the chart.
4. A holding that cannot be valued is never dropped or counted as zero: it appears in the
   ledger with its reason (`missing-price`, `missing-fx`, `invalid-multiplier`, …) and is
   counted in `unvaluedCount`.
5. You can force a run: the dashboard's refresh button, or `POST /refresh` on the prices
   worker. See [`docs/api.md`](api.md#triggering-a-price-refresh).

## Documentation

| Document                                            | Covers                                                    |
| --------------------------------------------------- | --------------------------------------------------------- |
| [`docs/api.md`](api.md)                             | The REST API: keys, roles, query syntax, every collection |
| [`docs/operations.md`](operations.md)               | Running it: cron, diagnosis, staleness, alerting, backups, migrations, limits |
| [`apps/cms/README.md`](../apps/cms/README.md)       | Data-model rationale, migrations, the CMS worker          |
| [`apps/web/README.md`](../apps/web/README.md)       | Routes, the dashboard's data path, the front end          |
| [`apps/mcp/README.md`](../apps/mcp/README.md)       | The MCP server and its OAuth provider                     |
| [`apps/prices/README.md`](../apps/prices/README.md) | The price engine: sources, FX, snapshots, alerts          |
| [`apps/backup/README.md`](../apps/backup/README.md) | The nightly D1 backup and the erasure-ledger pruner       |

## CI

Every workflow runs on GitHub-hosted runners. None uses a self-hosted runner, so a pull request
from a fork cannot run code on a private machine.

| Workflow | Runs on | What it does |
| -------- | ------- | ------------ |
| `ci.yml`, job `ci` | every pull request and every push to `main` | Install, regenerate types, `git diff --exit-code` (drift in any committed generated file fails), Biome, typecheck, unit tests, build, then build the CMS worker with OpenNext, boot it in local workerd, and require `GET /version` to answer 200 with the security headers and the front-door refusals in place. A throwaway `PAYLOAD_SECRET`, no Cloudflare credentials. |
| `ci.yml`, job `e2e` | every pull request and every push to `main`, beside `ci` | Playwright, split over two runners, each against its own throwaway local stack: migrations, a first owner and the seed on a local D1, the CMS under `next dev`, and the MCP worker under `wrangler dev` (the web app reaches it through `MCP_DEV_URL`). |
| `ci.yml`, job `deploy` | every push to `main` of the canonical repository, after `ci` and `e2e` | Skips if `main` has moved on, runs the deploy guard and `pnpm run deploy:workers`, checks each of the five workers serves the new commit, then runs `scripts/drift.ts --wait`. The only job with deploy secrets, behind the `production` environment. |
| `ci.yml`, job `ci-required` | always | Fails if `ci` or `e2e` failed or was cancelled. The one check a branch ruleset needs to require. |
| `drift.yml` | daily at 06:17 UTC and on demand, canonical repository only | Compares each deployed worker's commit with `main`. Read-only. |
| `codeql.yml` | see the workflow | CodeQL code scanning. |
