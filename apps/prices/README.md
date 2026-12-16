# prices (`portfolio-prices`)

The price engine. A cron worker that, every 15 minutes, fetches a quote for every
price-feed holding and every watched research note, refreshes the FX rates those quotes
need, and then walks the accounts one at a time: net worth recomputed, one snapshot per
day, and every price alert that account has written evaluated against the quotes that just
landed. It owns no data of its own: everything is read from and
written back to `apps/cms` over the `CMS` service binding.

Health / last run: `GET /` on `https://prices.portofoliu.app` (`PRICES_ORIGIN` in
`packages/shared/src/types.ts`).

> The `.ts` files in this repo carry no comments — a repo-wide hook strips them. This
> file is where the reasoning lives.

This file is the *rationale*: why the engine is built this way. For the operator's view —
what a run does, how to read `price-fetch-log`, how to add a ticker or a source, what the
platform limits are — see [`docs/operations.md`](../../docs/operations.md). For triggering a
run over HTTP and reading the summary, see
[`docs/api.md`](../../docs/api.md#triggering-a-price-refresh).

## Bindings and secrets

| Binding           | Kind          | Notes                                                     |
| ----------------- | ------------- | --------------------------------------------------------- |
| `CMS`             | Service       | `portfolio-cms`. Every CMS call goes through it.           |
| `BACKUPS`         | R2 bucket     | `portfolio-backups`. D1 dumps, the alert book, alert retries, the heartbeat, the weekly reports. |
| `ERASURE_LEDGER`  | R2 bucket     | `portfolio-erasure-ledger`. Dedicated EU bucket for account erasure records (separate from `portfolio-backups`, so `portfolio-cms` has zero access to full D1 dumps). |
| `EMAIL`           | `send_email`  | Cloudflare Email Sending, same shape as `apps/cms`.        |
| `D1_DATABASE_ID`  | Var           | Which database the backup job exports. Already public in `apps/cms/wrangler.jsonc`. |
| `ALERT_FROM`      | Var           | `alerts@portofoliu.app`. Operator mail only — the service talking about itself. Must stay on the zone onboarded for Email Sending (see ADR-005). |
| `MEMBER_MAIL_FROM`| Var           | `no-reply@portofoliu.app`. Member mail: the price alerts below, sent to the account's own address. Same zone, deliberately not the same sender. |
| `AGENT_API_KEY`   | Worker secret | The `agent` user's Payload API key.                        |
| `REFRESH_TOKEN`   | Worker secret | Shared secret with `portfolio-web` for `POST /refresh` only. |
| `ADMIN_TOKEN`     | Worker secret | Operator-only secret for `/backup`, `/report`, `POST /housekeeping`, and the authenticated health payload (`X-Admin-Token`). |
| `CF_ACCOUNT_ID`   | Worker secret | Account the D1 REST export is called against.              |
| `CF_API_TOKEN`    | Worker secret | Cloudflare API token for the D1 REST export. Account-wide D1 permission — read the blast-radius note below before creating it. |
| `ALERT_TO`        | Worker secret | Where alerts go. A secret, not a var — it is the owner's personal mailbox, and it is kept out of the repo for the same reason the auth screens stopped printing it. |

The first two secrets live in `apps/cms/.admin-credentials.local` (gitignored) and are
mirrored into `apps/prices/.dev.vars` for local dev. To (re)install everything on the
deployed worker:

```bash
grep '^AGENT_API_KEY=' apps/cms/.admin-credentials.local | cut -d= -f2- \
  | wrangler secret put AGENT_API_KEY --name portfolio-prices
grep '^REFRESH_TOKEN=' apps/cms/.admin-credentials.local | cut -d= -f2- \
  | wrangler secret put REFRESH_TOKEN --name portfolio-prices

wrangler r2 bucket create portfolio-backups --jurisdiction eu
wrangler secret put CF_ACCOUNT_ID --name portfolio-prices
wrangler secret put CF_API_TOKEN  --name portfolio-prices
wrangler secret put ALERT_TO      --name portfolio-prices
```

`CF_API_TOKEN` is a **Cloudflare API token**, not the wrangler OAuth token: a Worker cannot
borrow the operator's `wrangler login` grant. Create it under *My Profile → API Tokens*
scoped to this account, with **Account → D1 → Edit** — Read is not enough for the export
endpoint, verified against the live API; see below. The `d1:write` scope on
the OAuth token documented in `docs/operations.md#token-scopes` is for the CLI and does not
reach this worker.

**"One permission" is not the same as "small".** D1 Edit is account-wide — Cloudflare
describes it as "grants write access to D1" and it is not scoped to a single database — so
the token in this worker is full read *and destroy* on `portfolio-db-eu` itself, not merely on
the backups it takes. Whoever holds it can drop the production database. Compromising the
prices worker therefore compromises production data, and the backups this token exists to
create are stored in a bucket the same token's holder cannot touch only because R2 is a
different permission. Treat `CF_API_TOKEN` as a production-database credential that happens
to live in a price-fetching worker, and rotate it on that basis.

**D1 Read is not enough — verified against the live API, 2026-08-04.** The export endpoint
is semantically a read, but a Read-scoped token on this account was refused with HTTP `401`,
code `10000` "Authentication error" on `POST …/d1/database/{id}/export`; switching the same
token to **D1 Edit** (token value unchanged) made the export succeed immediately. Do not
respend this experiment: Edit is the minimum, and the blast-radius paragraph above is the
price of admission. Note that `401`/`10000` — nominally an *authentication* error — is also
how the D1 API reports an under-scoped token, so do not read that status as "wrong token"
before checking the scope.

There is one genuinely tokenless design if the blast radius ever stops being acceptable:
dump inside the `cms` worker through its D1 binding (serialise `sqlite_master` DDL plus all
rows in one atomic `batch()` for a consistent read) into an R2 binding on `portfolio-backups`.
No API token would exist at all. The cost is a hand-rolled dump instead of Cloudflare's
purpose-built consistent-snapshot export — more custom code to trust during an incident —
which is why the token path was chosen.

Without `CF_ACCOUNT_ID`, `CF_API_TOKEN` or the bucket, the *refresh* still runs normally —
only the backup and the alert bookkeeping fail, and they fail loudly with the secret's name
in the message.

`wrangler types` is pointed at the empty, committed `typegen.env` rather than being left
to discover `.dev.vars`. Otherwise the generated `worker-configuration.d.ts` would embed
the local secret names and a hash of their values, so it would differ on every machine
and CI's `git diff --exit-code` drift gate could never pass. The two secrets are instead
declared by hand in `env.d.ts`, which merges into the generated global `Env`. Same trick,
same reason, as `apps/cms/typegen.env`.

## HTTP surface

| Route          | Method | Auth                        | Purpose                                    |
| -------------- | ------ | --------------------------- | ------------------------------------------ |
| `/`, `/health` | GET    | none                        | Liveness only: `{service, status, time}`.  |
| `/`, `/health` | GET    | `X-Refresh-Token` header    | The same, plus `lastRun` and `lastRunError`. |
| `/version`     | GET    | none                        | `{ commit }`: the stamped `DEPLOYED_COMMIT`, or `null`. |
| `/watchdog`    | GET    | none                        | Whether every cron job landed recently. `200`/`503`. |
| `/refresh`     | POST   | `X-Refresh-Token` header    | Run a refresh now. Returns the run summary. |
| `/backup`      | GET    | `X-Refresh-Token` header    | List the dumps in R2, newest first.        |
| `/backup`      | POST   | `X-Refresh-Token` header    | Export D1 to R2 now. Returns the key.      |
| `/report`      | GET    | `X-Refresh-Token` header    | The newest weekly price-failure report. `404` before the first one. |
| `/report`      | POST   | `X-Refresh-Token` header    | Build and store a report over the last 7 days now, and write the `report` heartbeat. Returns it. |
| `/housekeeping` | POST | `X-Refresh-Token` header    | Run the nightly chores now: replay the erasure ledger, prune `price-fetch-log`, delete accounts past their retention. Returns each chore's answer. |

`/refresh` answers `200` on a clean run, `207` when the run finished but collected
non-fatal errors (a symbol that no source could price, a rejected write), and `502` when
the run could not start at all — typically the CMS being unreachable. Phase 4 can call it
after a holding is edited instead of waiting for the next cron tick.

**The unauthenticated health payload is three fields and nothing else.** It used to carry
the whole last-run summary, which is a detailed description of a private portfolio:
`totalValue`, every symbol held, how many holdings could not be valued, and error strings
that name the instruments that failed. `baseCurrency` went too — on its own it is a small
thing, but it is still a fact about the portfolio rather than about the service, and the
rule is easier to keep when it is "the anonymous response says nothing about the data"
than when it is "…says nothing important about the data". The detail is still one header
away: the *same* `X-Refresh-Token` that authorises `POST /refresh` also unlocks
`GET /`, so debugging costs a `-H` and no new secret.

The token is compared by hashing both sides with SHA-256 and handing the two digests to
`crypto.subtle.timingSafeEqual`. A plain `!==` on the strings leaks, through its timing,
how many leading bytes of a guess were right, which is enough to walk a token out of the
worker one byte at a time. Digesting first means the compared buffers are always 32 bytes,
so the comparison leaks neither content nor length.

The last-run summary is a module-level variable, deliberately. It is free, and an isolate
that has served a cron tick will usually still be warm when the health check arrives. It
is a convenience, not a source of truth — the source of truth is the `snapshots` and
`price-fetch-log` collections. Nothing is spent on KV or a Durable Object to make a
debugging aid survive an isolate eviction.

### Overlap protection

A module-scope in-flight promise collapses concurrent refreshes: if a cron tick and a
`POST /refresh` (or two `POST /refresh`es) land while a run is still going, the later
callers `await` the *same* promise instead of starting a second run. Two runs racing over
the same symbols would fight over the `[symbol, fetchedAt]` unique index and could
interleave their snapshot writes.

**This is best-effort and per-isolate, and it is meant to be.** Cloudflare can run several
isolates for one worker, and nothing here coordinates across them; a genuine cross-isolate
lock needs a Durable Object. What this does buy is protection against the overwhelmingly
common case — a warm isolate serving both the cron tick and a manual refresh — for the
cost of one variable. The real defences against a lost update are the ones in the data
layer: the unique indexes, and the snapshot upsert's re-read-and-retry.

## Architecture

```
index.ts          fetch() + scheduled(); the routes and the token check
  jobs.ts         CRON_JOBS: which cron runs which job, and its heartbeat
  refresh.ts      the overlap guard and the lastRun /health reports
  run.ts          the whole refresh, start to finish; run deadline; the stage order
    stageClock.ts the per-stage timings, and the error a thrown run carries them in
    pool.ts       mapLimited: the fixed-width pool the tenant stages run through
    cms.ts        typed client over the CMS service binding (cmsTypes.ts holds the shapes)
      cmsAlerts.ts  the alert half of that client: rules, previous closes, events, prune
    lookup.ts     the reads: user-settings, holdings, latest price/fx rows
                  the per-symbol source chain is @portfolio/shared/quotes
    fx.ts         frankfurter → er-api, one call covers every currency
    stages.ts     the writes: prices, fetch log
    fxStage.ts    fx once per base currency: latest read, provider call, write, confirmation
    confirm.ts    when a stored price or rate is confirmed, and the one bulk PATCH that does it
    tenantRun.ts  one account's half of a run: net worth, snapshot, alerts
      snapshot.ts   the daily snapshot upsert — it always writes; see Snapshots
      alertsEval.ts the alert stage: what to read, what to record, what to mail
        alertRetry.ts  the firings a run could not record, kept in R2 for the next run
        alertRules.ts  pure: did this reading cross this rule's line, and what it says
  backup.ts       the nightly D1 → R2 export, and the manual one
    retention.ts  which dumps are expendable, and the pruning that follows
  weeklyReport.ts the weekly report: read 7 days of failures, store in R2, serve the newest
    report.ts     pure: group failed price-fetch-log rows into the report
  alerts.ts       the R2 operator alert book, and the four things that write to it
    alertPolicy.ts  pure: what counts as degraded, and when to actually send
    mail.ts       the send_email binding, and the one place each `From:` is decided
  heartbeat.ts    one /watchdog record per job: written by cron, read by a monitor
  secrets.ts      the "name the missing secret" gate, shared by run and backup
  log.ts          the one-line JSON log shape

@portfolio/shared  computeNetWorth() — pure valuation math, shared with apps/web
  networth.ts      the valuation itself (conversion.ts holds the FX arithmetic)
  time.ts          ageInMinutes/Hours/Days, the clock arithmetic it measures with
```

Every module that talks to the network splits the *parsing* out of the *fetching*:
`parseYahooChart`, `parseCnbcQuote`, `parseGoldApiPrice`, `parseBvbDetails`,
`parseFrankfurter`, `parseErApi` are all pure functions over an already-decoded body.
That is what makes the test suite able to cover every provider without a single network
call, using fixtures captured from the real endpoints.

A source never throws. `fetchQuote` returns
`{ ok: true, quote } | { ok: false, failure: { kind, message } }`, and the chain records
every attempt. A provider going down is data, not an exception — it ends up in
`price-fetch-log` rather than in a stack trace nobody reads.

### The per-tenant loop

A run has a shared half and a per-account half, and the split follows the data. `prices` and
`fx-rates` are symbol-keyed and tenant-agnostic: two accounts holding `ASML.AS` want the same
row, and fetching it twice would be two subrequests, two writes racing the
`[symbol, fetchedAt]` unique index, and two chances of disagreeing. So `run.ts` gathers every
account's `user-settings`, holdings, watched notes and active alerts first, prices the
**union** of every symbol once, and hands the resulting maps to every account as
`SharedPrices`. The previous-close lookup that the day-move rule needs is batched the same
way, over the union of the symbols that actually have such a rule.

**FX is shared the same way, keyed by base currency.** `fx-rates` rows are keyed by
`[base, quote, fetchedAt]` and know no owner, so `currenciesByBase` unions the currencies
every account has in play under its base currency, and `settleSharedFx` in `fxStage.ts` does
one latest-FX read, one provider call, one write pass and at most one confirmation `PATCH`
per distinct base. Each account
then reads the rates for its own base out of `SharedPrices.fxRates`. Six accounts on `EUR`
cost one Frankfurter call, not six. FX errors are run-level errors and name the base
(`no fx provider answered for EUR: …`), because no single account owns them.

`runTenant` in `tenantRun.ts` is what runs per account, and it is the only half that knows an
owner: `computeNetWorth` against *that account's* thresholds and its base currency's rates,
the day's snapshot upsert, then the alert stage, then the prune. Each one produces a
`TenantSummary`, and `RunSummary` carries them all under `perTenant` beside the totals — so a
run that went badly for one account says which.

**The gather is three reads, whatever the number of accounts.** `gatherTenants` reads open
holdings, watched research notes and active alerts for every account together: one
`where[owner][in]=…` query per collection, the three in parallel. `listByOwner` in
`cmsQuery.ts` reads each query in `id` order through `readAllPages`, which pages until
`hasNextPage` is false, and groups the rows by owner in the worker. `listUserSettings` uses the
same pager, so no account past the first 200 drops out of a run. `listByOwner` drops a row whose owner it did not ask for. A query names at most
50 owners (see [Every `[in]` list is split at 50](#every-in-list-is-split-at-50)). Past 50
accounts, each read becomes one query per 50 accounts.
Only the agent identity reaches across tenants, so this batching exists only here; the member
reads in `web` and `mcp` stay owner-scoped. The cost: a read that fails, fails for every
account. A failed holdings read skips every snapshot, and each account's `TenantSummary`
carries the error. Until October 2026 each account made its own three reads through a pool of
two, so `gatherMs` grew with the number of accounts.

**Accounts run side by side, in a pool of fixed width.** `runTenant` goes through `mapLimited`
with `TENANT_CONCURRENCY = 3`; each account makes one snapshot request at a time, then the
alert stage and the prune together. Accounts used to run one after another, and in October
2026 six accounts and ~21 symbols took 60–70 s: runs hit the 60 s deadline, and the last
account in the order lost its FX reads to the abort. Concurrency removes the sum; the width
bounds how many requests reach the CMS at once. The assumed limit is six: Cloudflare documents
a cap of six simultaneous open outbound connections per Worker invocation, and a request over
the cap waits for a free connection. Each CMS request starts its 5 s timeout when it is
issued, so a request that waits spends that timeout. The gather's three reads, and three
accounts times at most two requests, stay at six. Raise the width
only with evidence that the CMS keeps up and that the cap is not in play. `perTenant` keeps the
`user-settings` order.

`mapLimited` starts no new item once one has rejected. Items already in flight finish. The
work it runs collects its errors instead of throwing, so a rejection is a fault in the run
itself.

**"In play" is a wire contract, not a local optimisation**, so `currenciesInPlay` lives in
`packages/shared` next to `computeNetWorth` rather than in this worker's `mapping.ts`. It
decides which `fx-rates` rows ever get *written* — the currencies of the held symbols' prices
plus the currencies of the manual values, minus the base, and nothing else — which means it
also decides which rows a reader may sensibly ask for. `apps/mcp` asks for the same set for
that reason; when it asked for all of `CURRENCY_CODES` instead, it spent a metered follow-up
per currency this function had already decided would never have a row.

**One account cannot fail the run for the others.** The reads are wrapped exactly like every
other CMS read here: a rejection becomes a string in that account's `errors[]`, and an account
whose holdings could not be read at all is skipped with `snapshotAction: 'skipped-unreadable'`
rather than valued at zero. Its errors surface in the run summary prefixed with the owner id.
The one thing still fatal to the whole run is `user-settings` being unreadable or empty —
there is then no account to compute anything for.

### The source chain

**It lives in `packages/shared/src/quotes/`, not in this worker.** `apps/cms` refuses a
`holdings.symbol` no source recognises, and it has to ask the *same* chain a refresh asks or
the check is a second opinion rather than a check — and `cms` importing `prices` would invert
the deploy-unit boundary. So the sources moved to the shared package, behind the
`@portfolio/shared/quotes` export path so that `web` and `mcp`, which never fetch a quote,
do not carry a BVB scraper in their bundles. This worker imports it like any other consumer.

`quotes/*` all implement one interface: `id`, `supports(symbol)`, `fetchQuote(symbol)`.
`chain.ts` filters the ordered default list by `supports` and walks it until one answers,
so the chain for a symbol falls out of the symbol itself:

| Symbol shape | Chain                       |
| ------------ | --------------------------- |
| `AAPL`       | yahoo → cnbc                |
| `ASML.AS`    | yahoo → cnbc                |
| `TLV.RO`     | yahoo → bvb scrape          |
| `GC=F`       | yahoo → gold-api            |

**Yahoo** (`/v8/finance/chart/{symbol}`) is the primary for everything. It needs no
crumb, no cookie and no key, and it answers from Cloudflare's egress — verified live for
US, Amsterdam, LSE, Bucharest and COMEX symbols. A desktop `User-Agent` is sent; without
one the endpoint is much more willing to answer `429`. Only `meta` is read
(`regularMarketPrice`, `currency`, `regularMarketTime`), so `interval=1d&range=1d` keeps
the payload small. The symbol is interpolated raw rather than percent-encoded, because
`encodeURIComponent('GC=F')` produces `GC%3DF`, which the chart route does not resolve; a
character allowlist guards the interpolation instead.

**Currency normalisation is not optional, and it is not Yahoo-specific.** The LSE quotes
in `GBp` — pence, not pounds — and Yahoo reports that as the currency verbatim. Storing
`117.85 GBP` for a share worth `£1.18` is a hundredfold error that no downstream check
would catch. `currencies.ts` in `packages/shared` maps the known minor units (`GBp`, `GBX`, `ZAc`, `ILa`) onto
their major unit and divides by 100, and falls back to a generic rule for any unseen
`^[A-Z]{2}[a-z]$` code. Anything that does not land inside `CURRENCY_CODES` from
`@portfolio/shared` is rejected as `unknown-currency` rather than stored under a guess.

**CNBC** (`quote.cnbc.com/quote-html-webservice/quote.htm`) is the fallback for US and
western European listings. ADR-004 records why it replaced Stooq. It needs no key and no
cookie, and it answers from Cloudflare's egress. On 18 Oct 2026 it gave the same price,
currency and trade time as Yahoo for `AAPL`, `VOD.L`, `SAP.DE` and `ASML.AS`.
`cnbcSymbolFor` turns a Yahoo suffix into a CNBC country suffix (`VOD.L` → `VOD-GB`) and a
Yahoo share-class dash into a dot (`BRK-B` → `BRK.B`). It maps only the markets that answered
in that probe: US, London, XETRA, Amsterdam, Paris, Milan, Madrid, Swiss, Brussels, Lisbon,
Dublin, Helsinki, Stockholm, Oslo, Toronto and Sydney. Vienna, Warsaw, Copenhagen, Tokyo and
Bucharest did not answer, so the chain does not offer CNBC for them.

The parser reads `last` and `reg_last_time`, the regular-session price and its trade time.
A quote without a readable trade time is a `parse` failure, not a quote stamped with the
current time. CNBC answers `code` `0` for a quote, `1` for an unknown symbol and `3` for a
market it does not carry; anything other than `0` is `no-price`.

**The currency comes from each quote, not from a market table.** London instruments quote in
`GBp`, `GBP` or `USD` by instrument (`SGLN`, `VUSA` and `CSPX` on 18 Oct 2026), so a
per-market currency would be wrong for some of them. `currencyCode` goes through
`normalizeMinorUnits` and `toCurrencyCode` like every other source. `test/sources.test.ts`
reads the same `VOD.L` close through `parseCnbcQuote` and `parseYahooChart`, from bodies
captured at the same time, and requires them to agree to within 1%.

**The endpoint is undocumented.** It serves CNBC's own quote pages, and CNBC publishes no
terms for programmatic use. That is the same standing as the Yahoo chart endpoint. The
chain asks it only for a symbol Yahoo failed on, one request per symbol.

**gold-api** (`api.gold-api.com/price/XAU`) is the fallback for gold symbols. Note that it
and `GC=F` are *different instruments*: gold-api quotes spot XAU, `GC=F` is the COMEX
front-month future. Both are USD per troy ounce and they tracked ~1.4% apart on the day
this was written (spot 4043.70, future 4098.60) — the contango basis. Yahoo stays primary
so the stored series does not silently switch instrument between runs; gold-api only
takes over when Yahoo is down, and the substitution is visible in `prices.source`.

**BVB** (`bvb.ro/FinancialInstruments/Details/…?s=TLV`) is a real scraper, not a stub,
because it turned out to be needed less than expected but cheap to finish: Yahoo covers
`.RO` (`TLV.RO` → BVB, RON), so the scrape is a third-line fallback that should never
fire. It reads the `Ultimul pret` row and the `Data/ora` that follows it, parses the
Romanian number format (`36,9000`), and converts the Bucharest wall-clock timestamp to
UTC through `Intl` rather than a hardcoded offset, so it is right in both EET and EEST.

The parser works on *table rows*, not on offsets into the raw HTML. It splits the page
into `<tr>` blocks, reduces each to a `{label, value}` pair from its first two cells, and
then looks a label up. This matters for the timestamp, because the BVB page carries
**two** `Data/ora` rows: one closing the reference-price block near the top, one closing
the last-trade block that begins with `Ultimul pret`. The timestamp wanted is the one
belonging to the last trade, so the lookup starts at the row index where `Ultimul pret`
was found and takes the first `Data/ora` at or after it — the same intent the old
`html.slice(priceMatch.index)` had, but expressed against the document's structure
instead of against a byte offset that any reflow of the surrounding markup could
invalidate. Label matching is diacritic-insensitive (NFD-decompose, strip the combining
marks, lowercase), so `Ultimul preţ`, `Ultimul preț` and `Ultimul pret` all match and the
scraper does not break the day BVB fixes its encoding.

### FX

One provider call covers every currency in play: `frankfurter.dev` (ECB reference rates,
no key) with `open.er-api.com` behind it. Frankfurter does publish RON — verified live —
which matters because RON is the second currency of this portfolio and most no-key FX
APIs skip it.

`fetchedAt` on an FX row is the *provider's* value date (Frankfurter's `date` at midnight
UTC, er-api's `time_last_update_unix`), not the moment we fetched. That makes the write
naturally idempotent: 96 cron runs a day all see the same reference date and only the
first one adds a row. Storing the wall clock instead would add ~400 rows a day that all
say the same thing.

`checkedAt` is the other half of that trade. It is the *run clock* of the last refresh that
confirmed the rate, it is not part of the unique index, and it changes nothing about
identity or dedupe — but it is what `computeNetWorth` measures `fxStaleAfterHours`
against. The run that adds a row stamps it. Every later run whose provider answers with the
same value date moves it forward, and so does one that answers an older value date with a
rate within 0.5% of the stored one. The flag therefore follows the checks
and not the publication calendar: a weekend without an ECB publication keeps every rate
confirmed while the providers answer, and only a provider outage longer than the threshold,
or a cron that stops, makes a rate `stale-fx`.

A pair is confirmed only when its last confirmation is older than a quarter of the smallest
`fxStaleAfterHours` among the accounts on that base currency — about every nine hours at the
default 36 — so a rate costs a few writes a day rather than one per run. The confirmations
for one base currency go out as **one** bulk `PATCH /api/fx-rates?where[id][in]=…` that
carries only `{ checkedAt }`, so the subrequest spend is one per base currency rather than
one per currency pair. Accounts that share a base currency share that `PATCH`, because the
FX stage runs once per base.

### Idempotency

`[symbol, fetchedAt]` on `prices` and `[base, quote, fetchedAt]` on `fx-rates` are unique,
and Payload surfaces a violation as an HTTP **500**, not a 400 — indistinguishable from a
real server error at the call site. So nothing is ever inserted blind: the latest row for
each symbol and pair is read first, and only a quote whose timestamp is strictly newer than
what is already stored becomes a row. Because Yahoo's `regularMarketTime` is the last
*trade* time, a quote that is not newer is the normal case outside market hours — a run at
03:00 on a Sunday resolves every quote and adds no row.

**That run still records that it checked.** A quote that a source answered and that is not
newer than the stored row *confirms* the row: the run moves `prices.checkedAt` to its own
clock. `computeNetWorth` measures `priceStaleAfterMinutes` against `checkedAt`, never
against the trade time, so a closed market reads as confirmed and a symbol whose chain keeps
failing reads as `stale-price` once its last confirmation is older than the threshold. The
trade time stays on the row as `fetchedAt`, and every surface shows the day it traded.

A quote counts as usable when the magnitude guard below accepts it. A rejected quote
confirms nothing, and neither does a chain failure or a refused insert. A quote that is not
newer confirms the row only when the two agree: the same currency, and the same trade time
or a price within 0.5% of the stored one. An *older* quote from a fallback source that lags
the primary usually agrees, and then it confirms the row, whose trade day says how old the
trade is. An answer that disagrees does not vouch for the stored figure. The run confirms
nothing and records `not confirmed — <source> answered <figure>, stored <figure>` in
`price-fetch-log`, so the row turns stale after the threshold and the log says why. FX rates
follow the same rule, with the value date and the rate.

**A confirmation is written only when it is due.** A run moves `checkedAt` only when the
stored value is older than a quarter of the smallest `priceStaleAfterMinutes` among the
accounts that hold or watch the symbol — every other run at the default 120 minutes. While
the sources answer, a price is never older than a quarter of its threshold plus one cron
interval, so the flag stays off; when they stop, it appears between three quarters of the
threshold and the full threshold after the last successful check. So a symbol costs at most
one write per run — an insert or a confirmation, never both — and usually less. All the
confirmations of a run go out as **one** bulk `PATCH /api/prices?where[id][in]=…` per 50 rows
with `{ checkedAt }`, and the run stamps the new `checkedAt` on its own copy of each row rather
than reading the rows back. When a bulk write is refused, every symbol in that batch keeps its
earlier `checkedAt`, the run records one `confirmation rejected — …` row per symbol in
`price-fetch-log`, and the error turns the run summary into a `207`.

The latest-row read has a second job: it is also the fallback price. When a symbol's whole
chain fails, the last known row from the CMS is what net worth is computed from, with its
last `checkedAt` unchanged, so it turns `stale-price` once that is older than the account's
`priceStaleAfterMinutes`. A refresh never produces a snapshot with a hole in it just because
one provider was down.

Those reads are one request per 50 symbols, not one per symbol. `cms.listLatestPrices(symbols)`
issues a `where[symbol][in]=…&sort=-fetchedAt&limit=10×|batch|` query for each batch of 50
symbols and takes the *first* row it sees per symbol. That is exactly right, not an approximation: the page
is the globally newest N rows by `fetchedAt`, so anything outside it is older than
everything inside it, and a symbol's first appearance in the page is therefore its global
maximum. The one case the batch cannot answer is a symbol that does not appear in the page
at all — a dead feed whose last row has fallen far enough back — and for exactly those
symbols `lookup.ts` falls back to the old per-symbol query. So the common case is **one**
subrequest per 50 symbols instead of N, the pathological case adds one per unanswered symbol,
and neither can silently lose a fallback price. `listLatestFxRates` does the same with
`where[quote][in]` under a fixed `base`.

**The fallback half is the load-bearing half, and it is not this worker's alone.** The
batch was once copied into `apps/mcp/src/market.ts` without it, and the result was the bug
this paragraph exists to prevent: whichever held symbol had the oldest last trade — a US
name overnight, a European one after Amsterdam closed — fell off the page, came back
`missing-price`, and dropped out of the net worth the MCP reported while this worker's
snapshot still valued it correctly. The gap between the two paths then surfaced as a
percentage movement. Any read that batches latest rows owes the same per-key fallback.

That matters because this is a Workers **Paid** account: 1000 subrequests per invocation,
and every CMS call, every quote and every FX call spends one. The old shape cost
`2N + …` for the reads alone; a portfolio that grew to a few hundred price-feed holdings
would have started crowding the ceiling. The batched shape makes the read cost grow by one
request per 50 symbols, not one per holding, and the remaining per-symbol spend is the quote fetches themselves,
which is irreducible.

**`sort=-fetchedAt` is not a detail of those four queries, it is the premise of the whole
argument above**, so it is not written at the four call sites any more. `cmsQuery.ts` has one
`latestQuery(where, limit)` helper that owns `sort: '-fetchedAt'`, `depth: '0'` and the
limit, and the latest-row reads pass only their `where` clause and page size.
`firstPerKey` — "take the first row per key and ignore the rest" — is correct *only*
because the page arrives newest-first; a query that lost the sort would still return a
plausible page, still yield a row per symbol, and quietly hand back an arbitrary one. That
is a silent-wrongness bug of exactly the kind the rest of this file is about, and the fix
is structural: there is now one place where the invariant can be broken, and it is a place
whose name says what the invariant is.

### Every `[in]` list is split at 50

D1 binds each `[in]` value as one parameter and refuses a statement with more than 100 bound
parameters. `limit`, `offset` and the other filters take some of them: a local probe of
`where[owner][in]` answered 200 at 98 owners and 500 at 99. `inBatches` in
`packages/shared/src/inList.ts` splits a list into batches of at most 50 distinct values
(`IN_VALUES_PER_QUERY`), and every `[in]` query in this worker and in `apps/mcp` goes through
it:

| Query | Function | Per batch |
| --- | --- | --- |
| `where[owner][in]` | `listByOwner` (holdings, research, alerts) | all pages, in `id` order |
| `where[symbol][in]` | `listLatestPrices`, `listPreviousCloses` | `limit = 10 × batch size` |
| `where[quote][in]` | `listLatestFxRates` | `limit = 10 × batch size` |
| `where[id][in]` | `confirmRows` | one bulk `PATCH` |

`listLatestIn` in `cmsQuery.ts` sends the latest-row reads and merges the batches into one map.
A batch fails on its own: `batchLatest` in `lookup.ts` and `confirmStored` in `confirm.ts` send
one batch at a time. A refused latest-row batch sends only its own symbols to the per-symbol
fallback. A refused confirmation batch logs only its own symbols, and the batches before it
stay confirmed.
The `limit` is computed per batch, so the page factor still holds. The batches go one after
another, not in parallel, so a large run does not open more connections than a small one. The
FX quotes never pass 50, because `CURRENCY_CODES` has 14 entries; the split is there so no
`[in]` query bypasses it.

**The CMS refuses a list that skipped `inBatches`.** `src/inListGuard.ts` in `apps/cms` runs
first in its middleware, before the front-door check, so it applies to `web`, `mcp`, this
worker and public callers alike. It adds up every `[in]` and `[not_in]` value in the query
string, comma-separated or indexed, across all keys. Past 50 it answers a `400` that names
the keys and the count. Without the guard, D1 answers a `500` with "too many SQL variables"
at about 99 values, and a test with a short list never sees it. The guard reads the query
string only: a `POST` with `X-Payload-HTTP-Method-Override: GET` carries its query in the
body and is not checked. The Payload admin sends its relationship lookups that way. The
admin list pages stop at 50 rows, because a bulk action sends the selected ids in the
query string.

### Snapshots, and why a hole in one still gets written

Snapshots are upserted, not appended: `snapshots.date` is unique and truncated to midnight
UTC server-side, so the run queries for today's row and `PATCH`es it if it exists. Running
`/refresh` five times in a day updates one row five times.

**So the row for the day in progress is a rolling "last known good" valuation, and any
reader treating it as a midnight fixture is reading a fifteen-minute-old number.** That is
deliberate — a value that keeps up with the market all day is what the dashboard's headline
figure needs — but it makes `date` a key and nothing more. The instant a row's valuation was
taken is its `updatedAt`; a day move is a comparison against the newest row from an
**earlier** day, dated by that row's `updatedAt`. `previousDayClose` and `dailyMovement` in
`packages/shared` hold that rule for both consumers, and #59 is what happens without it: a
figure labelled "since midnight" that moved at 12:45 because holdings created at noon had
been folded into it.

**The snapshot is always written, with whatever the run could value.** It used to be skipped
when the incoming run was strictly more degraded than the stored row, on the reasoning that a
bad network minute must not overwrite a complete day. That reasoning was half right and the
other half was expensive: #60 is what it cost. One holding carrying a symbol no source
resolves makes every run more degraded than the row written before that holding existed —
permanently, since the symbol never starts working — so the account's net-worth history
freezes on the day of the typo, for every other position too, with nothing in any member-
facing surface saying why.

A snapshot computed with a known hole beats no snapshot at all, and it is not a guess: the
stored-price fallback (#51) means a holding whose quote failed is still valued, from its last
known price, carrying that price's real `pricedAt`. Only a holding with **no** stored price
at all contributes nothing, and that holding is counted in `unvaluedCount`, which travels
with the row. So the write goes ahead, and when the run is more degraded than what is stored
it additionally logs a `SNAPSHOT <date>` row in `price-fetch-log` carrying both counts — the
audit trail the skip used to leave, without the skip.

**The one exception is a run that lost valuations to a failed read.** When the incoming run
values fewer holdings than the stored row, *and* more of its holdings are unvalued for
`missing-price` or `missing-fx` than the stored row left unvalued in total, the stored row
stays (`snapshotAction: 'kept-stored'`) and a `SNAPSHOT <date>` row records both counts. A
holding valued earlier today has a stored price, so it only drops out that way when this run
could not read the stored prices or the FX rates. A member's own edit — a holding marked
`delisted`, or switched to a manual value with no amount — carries a different issue and is
written as usual.
In October 2026 such runs replaced a row valuing every holding with one leaving 28 unvalued.
The #60 case still writes: a new holding that never resolves adds to `unvaluedCount` but takes
nothing from `valuedCount`. The rule compares only against the same day's row, so the worst it
can do is hold one day at its last complete value; the next day starts a new row.

`unvaluedCount` is a top-level `snapshots` field (with `valuedCount` beside it) rather than
something buried in the `breakdown` JSON, which is what lets a consumer filter degraded days
without parsing `breakdown` — `?where[unvaluedCount][greater_than]=0` — the query a dashboard
wants when it decides whether to draw a gap in the series. That is now the *only* consumer of
the comparison: no read of those counts can stop a day being recorded.

Degrading the **run** is still right, and unchanged: `quotesFailed` still feeds
`run-degraded`. What no longer follows from it is discarding the day's history for every
position that priced perfectly well.

The one account that gets no snapshot is one whose holdings could not be read at all
(`snapshotAction: 'skipped-unreadable'`). That guard stays, and it is a different kind: there
is no valuation to store, and a zero would read as a portfolio that lost everything rather
than as a gap.

Concurrency is handled by re-reading rather than by locking. If the `POST` loses a race to
another isolate that created the row a millisecond earlier, the unique index rejects it
(as a 500 — see above), and the upsert retries exactly once: it re-reads today's row,
finds it now exists, and re-enters the same compare-then-`PATCH` path, so the retry also
gets the degradation check. One retry, not a loop — a second failure is a real fault and
belongs in `errors`, not in a spin.

### Partial failure

A symbol that cannot be priced must not abort the run. Every stage collects errors into a
list instead of throwing: per-symbol chain failures, rejected writes, a failed snapshot
upsert, a failed log write. The run always reaches the snapshot, and the summary reports
what went wrong. The one genuinely fatal case is the CMS being unreachable for settings or
holdings — there is nothing to compute without them, and that surfaces as `502`.

Quotes are fetched in parallel but staggered ~100 ms apart, which is enough to keep Yahoo
from seeing a burst of simultaneous requests from one IP while still finishing a
seven-symbol run in well under a second.

**A missing secret fails fast and says which one.** `runRefresh` checks `AGENT_API_KEY`
and `REFRESH_TOKEN` before it does anything else and throws a message naming the secret
and the `wrangler secret put` line that installs it. Without that check an absent
`AGENT_API_KEY` becomes a 403 from Payload halfway through the run, which reads as "the
CMS is broken"; and an absent `REFRESH_TOKEN` is invisible until someone tries to trigger
a refresh and gets a 401 they cannot explain. `REFRESH_TOKEN` is checked on the cron path
too even though cron does not use it — the two secrets are installed together, and a
worker missing one is misconfigured whether or not this particular invocation would have
noticed.

**Timeouts are layered, and the two layers do different jobs.** Every service-binding
request carries `AbortSignal.timeout(5s)`, because a service binding is not a network
call and will not time out on its own — a wedged CMS would otherwise hold the invocation
until the platform killed it, with nothing written and nothing logged. On top of that,
`run.ts` opens a 60-second run deadline. The gathering client is bound to it, so a run
that has already overspent stops waiting on the CMS instead of serially burning 5s per
symbol; the deadline also gates the FX provider call, which is skipped outright once it
has passed.

**The gathering client retries one timed-out read per run.** The first CMS call of a tick
can land on a cold `portfolio-cms` isolate and pass its 5 s. The retry finds it warm. Only a
`GET` retries, because a timed-out write may still have landed. One retry per run is the cap,
so a CMS that is stuck rather than cold costs one extra 5 s, not twice every read. The
closing client carries no deadline and runs after the run's own has passed, so it never
retries.

**A quote source gets 4 s, not the 10 s default.** Each price source passes
`QUOTE_TIMEOUT_MS` (4000, in `packages/shared/src/quotes/types.ts`) to `fetchText`; other
callers, such as the FX providers, keep the 10 s default. The chain walks its sources one
after another, so a source that never answers delays every symbol the primary source failed
on. On 16 Oct 2026 stooq.com did not answer at all from a local network, and one unknown held
symbol added about 10 s to `quotesMs`. A timed-out request reports
`<source> did not answer within <n> ms`.

The finalising writes — the snapshot and the fetch log — deliberately use a *second* CMS
client that is **not** bound to the deadline. Aborting those would defeat the purpose: the
run would hit its budget and then throw away the partial result it had spent the budget
computing. So the deadline stops the gathering and lets the writing finish, the summary
reports `partial: true`, and an entry lands in `errors` saying which stages were skipped.
A partial snapshot that says it is partial is worth much more than no snapshot at all.

**Every run records where its time went.** `RunSummary.timings` holds `gatherMs`,
`quotesMs` (latest prices, the source chains, the price writes and the previous closes),
`fxMs`, `tenantsMs` and `fetchLogMs`, measured by `stageClock.ts`. When a stage throws, the
run rethrows an error whose message adds the stage and the timings so far, for example
`… (threw in fx; gather 900 ms, quotes 4000 ms, fx 55100 ms, tenants 0 ms, fetch log 0 ms)`.
Both operator mails print them, so a slow run names its slow stage. `runRefresh` takes
the deadline as an optional third argument; only the tests pass a shorter one.

**A failed cron run now fails visibly.** `scheduled()` used to swallow the rejection
(`.then(() => undefined, () => undefined)`), so a run that could not start looked
identical to a healthy tick on the Cloudflare dashboard — no error rate, no alerting
surface, nothing but a `console.log`. It now writes a `RUN cron` entry to
`price-fetch-log` first (best-effort, and a failure to log is itself logged rather than
masking the original error) and then re-throws into `ctx.waitUntil`, so the platform sees
a failed scheduled invocation and the durable record of *why* is in the CMS.

### What gets logged to `price-fetch-log`

An entry is written when a price row was actually written, when a chain failed, when a
write or a confirmation was rejected, when an answer disagreed with the stored row, when a
snapshot was written over a less degraded stored row, or when a cron run aborted —
not on every symbol of every run. The collection is for auditing, and 384 rows a day
saying "yahoo answered, nothing changed" would bury the three that matter. That fact is kept
on the price row instead, as `checkedAt`. The volume of the log therefore tracks the volume
of real data.

Every one of those rows is built by the stage that knows the facts. The `FX <base>` row
for "no provider answered" used to be assembled in `run.ts`, which had the outcome but not
the chain, and so hardcoded `source: 'frankfurter'` — wrong whenever er-api was the one
that answered last, which is precisely the run worth auditing. `storeFxRates` now takes
the whole `FxOutcome` and names the provider from the last attempt, the same way
`storePrices` already did for a failed symbol chain.

### The magnitude guard

Before a quote is written or allowed to confirm the stored row, it is compared with the
last known row for the same symbol, and a quote more than **5×** away in either direction
*with the currency unchanged* is rejected: nothing is written or confirmed, the run summary
counts it in `quotesRejected` and reports it in `errors`, and a `magnitude-anomaly` entry
goes to `price-fetch-log` naming both figures. A source that keeps answering with such a
number therefore lets the stored row go `stale-price` rather than vouching for it.

The failure this exists for is the London `GBp` kind. A minor-unit
mistake, a provider serving a different instrument under the same ticker, a decimal point
lost in a scrape — all of them produce a number that is wrong by a *factor*, and all of
them are wrong in a way that no type check and no schema constraint can see. Stored, such
a row poisons the price series and the snapshot built on it, and because the series is
append-only the bad value keeps being the "last known price" that the fallback path
reaches for.

The threshold is deliberately loose. 5× is not a plausible day's move for anything in this
portfolio, but it is comfortably clear of a genuine 3× on a takeover or a small-cap spike,
so the guard should fire on data faults and effectively never on markets. The
currency-unchanged condition is what keeps a real redenomination or a corrected
minor-unit mapping from being blocked: if `VOD.L` starts arriving as `GBP 1.18` where the
stored row said `GBP 117.85`, that is caught — but if it arrives in a *different*
currency, the comparison is meaningless and the guard steps aside. A genuine 5× move is
rejected once and logged; the fix is to look at the log entry and, if the move is real,
let the next run through by clearing the stale row. That is the right way round: a
suspicious write should need a human, an ordinary one should not.

## Price alerts

An `alerts` row is one account's standing question about one symbol — a research note's
`quoteSymbol`, or a price-feed holding's `symbol`. The four rules are `enters-buy-zone`,
`crosses-above`, `crosses-below` and `day-move-exceeds-pct`; the CMS owns their shape (see
[`apps/cms/README.md`](../cms/README.md#alerts-and-the-events-they-leave-behind)), and this
worker owns the only place they are ever evaluated. `alertsEval.ts` is the stage,
`alertRules.ts` is the arithmetic, and the arithmetic is pure: a rule, a reading, a clock.

**Every rule fires on a crossing, never on a state.** The reading carries the quote this run
resolved *and* `previous`, the latest row stored before the run wrote anything, and a rule
fires only when the price arrives from the other side of its line between the two. "Below
120" is not a firing condition; *falling* through 120 is. A state rule would be true on all 96
runs of a day that a price spends under the threshold, which turns the cooldown from a mute
button into the entire notification policy — a week's silence, then a mail about a line that
was crossed six days ago. The buy-zone rule is the same shape: it fires on the step from
outside the zone to inside it, and the day-move rule on the step from inside the band to
outside, measured from the previous UTC close.

That framing also makes the quiet cases free. A run whose quote is not newer than the stored
row keeps the stored row as the reading — so previous and current are the same number and
nothing crosses anything. A closed market therefore evaluates every rule on every tick of the
weekend and fires none, with no special case for market hours anywhere in the code. A symbol
with no stored row yet has no `previous` at all, and every rule reads that as "cannot tell"
and stays silent: the first quote for a symbol is never a crossing.

**Both crossing rules need a currency, and it has to be the quote's.** `crosses-above` and
`crosses-below` compare a number against a price, and a number in the wrong currency compares
as cleanly as one in the right one and is simply wrong; the rule is skipped rather than
guessed at. `day-move-exceeds-pct` compares a percentage, so it carries no currency at all,
and the CMS refuses one. The same test runs on the zone: `enters-buy-zone` reads
`buyZone.currency` off the note and does nothing when the latest quote is in another
currency. There are three copies of this judgement — the CMS refuses the write, the web
explains the situation on the note, and this evaluator refuses to act on it — and they are
deliberately not one function. Only the wording is shared, from `packages/shared`.

**A stale zone stays quiet on purpose.** `buyZone.stale` means the note's valuation moved
after the zone was written, so the zone is a range the account no longer stands behind;
`enteredZone` returns nothing for it, and the note says so on screen with a one-click way to
confirm the zone and bring the alert back. The alternative — firing on a range whose basis has
been withdrawn — is worse than silence, because the whole value of the alert is that it means
"the price reached the number you decided on".

**The cooldown is a mute, not a queue.** After a rule fires, `lastFiredAt` is stamped and the
rule is skipped for `cooldownHours` (default 168, a week; minimum 1). A crossing inside that
window is not held and delivered later — it is not reported at all. `lastFiredAt` is a
machine-written field precisely so a member cannot reset the window by editing the row.

A firing writes an `alert-events` row and then stamps the cooldown, in that order: a stamp
without an event is a silent loss. The event's `message` is a whole sentence, written at that
moment and stored — not a template rendered later — so the inbox still reads correctly after
the rule behind it has been edited or deleted.

**A firing the CMS could not record is retried on the next run.** The run stores the new
price before the alert stage, so the next run reads that price as `previous` and sees no
crossing. A firing whose event write or cooldown stamp failed therefore goes to
`state/alert-retries.json` in `BACKUPS`, with its original `firedAt`. The next run records
it before it evaluates anything else: it looks for an event with that alert and `firedAt`,
writes one only when none exists, then stamps the cooldown and mails the firing with its
time. An alert with a retry pending is not evaluated again in that run. The file is rewritten
at the end of every run and holds only accounts that run served, so a firing of an account
that was erased or suspended is gone after one run. A `400` or `404` from the CMS (the alert
was deleted) drops the firing and says so in `errors[]`; any other failure keeps it.

**Member mail is not operator mail.** One mail per account per run lists every message that
fired, each with a link to the page that manages its alert — the research note, or the
holding's edit page — and goes to that account's own address, and is sent from `MEMBER_MAIL_FROM`
(`no-reply@`) — never from `ALERT_FROM` (`alerts@`), which is the operator's channel, carries
the `[portofoliu]` subject prefix, and goes to one hard-coded mailbox. A member replying to an
alert must not land in the operator's alerting inbox. An account with no address on its owner
record gets one line in `errors[]` and its events still stand in the dashboard inbox: the mail
is a courtesy copy, the row is the record. Nothing in this stage can fail a run — every error
is collected, exactly as in the price stages.

**Acknowledged events are pruned after 90 days**, per account, at the end of that account's
turn: `acknowledgedAt` set and `firedAt` older than the window, up to 500 rows a run. An event
nobody has acknowledged is never pruned, whatever its age — the inbox is the only place it
exists. This is the one collection in the system that prunes itself; see
[`docs/operations.md#retention`](../../docs/operations.md#retention) for the ones that do not.

## The nightly backup

The operator's view — the schedule, the retention numbers, and the exact restore command
sequence — is in
[`docs/operations.md#backups-and-restore`](../../docs/operations.md#backups-and-restore).
This is why it is built this way.

**`wrangler d1 export` is a CLI. It does not exist inside a Worker**, and there is no D1
binding method that dumps a database. So there were two candidates. An *in-Worker dump* —
walk `sqlite_master`, `SELECT *` every table, generate `INSERT`s — would mean
re-implementing SQL literal escaping for every column type, in a file whose bugs are
invisible until the day someone restores from it. The *D1 REST export endpoint* is what
`wrangler d1 export` itself calls, so the dump this job produces is byte-for-byte the same
artifact the CLI produces, which is what makes one restore procedure cover both. That is the
one that ships.

It is a polling API, not a synchronous one:
`POST /accounts/{account}/d1/database/{database}/export` with `output_format: "polling"`
returns a bookmark, the same call with `current_bookmark` returns it again until
`result.result.signed_url` appears, and an export that stops being polled cancels itself.
The signed URL is then **streamed** into `BACKUPS.put()` — `response.body` goes straight to
R2 without `await response.text()` in between, so the isolate never holds the whole database
in memory and the job's memory cost does not grow with the database.

**A separate bucket, and this is not fussiness.** `portfolio-artifacts` holds user uploads
that the CMS serves back; its objects live as long as the documents that reference them, and
`apps/web`'s proxy reads from it on request. `portfolio-backups` holds full copies of
production and deletes things on a schedule. Two different lifecycles behind one binding
means the pruning code can, on a bad day, reach an artifact — and the blast radii are not
comparable.

**Retention is sized against Time Travel, which is the thing people forget exists.** D1 keeps
30 days of point-in-time restore at minute granularity on the paid plan, in place, with no
dump involved. So dailies inside that window duplicate a better tool, and the dumps only
start earning their keep at the 30-day edge and in the failure Time Travel cannot survive —
the database being dropped, the account being lost. Hence 35 days of dailies (deliberately
past the edge, so there is no seam), a monthly for a year, and a **floor of seven objects**
that no age rule can breach. The floor is the one that matters: an age-only policy on a job
that stopped running for a season would, on its first successful run back, delete every copy
it had.

`retention.ts` is a pure function (`expendable(backups, now)`) with an R2 wrapper around it,
because "which files do I delete" is exactly the code you want to be able to test with a
table of dates rather than by watching what disappears from a bucket.

A zero-byte dump is deleted rather than kept. A backup that exists and is empty is worse than
no backup, because it satisfies every check that counts objects.

So is a **truncated** one, and it is the harder case: a stream that closes cleanly but early
lands a non-zero, unrestorable `.sql` that is indistinguishable from a good one by size,
name or object count — and, because the run "succeeded", it clears any standing
`backup-failed` alert. Seven such nights and the retention floor holds nothing but truncated
dumps while the last good copy ages out. `storeDump` therefore compares what R2 actually
stored against the `Content-Length` the signed URL declared, and deletes the object and
fails the run when they disagree. **If the response carries no `Content-Length`** — a
chunked or otherwise unsized body — there is nothing to compare against: the dump is kept on
the zero-byte check alone and a `warn` line records that its size went unverified. That is
the honest behaviour, not a silent pass; the alternative, refusing every unsized response,
would turn a transfer-encoding change at Cloudflare's end into a nightly outage of the only
off-site copy.

## Alerting the operator

[Price alerts](#price-alerts) above are the *member's* channel: a price reaching a number
somebody wrote down. This one is the service talking about itself — a run that failed, a
backup that did not land. Different sender, different recipient, different noise budget, and
neither can turn into the other. Also in
[`docs/operations.md`](../../docs/operations.md#alerting-and-what-it-cannot-see),
including the plain statement of what it does not catch. The reasoning:

**Do not invent a second notion of "degraded".** The run already produces a `RunSummary` and
already decides, from `errors.length`, whether `/refresh` answers `200` or `207`;
`snapshot.ts` already decides what "more degraded" means (`unvaluedCount`, more holdings it
could not value). `degradedReasons(summary)` in `alertPolicy.ts` is a *reading* of that
summary — `quotesFailed`, `quotesRejected`, `partial`, `snapshotAction`, `errors` — not a
second computation. If the run's idea of a bad day changes, the alert follows.

**What is left out of it is the more interesting half.** `unvaluedCount` and `stale` are not
alert conditions. A manual holding with no value, or a price that is old because the market
is closed, are steady states the dashboard already shows; wiring them to email would produce
a message every single day about something no run can fix, and a daily message is a message
that gets filtered. The same reasoning is why there is no success mail.

**The grace window is the anti-noise mechanism, and it is expressed in time rather than in
runs.** `run-degraded` waits an hour before its first mail, which at one run every 15
minutes is four consecutive failing ticks. A Yahoo `429` on one tick, recovered on the next,
never reaches anyone: the second tick clears the record. Only a fault that survives four
attempts is worth a mailbox.

`run-failed` is the one exception, and it counts runs: it mails on the **second** abort within
six hours and repeats at most every six hours. A clean run between the two does not reset the
count, so a stage that aborts one tick in four still mails. It used to mail on the first. From August to October
2026 the cron aborted 15 times, and every abort was a single tick that the next one recovered
from — a CMS call or a quote fetch that timed out, mostly at the top of the hour. Each one was
a mail about nothing anybody had to do. A refresh that stops for good shows on `/watchdog`
after 45 minutes, which is the check an outside monitor reads.

**The state has to outlive the isolate.** A module global would reset the grace window on
every eviction, which turns "four consecutive failures" into "four failures that happened to
share an isolate" and makes the whole policy a lottery. It lives in R2 as
`state/alerts.json`, in the bucket that already exists for backups, under a prefix the prune
never touches. A KV namespace would be the more idiomatic store; it is also a whole extra
binding, an extra thing to create before the worker runs, for one object of about 200 bytes.

**Nothing about alerting may fail a run.** Every entry point goes through `guarded()`, which
logs and swallows. The alerter is a reporting layer; a reporting layer that can take down the
thing it reports on is a liability.

**`lastNotifiedAt` records a delivery, so it is written after one.** `noteFailing()` cannot
stamp one: the book it returns always carries `lastNotifiedAt` untouched, and the only thing
that stamps it is `markNotified()`, which `raise()` applies to the *result* of a resolved
`sendAlertMail`. So the two writes `raise()` makes are not interchangeable and cannot be
reordered by accident — the second one does not exist until the send has returned. Stamping
up front and letting `guarded()` swallow the send failure is the worst of both worlds — the
book then looks healthy, every kind carrying a recent `lastNotifiedAt`, while nothing has
ever arrived, and the repeat window suppresses every subsequent attempt. On `run-degraded`
that is 24 hours at a 15-minute cron: about 95 consecutive alerts withheld between each
doomed try. This is reachable on the first deploy, because `ALERT_TO` is installed by hand
and Cloudflare additionally wants the destination verified. The first write is what keeps
the grace window honest: a send that fails still counts as an occurrence, so a genuine
four-tick fault is still a four-tick fault.

**The mail says what broke and not what it is worth.** The reasons, each held symbol no source
could price with every source attempt its chain recorded (`unpricedHeld`, marked
`never priced` when it has no stored row), the counts, the stage timings, the first ten error
strings — and not `totalValue`. This is the same rule that shrank the anonymous health
payload: an alert needs the failing part, and the failing part is not the portfolio's value.

**Only cron alerts.** `POST /refresh` returns its summary to the caller, who is by definition
watching. Mailing them as well is noise, and it is noise concentrated exactly on the moments
someone is debugging and triggering runs by hand.

### The heartbeat, and the failure the worker cannot report

An alert sent from inside the worker cannot tell you the worker never ran. Cloudflare has no
product that closes this on a non-Enterprise plan — there is no native alert for Worker
exceptions, error rates or failed cron triggers, and Workers Logs and Analytics Engine are
query-only. So the worker publishes the fact instead of the alarm: every completed cron job
writes `state/last-run/<job>.json` to R2, and `GET /watchdog` reads them all back and answers
`200` only while each is inside a budget of its own — 45 minutes for the refresh, three ticks
of slack; 26 hours for the nightly backup, one missed night plus an hour; 8 days for the
weekly report, one missed Monday plus a day. The top-level status is the worst of the refresh
and the backup, so one monitor still covers both. The report is listed but does not change
the top-level status, so a missed report does not page.

Keying it by job is the point. A heartbeat that only the refresh writes leaves the backup
cron uncovered, and the backup is the job whose absence is silent: nothing throws, so
`backup-failed` never fires, and `retention.ts`'s floor keeps the newest seven dumps
whatever their age — a full-looking bucket whose freshest copy is quietly months old.

The answer is cached for 60 seconds (`caches.default`). The endpoint is unauthenticated by
design, and every uncached probe is a billed R2 read per job.

It is deliberately **not** built on the `lastRun` module variable that `/health` reports.
That variable is a debugging convenience that lives in one isolate; an evicted isolate would
report a perfectly healthy worker as dead, and a monitor that cries wolf is worse than no
monitor. The heartbeat is durable state, read fresh on every probe.

`/watchdog` is unauthenticated because a third-party monitor is the whole point, and it
therefore says the minimum: a status, a timestamp, an age. The rule that the anonymous
surface reveals nothing about the portfolio is not relaxed for it.

The check itself is one free UptimeRobot HTTP monitor on that URL. It is outside this repo on
purpose — the entire value of it is that it is not this worker.

## The weekly price-failure report

`11 6 * * 1` (Monday 06:11 UTC) runs the `report` job. The minute is off the refresh grid and
hours after the backup, so the three jobs never share an isolate.

The job does these steps:

1. It reads every `ok: false` row of `price-fetch-log` with `at` in the last 7 days, through
   the CMS, page by page. A failed row is the only input; successful rows are not read.
2. It reads the operator alert book, `state/alerts.json`.
3. It groups the rows (`report.ts`) and writes the result as JSON to
   `reports/weekly/<YYYY-MM-DD>.json` in `BACKUPS`.
4. It writes the `report` heartbeat. `/watchdog` lists the job as stale after 8 days, but the
   top-level status ignores it.

A failed job logs `weekly report failed` and throws. It sends no mail. The weekly review
routine reads `generatedAt` and reports a missing or old report.

The report has these groups:

| Field              | Rows                       | Grouped by                                         |
| ------------------ | -------------------------- | -------------------------------------------------- |
| `aborts`           | `RUN <trigger>`            | trigger, stage (`threw in …`), error, minute of hour |
| `symbols`          | every ticker               | symbol, then source and error class; also per day  |
| `fx`               | `FX <base>`, `FX <base>/<quote>` | the same shape as `symbols`                  |
| `snapshots`        | `SNAPSHOT <date>`          | snapshot date, then message                        |
| `timeoutsByMinute` | `symbols` and `fx` rows with a timeout | minute of hour of `at`                 |
| `alerts`           | `state/alerts.json`        | the alert book as stored                           |

An error class is one of: `http <status>`, `timeout`, the failure kind (`network`, `parse`,
`no-price`, …), the clause before ` — ` (`write rejected: timeout`, `magnitude-anomaly`,
`not confirmed`), or `other` when the message has no known shape. A chain row counts once
per source it tried, so `R2708B.RO` with two attempts adds one count under each of
`yahoo` and `scrape`.

Minute keys are written `:00` to `:59`, so the JSON keeps them in clock order. The minute of an
abort is the minute of the `at` stamp. A run that aborts late shows one minute after its cron
minute.

The report parses the free-text `message` of each row, so a change to a message format in
`run.ts`, `stages.ts`, `fxStage.ts`, `snapshot.ts` or `@portfolio/shared/quotes` can move rows
into `other`. The follow-up is a structured `detail` field on `price-fetch-log`, which needs a
CMS migration.

Nothing prunes `reports/weekly/`. One report a week is about 52 small objects a year.

## `computeNetWorth` — the module Phase 4 reuses

This is deliberately the only place portfolio value is computed, and it is pure: no
`fetch`, no `Date.now()`, no bindings. Because Phase 4 made `apps/web` a second caller, it
now lives in **`packages/shared/src/networth.ts`** (with `conversion.ts` beside it and the
three `ageIn*` helpers in `shared/src/time.ts`) rather than in this worker — two apps
importing a third app's `src/` would have been the wrong shape, and the module never
needed anything a worker provides. Its tests stay here in `test/`, where the rest of the
refresh pipeline they exercise lives.

```ts
computeNetWorth({
  baseCurrency,          // from the tenant's user-settings row
  holdings,              // NetWorthHolding[] — open and closed, it filters
  prices,                // NetWorthPrice[] — latest row per symbol
  fxRates,               // NetWorthFxRate[] — shape owned by conversion.ts
  thresholds,            // the tenant's three *StaleAfter* values
  asOf,                  // Date — the clock, injected
}): NetWorthBreakdown
```

Rules it encodes, all of them tested:

- `closedAt !== null` is excluded from the result entirely, not valued at zero.
- A price-feed holding is worth `price × quantity × (unitMultiplier ?? 1)`. That
  multiplier is what lets 100 **grams** of gold meet a USD-per-**troy-ounce** feed
  (`0.0321507`). A multiplier that is zero, negative or non-finite raises
  `invalid-multiplier` and leaves the holding **unvalued** — never valued at zero. A zero
  multiplier is the one input that can turn a real position into a plausible-looking
  `0.00` and quietly shrink net worth, which is precisely the class of silent wrongness
  the rest of this module exists to avoid. The CMS enforces `min: 0.000001` on the field,
  so a fresh document cannot carry one; this is the second line, for rows written before
  the constraint and for anything that reaches the module from elsewhere.
- A manual holding is worth `manualValue.amount` in `manualValue.currency`, whatever its
  kind.
- Conversion into the base currency tries the direct rate, then the inverse, then
  triangulates. Rates are `base → quote`, matching the CMS field semantics ("how many
  `quote` units one `base` unit buys").
- A holding that cannot be valued has `value: null` and is counted in `unvaluedCount`. It
  is never silently treated as zero, because a zero would quietly shrink net worth and
  look like a real number.

### Triangulation, and why the branch is not dead

The cross-rate branch used to be unreachable. `resolveConversion(from, to, index, bridge)`
was called with `bridge === input.baseCurrency` and `to === input.baseCurrency`, and it
bailed out with `if (from === bridge || to === bridge) return undefined` before it ever
triangulated — so in practice only the direct and inverse paths ran.

The branch stays, because a switchable base currency is a real feature of this system, not
a hypothetical: `baseCurrency` is editable, and the moment it changes from `EUR`
to `RON` the stored `fx-rates` rows are still quoted `EUR → …` until the next run
replaces them. Converting a USD price into a RON base across that gap is exactly a
triangulation through EUR, and the old guard returned `undefined` for it — every foreign
holding would have gone `missing-fx` for a run, and the day's snapshot would have been
mostly holes.

So `triangulate` now looks for *any* bridge the index can offer rather than only the
computation's base: the preferred bridge first, then every other `base` present among the
rates, sorted so the choice is deterministic. That candidate list is a property of the
index, not of the holding being valued, so `buildFxIndex(rates, preferred)` returns both
together and `resolveConversion` takes the pair — the scan over every stored rate happens
once per run instead of once per holding that needs a cross rate. `test/networth.test.ts`
exercises it
end-to-end — `computeNetWorth` with `baseCurrency: 'RON'`, a USD price and only
`EUR → USD` / `EUR → RON` rates in hand, asserting the holding is valued at the 4.0 cross
rate rather than reported as `missing-fx`. That test is what exposed the dead guard.

### `issues`, and what `stale` actually means

`issues` is the per-holding contract, unioned at the top level: `missing-symbol`,
`missing-price`, `stale-price`, `missing-fx`, `stale-fx`, `missing-manual-value`,
`stale-manual-value`, `undated-manual-value`, `invalid-multiplier`, `suspended`,
`delisted-unvalued`.

`stale` is computed **only from the age-based issues** (`stale-price`, `stale-fx`,
`stale-manual-value`), not from "has at least one issue". The two conditions are different
questions and were being answered by one flag: *stale* means "this number is real but
nothing has confirmed it for too long", while *absent* means "there is no number". For a
price or a rate the confirmation is a refresh that got a usable answer that agrees with the
stored figure — see
[Idempotency](#idempotency) — so the age is measured from `checkedAt`; for a manual value
it is the member's own `asOf`. A holding with no price at all is not a
stale holding — it is an unvalued one, and it is already counted in `unvaluedCount`.
Conflating them made `staleCount` an unusable metric, because it silently included
holdings that had never been valued, and it made the top-level `stale` badge fire on a
portfolio whose prices were all fresh.

`undated-manual-value` is the same distinction one level down. A hand-entered value with
`asOf: null` used to be reported as `stale-manual-value`, which is a claim about age made
about a figure that carries no date — indistinguishable, in the UI, from a valuation that
really had gone six months without review. It gets its own issue, and it does **not** set
`stale`: the value is used, the holding is valued, and the UI is told the honest thing,
which is that nobody can say how old this number is. Fixing it means putting a date on it,
not re-entering the amount.

`delisted-unvalued` is the third position in that family, and the reason the other two were
not enough. `stale-price` says the number is real but unconfirmed; `missing-price` says there is no
number; `delisted-unvalued` says the number exists, is being deliberately ignored, and never
will be updated. A holding whose `lifecycle` is `delisted` has its stored quote excluded from
the total and is counted in `unvaluedCount`, never in `staleCount` — the price's age has
stopped being the interesting fact about it. `suspended` is the opposite and sets nothing: a
suspended holding is valued from its last quote exactly as before, and the issue is there so
a summary can name it. Neither is ever written by this worker. The reasoning is in
[`apps/cms/README.md`](../cms/README.md#a-delisted-security-stops-contributing-its-last-quote).

**A delisted symbol also leaves the fetch list.** `symbolsToPrice` in `src/mapping.ts` skips
a holding that is delisted before taking its ticker, and `run.ts` unions those per-tenant
sets, so a symbol still active on any holding — this tenant's or another's — is fetched as
usual and only a symbol delisted everywhere goes quiet. Suspended symbols keep being fetched,
because a suspension can lift and the position is still being valued from the result.

The whole `NetWorthBreakdown` — including every per-holding valuation — is what gets
stored in `snapshots.breakdown`, so a dashboard can render a past day without recomputing
anything, and `valuedCount` / `unvaluedCount` are mirrored into top-level snapshot columns
so it can filter days without opening the JSON.

## Testing

`vitest` with `@cloudflare/vitest-pool-workers`, so the tests execute inside `workerd`
rather than Node — the same runtime the code ships to. No network: every provider is
covered by a fixture captured from the live endpoint (`test/fixtures/`), including the
`GBp` case and Yahoo's null-currency ECN row.

The suite covers the three layers that used to have none:

- **`stages.test.ts` / `confirm.test.ts` / `fxStage.test.ts` / `snapshot.test.ts`** run the write stages
  against a fake `CmsClient` (`test/fakes/cms.ts`) that records what it was asked to write.
  Between them they pin the behaviours that are easy to regress and impossible to see from
  outside: falling back to the last known price when a chain fails, dropping a symbol that
  has no stored row, confirming the stored row in one bulk write when the quote carries the
  timestamp already stored and the last confirmation is due under the strictest account's
  threshold, confirming it from an older quote or rate only within 0.5% of the stored value
  and in the same currency, logging both figures when they disagree, leaving it
  unconfirmed when it is not due, when the chain fails or when the
  guard rejects the quote, the magnitude guard in both directions (and its currency-change
  escape hatch),
  and the snapshot upsert's degraded-skip, its retry-by-re-reading, and its behaviour on a
  row written before the counts existed.
- **`staleness.test.ts`** runs a stage and then `computeNetWorth` over its output, so the
  rule is pinned end to end: an unchanged quote on a closed market, confirmed ten minutes
  ago, is not stale; a last good check three hours back, with failed checks since, is; an
  FX rate unchanged over a weekend but confirmed on Sunday is not.
- **`cms.test.ts`** drives the client against a stub `Fetcher` and asserts the *shape of
  the Payload requests* — the `where[symbol][in]` batch and its `sort`/`limit`, that an
  empty symbol list spends no subrequest at all, that the confirmations go up as one bulk
  `PATCH` of `checkedAt` keyed by `where[id][in]`, that 120 symbols or ids go out as batches
  of 50, 50 and 20 and merge back into one answer, that the snapshot counts go up as
  top-level fields, that `checkedAt` survives the round trip, and that an abort signal is
  attached to every call. These are the details a refactor breaks silently, because a
  wrong query string still returns a valid-looking empty page.
- **`retention.test.ts` / `backup.test.ts` / `alerts.test.ts` / `heartbeat.test.ts`** cover
  the ops layer. `expendable()` is exercised as a pure function over a table of dates,
  including the two rules that only fire on a bad day — the floor that stops a long-broken
  job from deleting its own history, and the monthly keeper. `backup.test.ts` stubs `fetch`
  and drives the whole REST export: the URL and bearer header, the polling round trip, an
  error envelope, an outright `403`, the zero-byte dump that gets deleted rather than
  kept, and the short dump that gets deleted for disagreeing with its declared
  `Content-Length` (alongside the two responses that are kept: the one whose length matches
  and the one that declares none). `alerts.test.ts` pins the noise budget itself — silent on the first degraded run,
  mailing once the spell outlives the grace window, silent again inside the repeat window,
  one recovery notice and then nothing — and that a broken `EMAIL` binding or a missing
  `ALERT_TO` cannot take a run down.
- **`alertRules.test.ts` / `alertsEval.test.ts` / `cmsAlerts.test.ts`** cover the price
  alerts, and the first of the three is where most of the value is: `evaluateAlert` is pure,
  so every rule is exercised as a table of readings. Each one is pinned in both directions —
  the crossing that fires, and the state that does not: a price already past the line, a
  price that never left the zone, a first quote with no previous row, a threshold in the
  wrong currency, a stale zone, and a crossing inside the cooldown. `alertsEval.test.ts` runs
  the stage against the fake `CmsClient` and asserts what it wrote and mailed — that the
  event is recorded before the cooldown is stamped, that a failed event write suppresses both
  the stamp and the mail, that an account with no address still gets its event, and that the
  prune asks for acknowledged rows only.
- **`run.test.ts`** drives `runRefresh` against a stub CMS `Fetcher` and a stubbed global
  `fetch`: two accounts on one base currency cause one FX provider call and both get valued,
  two slow accounts both get a snapshot inside a deadline a serial run would overrun, no more
  than two accounts read from the CMS at once, and a run that throws names its stage.
  `pool.test.ts` pins that `mapLimited` starts nothing new after a rejection.
- **`index.test.ts`** covers the HTTP surface: that the anonymous health payload is
  exactly `{service, status, time}` and grows `lastRun` only for a valid token; that the
  token is rejected when missing, wrong, a prefix of the real one, empty, or when the
  secret was never installed; that `GET /refresh` is a `405` even with a good token; and
  that a missing `AGENT_API_KEY` produces a `502` naming the secret.

Fixtures and stubs carry no real secrets — the tokens in them are literal strings that say
so.

```bash
pnpm --filter prices test
```

The pool version comes from the workspace catalog. The config uses the plugin API
(`cloudflareTest()` inside `plugins`), not the older `defineWorkersConfig`, and
deliberately does not point at `wrangler.jsonc` — these are pure unit tests and loading
the worker would drag in the `CMS` service binding for no reason.

## Symbols

Symbols are whatever `holdings.symbol` and `research.quoteSymbol` say, in Yahoo's dialect:
`AAPL`, `ASML.AS`, `TLV.RO`, `GC=F`. There is no registry — the run lists every open
`price-feed` holding **and** every research note of the same tenant that carries a
`quoteSymbol`, then prices the union of the two sets. A symbol that is both held and
watched is fetched once, and `prices` is symbol-keyed and tenant-agnostic, so a watched
name costs nothing extra once something else already prices it. `research.ticker` is
display-only and is never fetched; a note with an empty `quoteSymbol` is simply not
watched.

**A watched symbol cannot degrade the run, and a held one can.** The two sets are kept
apart in the outcome: `quotesFailed` counts only symbols that back an open holding and is
an alert condition, while `watchedFailed` counts the watch-only ones and is read by nobody
but the operator.

**A held symbol that never resolved is a third case, and it does not page either.**
`quotesFailed` counts a held symbol only when a price row for it already exists — a listing
that priced before and does not now, which is an outage worth a mailbox. A held symbol with
no stored row at all has never once produced a price, and that is a data-entry fault, not a
fault of the run: it is counted as `symbolsNeverResolved` and kept out of every alert
condition, because a condition that no operator action can clear pages forever. It reaches
the member instead, as `missing-price` on the holding — which, now that the CMS refuses an
unresolvable symbol on write, means exactly "this symbol has never priced" rather than "the
batch did not answer for it" (see #51). What is left for the counter to catch is rows
grandfathered in before the write check, and a source dropping a listing before it ever
stored a row.

The asymmetry between held and watched is deliberate — `holdings.symbol` sits behind a
valuation switch and a missing price there moves net worth, whereas `research.quoteSymbol` is
hand-typed with no validation at all, so one member typing the bare `ASML` would otherwise
page the owner every 15 minutes forever. For the same reason the FX stage asks only for the
currencies of prices that back a holding: a note on `TLV.RO` must not conjure an EUR/RON
fetch, nor a `no fx provider answered` error, for a portfolio that needs no FX.

**The watched-research read is allowed to fail.** It is wrapped the way every other CMS read
in the run is: a rejection becomes one string in `errors[]` and the run continues with an
empty watchlist. This matters at deploy time — `prices` and `cms` are separate deploy units,
so the worker can be live against a CMS that does not know the `quoteSymbol` field yet, and
Payload answers an unknown query path with a 400. An opt-in, cosmetic feature must never be
able to stop net worth from being recorded.

The per-exchange suffix table and the three things to check when a new symbol
will not price are in
[`docs/operations.md#adding-a-ticker`](../../docs/operations.md#adding-a-ticker).

The bare ticker is the usual mistake outside the US. The seed originally carried `TLV` for
Banca Transilvania, which Yahoo resolves to an unrelated NasdaqGS ECN row with
`currency: null` and no price — the parser rejects it, correctly, as `no-price`. It is
`TLV.RO` now, in both `scripts/seed-data.ts` and the live document.

## Related

- [`docs/operations.md`](../../docs/operations.md) — running it, diagnosing it, extending it,
  and the retention warning for `prices` / `fx-rates` / `price-fetch-log`.
- [`docs/api.md`](../../docs/api.md) — the CMS API this worker writes through.
- [`apps/cms/README.md`](../cms/README.md) — the data model and why it is shaped this way.
