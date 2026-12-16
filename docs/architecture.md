# System reference

The long-form description of how Portofoliu is put together: the five workers, the Cloudflare
resources they bind, the public CMS origin and its limits, local development, deployment and
secrets. The [README](../README.md) is the short version; the app READMEs and the rest of
`docs/` go deeper on each part.

## Architecture

```
   browser
      |
      | HTTPS (session cookie)
      v
+-------------------+        service binding CMS         +---------------------+
|  portfolio-web    | --------------------------------->  |   portfolio-cms     |
|  React Router v8  |                                     |   Payload v3 + Next |
|  SSR, no database | <---------------------------------  |   (OpenNext)        |
+-------------------+        JSON over /api/*             +----------+----------+
      |                                                        |     |
      | service binding PRICES (write-side only)               |     |
      v                                                    D1  |     |  R2
+-------------------+        service binding CMS         +-----v--+ +v---------------+
| portfolio-prices  | --------------------------------->  |portfolio| |portfolio-     |
| cron every 15 min |                                     |  -db    | |  artifacts    |
+---------+---------+                                     +---------+ +---------------+
          |
          | public HTTPS, egress from the Worker
          v
   Yahoo Finance v8/finance/chart   (primary quotes, all exchanges)
   quote.cnbc.com                   (quote fallback, US and western Europe)
   bvb.ro                           (Bucharest scrape, third line)
   api.gold-api.com                 (gold fallback)
   frankfurter.dev -> open.er-api.com  (FX, primary then fallback)
```

Only `portfolio-cms` holds the D1 and R2 bindings. `web` and `prices` reach it over a
service binding, so the database is never exposed and neither worker needs credentials for
it. `prices` is the only worker that talks to the public internet outbound.

| Worker             | URL                                                   | Source        |
| ------------------ | ----------------------------------------------------- | ------------- |
| `portfolio-web`    | <https://portofoliu.app>                              | `apps/web`    |
| `portfolio-cms`    | <https://cms.portofoliu.app>                          | `apps/cms`    |
| `portfolio-mcp`    | <https://mcp.portofoliu.app>                          | `apps/mcp`    |
| `portfolio-prices` | <https://prices.portofoliu.app> (`PRICES_ORIGIN`)     | `apps/prices` |
| `portfolio-backup` | <https://backup.portofoliu.app> (`BACKUP_ORIGIN`)     | `apps/backup` |

All five workers (`web`, `cms`, `mcp`, `prices` and `backup`) are Workers Custom Domains on the
`portofoliu.app` zone, declared as `routes` in their own `wrangler.jsonc`; Cloudflare creates
the DNS record and the certificate on deploy. For `mcp` that host is also a recorded decision —
the MCP Registry namespace `app.portofoliu/portofoliu` is the reverse-DNS form of this zone and
is proven by an apex TXT record on it, so the endpoint sits inside the namespace it claims
([ADR-005](adr/005-rename-to-portofoliu.md)). `web`, `cms`, `mcp` and `backup` set
`"workers_dev": false`, so their `*.workers.dev` addresses answer **404**. `prices` uses
`https://prices.portofoliu.app` for health, watchdog, report, housekeeping and version checks
(and `PRICES` service binding from `portfolio-web`).

`web` sits on the apex and `cms` on a subdomain of it, which the session design does not
lean on. `portfolio-web` issues `__Host-payload-token`, whose prefix forbids a `Domain`
attribute and pins the cookie to `portofoliu.app` alone; the browser never sends it to
`cms.portofoliu.app`, and the CMS never sees a browser cookie at all. `web` forwards the
token itself, over the service binding, as `payload-token`. Payload's own cookie config
leaves `domain` unset for the same reason — setting it would widen the CMS session across
the whole registrable domain and buy nothing.

`.app` is on the HSTS preload list, so browsers refuse plaintext to any of these hosts before
a request is made. That comes from the TLD, so no HSTS header or redirect is configured here
— and none should be added on the assumption it is missing. Keeping every host on `.app` is
part of what [ADR-005](adr/005-rename-to-portofoliu.md) buys: a
TLD-level guarantee needs nobody to remember it, and a per-zone setting does.

Admin panel: <https://cms.portofoliu.app/admin>. It is the **owner's** door and nothing
else — members do all their editing in `web` and are never shown this address; the app
renders a link to it only when the signed-in role is `owner`.

Web routes: `/` (net worth), `/holdings`, `/research`, `/research/:id`, `/calendar`,
`/accounts`, `/settings`, the `new` and `:id/edit` page behind each of those collections,
and `/design` (the design-system reference page). The full table is in
[`apps/web/README.md`](../apps/web/README.md#routes).

| Path              | What it is                                                          |
| ----------------- | ------------------------------------------------------------------- |
| `apps/cms`        | Payload v3 + Next 16 on `@opennextjs/cloudflare`. Owns D1 and R2.    |
| `apps/web`        | React Router v8 SSR front end. Reads and writes everything through the CMS. |
| `apps/prices`     | Cron price engine, housekeeping and weekly reports. Owns no ledger data. |
| `apps/backup`     | Isolated nightly D1 backup worker and erasure-ledger pruner.          |
| `apps/mcp`        | MCP server and OAuth provider. Owns no data; acts only as a member.   |
| `packages/shared` | Closed vocabularies and the valuation math, consumed as raw TypeScript. |
| `scripts/`        | One-off maintenance programs, run by hand with Bun.                  |

`packages/shared` is where a vocabulary (currencies, holding kinds, statuses), the starter
content both workers have to agree on (the methodology skeleton, the two starter checklist
templates) and the pure valuation math (`computeNetWorth`, the FX conversion, the
`ageIn*` clock helpers) live. Both `apps/web` and `apps/prices` import it, which is what
makes the dashboard and the stored snapshot incapable of disagreeing about what a holding
is worth.

## Cloudflare resources

| Resource | Name                  | Binding | Bound in | Notes                                     |
| -------- | --------------------- | ------- | -------- | ----------------------------------------- |
| D1       | `portfolio-db-eu`     | `D1`    | cms      | EU jurisdiction; its id is in `apps/cms/wrangler.jsonc` |
| R2       | `portfolio-artifacts`      | `R2`             | cms            | EU jurisdiction; `artifacts` uploads      |
| R2       | `portfolio-erasure-ledger` | `ERASURE_LEDGER` | cms, backup    | EU jurisdiction; account erasure records  |
| R2       | `portfolio-ops`            | `OPS`            | prices         | EU jurisdiction; alert state, heartbeats, weekly reports |
| R2       | `portfolio-backups`        | `BACKUPS`        | backup         | EU jurisdiction; nightly D1 SQL dumps     |
| Assets   | `.open-next/assets`        | `ASSETS`         | cms            | Static assets                             |
| KV       | `OAUTH_KV`                 | `OAUTH_KV`       | mcp            | OAuth grants and tokens. **Cannot be EU-pinned** — see below |
| Service  | `portfolio-cms`            | `CMS`            | web, prices, mcp | All data access                         |
| Service  | `portfolio-prices`         | `PRICES`         | web            | The dashboard's refresh button            |
| Service  | `portfolio-backup`         | `BACKUP`         | prices         | Read-only `/watchdog` aggregation         |
| Email    | Cloudflare Email Sending   | `EMAIL`          | cms, prices, backup | Outbound mail from `portofoliu.app`  |
| Zone     | `portofoliu.app`           | —                | web, cms, mcp, prices, backup | Free plan. Custom domains, Email Sending, Email Routing and apex `v=MCPv1` TXT record |

`OAUTH_KV` is the one store that is not in the EU, and it cannot be made so: Cloudflare's
data-localization table states plainly that jurisdictional restrictions for Workers KV are
not supported today, and KV replicates globally by design. It holds OAuth grants, hashed
tokens, client registrations and — encrypted inside a grant — the personal API key minted
at consent. It holds **no ledger data**: every holding, valuation, note and document is read
from D1 per request and never persisted by `mcp`. `docs/legal-copy.md` records this as row 6
of the Art. 30 register, and `/privacy` says it in the member's own words.

Outbound email needs no secret: `send_email` is a binding, and the domain is onboarded
once (`wrangler email sending enable portofoliu.app` — DKIM
selector `cf-bounce`, DMARC `p=reject`). `portofoliu.app` is onboarded, and its Email Routing
forwards `privacy@` and `contact@` to the operator's monitored inbox; every other address is
dropped. Payload sends through the local adapter in
`apps/cms/src/email/cloudflare.ts`; see [`apps/cms/README.md`](../apps/cms/README.md#email).

| Resource | Name | Binding | Bound in | Notes |
| -------- | ---- | ------- | -------- | ----- |
| Rate limit | — | `PUBLIC_AUTH_LIMITER` | cms | 8/60s per IP on `/api/users/login`, `/unlock` |
| Rate limit | — | `PUBLIC_API_LIMITER` | cms | 600/60s per IP on the rest of `/api` |
| Rate limit | — | `FREE_KEY_LIMITER` | cms | 60/60s per personal API key on a `free` plan |
| Rate limit | — | `PLUS_KEY_LIMITER` | cms | 300/60s per personal API key on a `plus` plan |
| Rate limit | — | `SIGNUP_LIMITER` | web | 2/60s per IP on `POST /signup` |
| Rate limit | — | `SIGNUP_ALL_LIMITER` | web | 10/60s on `POST /signup`, one key for every caller |
| Rate limit | — | `RECOVERY_LIMITER` | web | 3/60s per IP on recovery actions |
| Rate limit | — | `LOGIN_LIMITER` | web | 8/60s per IP on `POST /login` |
| Rate limit | — | `PUBLIC_REGISTER_LIMITER` | mcp | 5/60s per IP on `POST /register` |
| Rate limit | — | `PUBLIC_AUTHORIZE_LIMITER` | mcp | 20/60s per IP on `GET /authorize` |
| Turnstile | one managed widget | — | web | Signup and forgot-password, siteverify server-side |

## The public CMS origin

`cms.portofoliu.app` is reachable from the internet, and that is not going
to change: the admin panel lives there, and so does the API-key surface `docs/api.md` is
built on. The consequence is that Payload's anonymous auth endpoints could be called
directly, which routes around every limiter in `apps/web` — those only guard `apps/web`'s
own forms. An attacker did not need an account to burn the 3,000/month Cloudflare email
quota or to spray passwords across every address at once (Payload's `maxLoginAttempts` is
per account, so it cannot see one IP trying many accounts).

`apps/web` reaches the CMS over a **service binding**, which never touches the public
internet, and it puts a shared secret header on every call. `apps/cms/src/middleware.ts`
uses that difference. It is Next middleware matched on `/api/:path*`, so it runs before
Payload sees the request, and it does three things:

| Path | Front-door caller | Public caller |
| ---- | ----------------- | ------------- |
| `/api/users/forgot-password`, `/reset-password`, `/verify/*`, `/resend-verification`, `/first-register` | passes | **403, always** |
| `/api/users/login`, `/api/users/unlock` | passes, unlimited | 8 per minute per IP |
| everything else under `/api` | passes, unlimited | 600 per minute per IP, and per key per plan on top |
| `/admin`, `/`, assets | untouched | untouched |

The `apps/prices` cron is the third caller and sits in neither column: it reaches the CMS
over a service binding but carries only its API key, never the front-door secret — that
secret also unlocks `users.create` and the recovery endpoints, and a price refresh has no
business holding it. It is nevertheless not metered, because the limiters are per IP and a
service-binding request has no `CF-Connecting-IP` for them to count.

The refused list is exactly the set of endpoints that only ever serve `apps/web`. Every
emailed link points at the web app (`src/email/templates.ts` builds them from
`WEB_ORIGIN`), so **password reset and email confirmation are not affected** — they arrive
at `portofoliu.app`, which calls the CMS over the binding. Login is
deliberately *not* refused: the admin panel's own sign-in form posts to
`/api/users/login` from the browser, so refusing it would lock the owner out of `/admin`.
`POST /api/users` is deliberately not refused either — it already carries its own check
inside Payload (owner **or** front door), and that check is what keeps the admin's
"create user" form working.

The WAF rate-limiting rules an earlier draft of the plan assumed do **not** exist and
cannot be built. Their counting period is plan-gated: Free allows one rule at a 10-second
period and nothing longer, Pro reaches one minute, Business ten, and an hour is
Enterprise-only. `portofoliu.app` is on the Free plan, so an hourly cap is no more
expressible there than in the Workers binding — a WAF rule would be *worse* than what
already ships. The limits above are what the platform actually offers, and they are
per-minute ceilings. `apps/web/README.md` records the same conclusion as an accepted
residual risk.

### What this does not close

Written down rather than glossed, because every one of these is real:

- **A per-minute ceiling is not an hourly cap.** An attacker pacing at 7 logins a minute
  from one IP, or spreading across many IPs, stays under it indefinitely. What the limits
  stop is a loop, not a patient adversary. Neither the Workers binding (10s/60s only) nor
  the Free-plan WAF can express "5 per hour".
- **The rate limiter is per Cloudflare location and eventually consistent** by design.
  Treat the numbers as a ceiling on sustained abuse, not an exact accounting.
- **`SIGNUP_SECRET` is a shared bearer value, not authentication.** Anyone who learns it
  can do everything `apps/web` can, including reaching the refused endpoints. It is a
  Worker secret on two workers and never leaves them, but it is one value, not a per-request
  signature, and there is no replay protection.
- **Every limiter fails open.** If the binding is missing or throws, the request is allowed.
  A limiter outage degrades to today's behaviour rather than to a locked-out site; that is a
  deliberate availability-over-security choice at this scale. It is not a silent one: every
  such request writes an error-severity line naming the binding, and a missing binding is
  worded differently from one that failed, because one is fixed by a deploy and the other is
  not. `withinRateLimit` in `packages/shared/src/rateLimits.ts` is the single place that
  decides this, for all three workers (KFI-136). Read those lines with `wrangler tail
  --status error`, not a Workers Logs query — `head_sampling_rate` discards most records on
  `web` and `cms`; see [Alerting](operations.md#alerting-and-what-it-cannot-see).
- **The middleware fails open on rate limiting under `next dev`**, which has no Cloudflare
  context. The refusals do not need a binding and work everywhere.
- **`/admin` itself is not rate limited** — only `/api`. It is owner-gated and its login
  goes through the limited endpoint, but an unauthenticated flood of admin page renders is
  not counted.
- **Email quota is still reachable through `apps/web`** at 3 forgot-password requests per
  minute per IP, Turnstile notwithstanding. Turnstile raises the cost of automating that;
  it does not make it impossible.
- **Nothing here is a per-account limit.** A single active member can still exhaust
  their own quotas (below) as fast as the rate limiter allows.

### Per-tenant quotas

An active member cannot fill D1 or R2 without limit. `apps/cms/src/hooks/quota.ts`
enforces, on create only, per tenant: **20 accounts, 300 holdings, 200 research notes,
100 tags, 500 calendar entries, 50 documents, 10 personal API keys, 200 MB of uploads total,
25 MB per file.**
The refusal is a plain sentence naming the limit, not a stack trace. **The owner has the
same ceilings multiplied by ten** — 200 accounts, 3,000 holdings, 100 keys, 2 GB — which is
generous enough never to be met in practice and still finite, where it used to be no ceiling
at all. That ceiling belongs to the *account*, not to the surface: the owner's own `pat_`
key is bound by the owner's numbers, not by a member's. Only the `agent` identity is exempt,
because it writes for no member. Updates are never blocked — a member at the ceiling must
still be able to edit what they already have.

The numbers are two orders of magnitude above real use (the owner's own tenant is 6
accounts, 7 holdings, 2 research notes, 5 tags after a year) and far below what costs
anything: 200 MB against R2's 10 GB free tier is fifty tenants before the bucket bills.
They live in code, not in the schema, so raising one is a redeploy rather than a
migration.

## Prerequisites

- Node >= 22 (CI uses 24)
- pnpm 11 — the exact version is pinned by `packageManager` in the root `package.json`
- [Bun](https://bun.sh) for `scripts/` and for `apps/cms`'s pre-migration backup
- A Cloudflare account on **Workers Paid** — the CMS bundle exceeds the free size limit
- `wrangler login`, for anything that talks to Cloudflare

## Quickstart

```bash
pnpm install
pnpm dev          # every app in parallel
```

Before `pnpm dev` gives you a working admin, three files have to exist. None of them is
committed; all are covered by `.gitignore`. **Create them from the app READMEs — the
values are secrets and are not printed anywhere in this repo.**

| File                             | Contains                                                    | How to create it |
| -------------------------------- | ----------------------------------------------------------- | ---------------- |
| `apps/cms/.env`                  | `PAYLOAD_SECRET`, `SIGNUP_SECRET`                            | [`apps/cms/README.md`](../apps/cms/README.md#local-development) |
| `apps/cms/.dev.vars`             | both of the above — the **same values** as `.env`             | same |
| `apps/prices/.dev.vars`          | `AGENT_API_KEY`, `REFRESH_TOKEN`                             | [`apps/prices/README.md`](../apps/prices/README.md#bindings-and-secrets) |
| `apps/web/.dev.vars`             | `CMS_DEV_URL`, `SIGNUP_SECRET`, `REFRESH_TOKEN`, `DEV_LOGIN_EMAIL`, `DEV_LOGIN_PASSWORD` | [`apps/web/README.md`](../apps/web/README.md#local-development) |

`apps/cms/.env.example` and `apps/cms/.dev.vars.example` exist as templates. `PAYLOAD_SECRET`
has to be identical in both of its files or the local admin logs you out with "invalid
token", and `SIGNUP_SECRET` has to be identical across all three files or local signup
answers 403; that procedure is documented once, in the cms README.

Shared dependency versions (react, typescript, wrangler, `@types/*`) are pinned once in the
`catalog:` block of `pnpm-workspace.yaml`. Change them there, not per package.

## Scripts

Run from the repo root. Each fans out across the workspace.

| Script           | What it does                                                                 |
| ---------------- | ---------------------------------------------------------------------------- |
| `pnpm dev`       | Every app's dev server, in parallel                                          |
| `pnpm build`     | Builds every app in topological order                                        |
| `pnpm run deploy` | Deploys cms, then prices, then web — **and runs its own builds**              |
| `pnpm check`     | Biome lint + format with `--error-on-warnings`; identical to CI              |
| `pnpm check:fix` | The same, applying safe fixes                                                |
| `pnpm typecheck` | `tsc` across every package; assumes `pnpm types` has already run             |
| `pnpm types`     | Regenerates every committed generated file — `worker-configuration.d.ts`, `cloudflare-env.d.ts`, `payload-types.ts`, `importMap.js`, React Router route types |
| `pnpm test`      | `vitest` where a package declares it (today: `apps/prices`, inside workerd)  |

Builds, typechecks, type generation and tests all run **without** Cloudflare credentials:
no top-level binding is marked `remote`, so they use miniflare seeded from the committed
migrations. CI therefore needs no Cloudflare secrets at all.

Per-app scripts (`deploy:database`, `payload migrate:create`, `preview`, …) are documented
in the app READMEs.

### One-off scripts

`scripts/` holds maintenance programs run by hand with Bun. They talk to the deployed CMS
over its REST API using the key in `apps/cms/.admin-credentials.local`.

```bash
bun run scripts/seed.ts                                   # localhost:3000, the default
CMS_URL=https://cms.portofoliu.app \
  bun run scripts/seed.ts --production                    # the deployed CMS
```

`seed.ts` fills an empty CMS with clearly-labelled **sample** accounts, holdings, tags,
research notes and events for the owner to edit into real data, and provisions the `agent`
machine user. It is idempotent against the database: every record is matched on its natural
key, the agent user is skipped if its email already exists, and the `AGENT_*` block in the
credentials file is rewritten in place rather than appended — so no run can rotate a working
key out from under `apps/prices`. It does not write `user-settings`; every field there
has a `defaultValue`.

Against a **local** CMS it also writes a price for each seeded symbol and the two FX rates
the sample currencies need. Those numbers are invented, so a run against any other CMS
skips them: there the price cron writes the real ones. Without them every price-feed holding reads as
unvalued and every RON figure as unconvertible, which is a sample ledger that cannot show
what the app is for.

`CMS_URL` defaults to `http://localhost:3000`, and pointing it elsewhere is refused unless
`--production` is passed as well. Writing sample data into the live database should take two
deliberate acts, not one forgotten environment variable.

The per-collection totals it prints come from `COLLECTION_SLUGS` in `@portfolio/shared` —
**adding a collection to `apps/cms/src/payload.config.ts` means adding its slug there too**,
or the new collection is silently missing from the report.

## Deploying

Production follows `main`: every push to `main` that passes CI is deployed by the `deploy`
job in `.github/workflows/ci.yml`, in the order below, and each worker is then checked to
serve the new commit on `GET /version`. The same steps run by hand from a clean checkout of
`main`:

```bash
pnpm run deploy
```

Do **not** chain `pnpm build && pnpm run deploy`: the deploy scripts build for themselves and
the extra build is pure waste.

The order is spelled out explicitly in the root `deploy` script and it matters:

1. **`cms`** — it owns the D1 schema and is the service-binding target of the other three.
   Its `deploy:database` leg applies Payload migrations against the **remote** D1 (after
   taking a backup) before the worker ships. This is the only code path in the repo that
   touches production data.
2. **`web`** — binds to `cms` and `prices`. Goes back to back with `cms`; see the window
   below.
3. **`mcp`** — binds to `cms`, and redirects members to `web` for consent, so it ships after
   both. A member who reaches consent on a `web` that has no `/connect` route yet loses the
   whole OAuth flow.
4. **`prices`** — binds to `cms` only, and nothing user-facing waits on it.

**One edge runs the other way, and it is a first-deploy problem only.** `cms` binds
`portfolio-mcp`'s `GrantErasure` entrypoint so account erasure can revoke a member's OAuth
grants (see the erasure section of [`apps/cms/README.md`](../apps/cms/README.md)). Wrangler
rejects an upload that names an entrypoint the target worker does not export, so the change
that *introduces or renames* that entrypoint must ship on `mcp` first:

```bash
pnpm --filter mcp deploy   # only when the entrypoint is new or renamed
pnpm run deploy
```

**Forgetting that line is recoverable, but not free.** `pnpm --filter cms deploy` runs
`deploy:database` *before* it uploads the worker, so a `cms` deploy that is about to be
rejected has already taken the backup and applied the migrations against production D1. You
are then holding a migrated database and the older worker code, which is the same state a
half-finished deploy leaves and is fixed the same way: ship `mcp`, then re-run the `cms`
deploy — `payload migrate` is a no-op the second time, and `pnpm --filter cms run deploy:app`
skips the database leg entirely if there is nothing pending.

Once both sides are live the order above is unaffected: neither worker's entrypoint changes,
and `mcp` keeps shipping after `web` for the consent-route reason in step 3. The root
`deploy` script is deliberately **not** reordered to put `mcp` first — that would break the
consent-route constraint in step 3, which holds on every deploy rather than on one.

Deploying `web`, `mcp` or `prices` against a CMS that has not been migrated yet gives you a
worker calling for fields that do not exist. See [`docs/operations.md`](operations.md) for the
migration rules, the backup/restore procedure, and what to do when a migration fails
half-applied.

**The `cms` → `web` window is not neutral for account recovery.** `cms` learns to refuse
`forgot-password`, `reset-password`, `verify/*` and `resend-verification` to anything
without the front-door header, and it is the older `web` — deployed two steps later — that
does not yet send one. Between the two deploys those four flows answer `403`. Sign-in,
the dashboard and everything else are unaffected. Run the two legs back to back and do not
leave a half-deployed pair overnight; if a deploy has to be abandoned midway, ship `web`
before walking away.

Two things to expect when a deploy changes a hostname. A brand-new custom domain refuses
connections for a minute or two while Cloudflare provisions its certificate — poll it
rather than assuming the deploy failed. And `deploy:database` needs a Cloudflare token with
a **D1 scope**, which a Workers-only token does not have; when there are no pending
migrations, `pnpm --filter cms run deploy:app` ships the code on its own.

## Secrets

Three places, each with one job.

| Where                                | Scope                     | What lives there                                       |
| ------------------------------------ | ------------------------- | ------------------------------------------------------ |
| `wrangler secret put … --name <worker>` | Deployed workers       | The real values. Set once per worker; not readable back. |
| `<app>/.dev.vars` (+ `apps/cms/.env`) | Local dev only           | Local copies. Gitignored.                              |
| `apps/cms/.admin-credentials.local`  | Your machine only         | Owner and agent credentials, and `REFRESH_TOKEN`.      |

`apps/cms/.admin-credentials.local` is written by `scripts/seed.ts` and matched by the
`*.local` rule in `.gitignore`. It holds `EMAIL` / `PASSWORD` / `API_KEY` for the owner,
`AGENT_EMAIL` / `AGENT_PASSWORD` / `AGENT_API_KEY` for the machine user, and
`REFRESH_TOKEN`. It is the source the `wrangler secret put` lines below read from.

| Secret           | Worker                              | Purpose                                 |
| ---------------- | ----------------------------------- | --------------------------------------- |
| `PAYLOAD_SECRET` | `portfolio-cms`                     | Signs sessions; also derives API keys   |
| `SIGNUP_SECRET`  | `portfolio-cms`, `portfolio-web` | Gates `POST /api/users/register` and the web front-door endpoints; same value on both |
| `MCP_FRONT_DOOR_SECRET` | `portfolio-cms`, `portfolio-mcp` | Gates `POST /api/api-keys/grant` only; separate from `SIGNUP_SECRET` |
| `MCP_CONSENT_REQUEST_SECRET` | `portfolio-web`, `portfolio-mcp` | Seals the MCP consent *request*; same value on both |
| `MCP_GRANT_SIGNING_KEY` | `portfolio-web` **only** | Ed25519 private key that signs the consent *grant* |
| `MCP_GRANT_PUBLIC_KEY` | `portfolio-cms`, `portfolio-mcp` | The public half; verifies a grant, cannot make one |
| `AGENT_API_KEY`  | `portfolio-prices`                  | Authenticates the cron worker to the CMS |
| `REFRESH_TOKEN`  | `portfolio-prices`, `portfolio-web` | Authorises `POST /refresh`; same value on both |
| `ADMIN_TOKEN`    | `portfolio-prices`, `portfolio-backup` | Operator-only secret (`X-Admin-Token`) for `/backup`, `/report`, `/housekeeping` and detailed `/health` |
| `CF_ACCOUNT_ID`  | `portfolio-backup` **only**         | Cloudflare account ID for D1 REST export |
| `CF_API_TOKEN`   | `portfolio-backup` **only**         | Least-privilege Cloudflare API token (`D1: Edit` only) for nightly exports |
| `ALERT_TO`       | `portfolio-prices`, `portfolio-backup` | Operator mailbox for cron/backup failure notices |
| `TURNSTILE_SITE_KEY` | `portfolio-web`                 | The widget's public key; rendered into the page |
| `TURNSTILE_SECRET`   | `portfolio-web`                 | Server-side `siteverify`; never leaves the worker |

`SIGNUP_SECRET` now does more than its name says. It is the **front-door header** on every
call `apps/web` makes to the CMS, and the CMS treats a request carrying it as having come
through the front door rather than off the public internet (see [The public CMS
origin](#the-public-cms-origin)). The name is unchanged on purpose: renaming a header
across two independently deployed workers breaks signup for the window between the two
deploys and buys nothing.

**The MCP consent baton is deliberately asymmetric, and only on one of its two legs.** The
*grant* — the token that names a `userId` and lets the CMS mint a key for that account — is
signed by an Ed25519 private key `portfolio-web` alone holds, because `web` is the only
worker with the member's session and so the only one that can honestly say "this person
approved this". `cms` and `mcp` hold nothing but the public half, so neither can forge a
grant naming an arbitrary account. The *request* leg — the token `mcp` redirects to
`/connect` with — stays a symmetric HMAC, because forging one buys an attacker nothing
except a consent screen the member still has to approve by hand. Generate the pair with
`bun scripts/mcp-grant-keypair.ts`; both halves are base64 of the DER WebCrypto exports
(PKCS#8 private, SPKI public). Never install `MCP_GRANT_SIGNING_KEY` on any worker but
`portfolio-web`.

```bash
wrangler secret put PAYLOAD_SECRET --name portfolio-cms    # one time only

SIGNUP=$(openssl rand -hex 32)                             # one time only, all three workers
printf '%s' "$SIGNUP" | wrangler secret put SIGNUP_SECRET --name portfolio-cms
printf '%s' "$SIGNUP" | wrangler secret put SIGNUP_SECRET --name portfolio-web
printf '%s' "$SIGNUP" | wrangler secret put SIGNUP_SECRET --name portfolio-mcp

ASK=$(openssl rand -hex 32)                                # one time only, web and mcp
printf '%s' "$ASK" | wrangler secret put MCP_CONSENT_REQUEST_SECRET --name portfolio-web
printf '%s' "$ASK" | wrangler secret put MCP_CONSENT_REQUEST_SECRET --name portfolio-mcp

bun scripts/mcp-grant-keypair.ts                           # prints the pair and these lines
# MCP_GRANT_SIGNING_KEY  -> portfolio-web ONLY
# MCP_GRANT_PUBLIC_KEY   -> portfolio-cms and portfolio-mcp

grep '^AGENT_API_KEY=' apps/cms/.admin-credentials.local | cut -d= -f2- \
  | wrangler secret put AGENT_API_KEY --name portfolio-prices
grep '^REFRESH_TOKEN=' apps/cms/.admin-credentials.local | cut -d= -f2- \
  | wrangler secret put REFRESH_TOKEN --name portfolio-prices
grep '^REFRESH_TOKEN=' apps/cms/.admin-credentials.local | cut -d= -f2- \
  | wrangler secret put REFRESH_TOKEN --name portfolio-web
```

**Turnstile provisioning.** The production widget is named
`portofoliu`, allows `portofoliu.app` only, and runs at `mode: managed`, `clearance_level:
no_clearance`. It was updated in place for the rename (ADR-005), so the sitekey and
`TURNSTILE_SECRET` did not change. Only if provisioning from scratch on a new account does a
new widget need to be created (requiring `Account.Turnstile:Edit` / `challenge-widgets.write`):

```bash
wrangler turnstile widget create "portofoliu" \
  --domain portofoliu.app \
  --mode managed --json          # leave pre-clearance OFF — see below
```

Take `sitekey` and `secret` from the output and install them, never echoing the secret:

```bash
wrangler secret put TURNSTILE_SITE_KEY --name portfolio-web   # paste the sitekey
wrangler secret put TURNSTILE_SECRET --name portfolio-web     # paste the secret
```

**Pre-clearance must stay off.** A new widget defaults to `pre_clearance: false` /
`no_clearance`, which issues a one-time token per form and sets **no cookie**. Turning it
on adds a `cf_clearance` cookie to the visitor's browser and would falsify the privacy
notice's "exactly two cookies" claim. `apps/web/e2e/turnstile.spec.ts` asserts the
browser holds no cookie at all on those two screens, and that Cloudflare is the only
other host the pages talk to — re-run it after installing the real keys.

Locally, `apps/web/.dev.vars` carries Cloudflare's public
[testing keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/)
(`1x00000000000000000000AA` / `1x0000000000000000000000000000000AA`), which always pass.
`turnstile.server.ts` accepts a testing-key result only under `import.meta.env.DEV`, and
that branch is statically removed from the deployed bundle.

Rotating `PAYLOAD_SECRET` invalidates every session **and every API key** — the stored keys
are encrypted with it. Plan for re-issuing `AGENT_API_KEY` in the same maintenance window.

## A day in the life

1. Every 15 minutes, Cloudflare fires the cron on `portfolio-prices`. The run reads
   the tenant's `user-settings` row and its open holdings from the CMS, resolves a quote per price-feed symbol
   through the source chain, and refreshes the FX rates those quotes need. A quote or a rate
   that is genuinely new becomes a row; one that is not newer confirms the stored row instead
   (see [Staleness thresholds](operations.md#staleness-thresholds)).
2. It then calls `computeNetWorth` over the holdings, the latest prices and the latest FX
   rates, and upserts **one `snapshots` row per UTC day**. Re-running within the same day
   updates that row, always — a run that could value fewer holdings than the stored one
   still writes, and records the degradation in `price-fetch-log`, because a day with a
   known hole in it beats a day missing from the history. The only account that gets no row
   is one whose holdings could not be read at all.
3. The web dashboard does not read snapshots for today's number. It re-runs the same
   `computeNetWorth` over live CMS reads on every page load, so the figure is current to the
   last successful refresh. Snapshots are the history behind the chart.
4. A holding that cannot be valued is never silently dropped or counted as zero: it appears
   in the ledger with its reason (`missing-price`, `missing-fx`, `invalid-multiplier`, …) and
   is counted in `unvaluedCount`. A price or a rate is flagged stale only when no refresh has
   confirmed it in time (see [Staleness thresholds](operations.md#staleness-thresholds)).
5. You can force a run at any time — the dashboard's refresh button, or
   `POST /refresh` on the prices worker. See [`docs/api.md`](api.md#triggering-a-price-refresh).

## Documentation

| Document                                          | Covers                                                    |
| ------------------------------------------------- | --------------------------------------------------------- |
| [`docs/api.md`](api.md)                       | The REST API: keys, roles, query syntax, every collection, worked examples |
| [`docs/operations.md`](operations.md)         | Running it: cron, diagnosis, staleness, migrations, backups, limits |
| [`apps/cms/README.md`](../apps/cms/README.md)         | Data-model rationale, migrations, the CMS worker           |
| [`apps/web/README.md`](../apps/web/README.md)         | Routes, the dashboard's data path, the front end           |
| [`apps/prices/README.md`](../apps/prices/README.md)   | The price engine: sources, FX, snapshots, the valuation module |
| [`apps/backup/README.md`](../apps/backup/README.md)   | The isolated nightly D1 backup worker and erasure-ledger pruner |

## CI

All workflows run on GitHub-hosted runners. None of them uses a self-hosted runner, so a pull
request from a fork can never run code on a private machine.

| Workflow | Runs on | What it does |
| -------- | ------- | ------------ |
| `ci.yml`, job `ci` | every pull request and every push to `main` | Install, regenerate types, a bare `git diff --exit-code` (any drift in a committed generated file fails the build), lint, typecheck, test, build, then boot the CMS worker in local workerd and require `GET /version` to answer 200. A throwaway `PAYLOAD_SECRET`, no Cloudflare credentials. |
| `ci.yml`, job `e2e` | every push to `main` | Playwright against a throwaway local stack it builds and seeds itself. |
| `ci.yml`, job `deploy` | every push to `main` of `kronstadtsoft/portofoliu` | Deploys the five workers and checks each serves the new commit. The only job with deploy secrets, behind the `production` environment. |
| `drift.yml` | daily, `kronstadtsoft/portofoliu` only | Compares each deployed worker's commit with `main`. Read-only. |
