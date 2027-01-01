# prices (`portfolio-prices`)

The price engine. A cron worker that fetches a quote for every price-feed holding and every
watched research note, refreshes the FX rates those quotes need, and then walks the accounts:
net worth recomputed, one snapshot per day, and every price alert evaluated against the quotes
that just landed. It holds no D1 binding. Every read and write of member data goes to
`apps/cms` over the `CMS` service binding; its own R2 bucket, `portfolio-ops`, holds only
operational state.

URL: `https://prices.portofoliu.app` (`PRICES_ORIGIN` in `packages/shared/src/types.ts`).

This file explains why the engine is built this way. For running it (reading
`price-fetch-log`, adding a ticker or a source, platform limits) see
[`docs/operations.md`](../../docs/operations.md). For triggering a run over HTTP see
[`docs/api.md`](../../docs/api.md#triggering-a-price-refresh).

## Bindings and secrets

| Name               | Kind          | Used for |
| ------------------ | ------------- | -------- |
| `CMS`              | Service       | `portfolio-cms`. Every member-data read and write. |
| `BACKUP`           | Service       | `portfolio-backup`. Only `GET /watchdog`, so this worker's `/watchdog` can report the backup job beside its own. |
| `OPS`              | R2 bucket     | `portfolio-ops` (EU). The operator alert book, the `refresh`, `housekeeping` and `report` heartbeats, per-owner alert observation cursors (`state/alert-cursors/<owner>.json`), pending alert retries, the quote backoff state and the weekly reports. No access to the D1 dumps. |
| `EMAIL`            | `send_email`  | Operator alerts and member price-alert mail. |
| `ALERT_FROM`       | Var           | `alerts@portofoliu.app`: the service talking about itself. |
| `MEMBER_MAIL_FROM` | Var           | `no-reply@portofoliu.app`: price alerts sent to a member. |
| `AGENT_API_KEY`    | Secret        | The `agent` user's Payload API key; authorises every CMS call. |
| `REFRESH_TOKEN`    | Secret        | Shared with `portfolio-web`; authorises `POST /refresh`. |
| `ADMIN_TOKEN`      | Secret        | Authorises `/report`, `POST /housekeeping` and the detailed health payload. |
| `ALERT_TO`         | Secret        | The operator mailbox. A secret so the address stays out of the repository. |
| `APNS_KEY`, `APNS_KEY_ID`, `APNS_TEAM_ID` | Secrets | Optional. Apple's push key; with them alerts also go to iPhones. |
| `FCM_SERVICE_ACCOUNT` | Secret | Optional. A Google service account's JSON key; the same for Android. |

Installing the secrets is one script for all five workers:
[`docs/architecture.md#secrets`](../../docs/architecture.md#secrets). Local values go in
`.dev.vars`; see [`README.md#run-it-locally`](../../README.md#run-it-locally).

The nightly D1 backup, its account-wide `CF_API_TOKEN`, and the `portfolio-backups` and
`portfolio-erasure-ledger` buckets live in [`apps/backup`](../backup/README.md), so the worker
that talks to public market-data sites holds neither the export credential nor the dumps.
[ADR-006](../../docs/adr/006-isolate-the-nightly-backup-in-its-own-worker.md) records why.

`wrangler types` reads the empty, committed `typegen.env` rather than `.dev.vars`. Otherwise
the generated `worker-configuration.d.ts` would embed local secret names and a hash of their
values, differ on every machine, and fail CI's drift gate. The secrets are declared by hand in
`env.d.ts` instead.

## Cron schedule

| Cron                 | Job            | What it does |
| -------------------- | -------------- | ------------ |
| `4,19,34,49 * * * *` | `refresh`      | The fleet refresh, then the `refresh` heartbeat and the operator alert review. |
| `7 3 * * *`          | `housekeeping` | Asks the CMS, in order, to replay the erasure ledger, prune `price-fetch-log`, thin old market data, and purge accounts past their retention; then writes the index and rate history and the daily prices of each symbol held; then records the `housekeeping` heartbeat and reports any chore failure or `207` as `housekeeping-failed`. |
| `11 6 * * 1`         | `report`       | The weekly price-failure report, then the `report` heartbeat. |

`jobs.ts` maps each cron string to its job. The minutes sit off the `:00/:15/:30/:45` grid and
off each other, so two jobs never share an invocation's subrequest budget. The backup runs in
`portfolio-backup` at `12 3 * * *`, after housekeeping.

## HTTP surface

| Route           | Method | Auth                     | Purpose |
| --------------- | ------ | ------------------------ | ------- |
| `/`, `/health`  | GET    | none                     | `{ service, status, time }` and nothing else. |
| `/`, `/health`  | GET    | `X-Admin-Token`          | The same, plus `lastRun` and `lastRunError` of the last fleet run in this isolate. |
| `/version`      | GET    | none                     | `{ commit }`: the stamped `DEPLOYED_COMMIT`, or `null`. |
| `/watchdog`     | GET    | none                     | Whether `refresh`, `housekeeping`, `backup` and `report` ran recently. `200` or `503`. |
| `/refresh`      | POST   | `X-Refresh-Token`        | Run a refresh now. No body: the fleet. `{ "owner": <id> }`: one member. |
| `/report`       | GET    | `X-Admin-Token`          | The newest weekly report; `404` before the first. |
| `/report`       | POST   | `X-Admin-Token`          | Build and store a report over the last 7 days now. |
| `/housekeeping` | POST   | `X-Admin-Token`          | Run the nightly chores now, stamp the heartbeat or raise `housekeeping-failed`, and return `200`/`207`/`502`. |

`/refresh` answers `200` on a clean run, `207` when `degradedReasons(summary)` is non-empty
(matching operator alerting), and `502` when it could not run at all. A member refresh answers
`202` without running when a fleet run is already scheduled, because the fleet run prices that
member anyway.

**The anonymous health payload says nothing about the data.** A run summary names every
symbol held, the totals and the instruments that failed: a description of private portfolios.
So the unauthenticated answer is three fields, and the summary is one header away.

**Tokens are compared as SHA-256 digests with `crypto.subtle.timingSafeEqual`.** A string
`!==` leaks through its timing how many leading bytes of a guess were right. Digesting first
makes both buffers 32 bytes, so the comparison leaks neither content nor length.

**`lastRun` is a module variable on purpose.** It is a debugging aid, not a record; the
records are `snapshots` and `price-fetch-log`. Nothing is spent on KV or a Durable Object to
make it survive an isolate eviction, and nothing that monitors the worker reads it.

### Runs never overlap in an isolate

`refresh.ts` queues runs: one runs at a time, a waiting fleet run goes ahead of member runs,
and a request for a scope already queued or running joins that run instead of starting a
second. Two runs over the same symbols would race on the `[symbol, fetchedAt]` unique index
and interleave snapshot writes. This is per isolate; Cloudflare can run several, and a real
cross-isolate lock would need a Durable Object. The defences against a lost update across
isolates are in the data layer: the unique indexes and the snapshot upsert's re-read.

A member run has a 20 s deadline instead of 60 s, and skips any symbol some run answered in
the last two minutes, so pressing refresh twice costs no upstream request.

## Module map

```
index.ts          fetch() and scheduled(): routes, token checks
  jobs.ts         which cron runs which job
  refresh.ts      the run queue and lastRun
  run.ts          one refresh, start to finish: deadline, stage order
    lookup.ts     symbol planning and the quote fetches
    quoteBackoff.ts  watched symbols that keep failing are retried less often
    fx.ts / fxStage.ts  the FX providers, once per base currency
    stages.ts / admission.ts / confirm.ts  observation admission, price writes, confirmations, the fetch log
    magnitude.ts / splitJumps.ts  the 5x guard and its split exception
    tenantRun.ts  one account: net worth, snapshot, alerts
      snapshot.ts   the daily snapshot upsert
      alertsEval.ts / alertRules.ts / alertRetry.ts  price alerts
      push.ts     price alerts to phones, through Apple and Google
    cms.ts / cmsQuery.ts / cmsAlerts.ts  typed client over the CMS binding
    pool.ts       mapLimited: a fixed-width pool
  housekeeping.ts the nightly CMS chores
  weeklyReport.ts / report.ts  the weekly price-failure report
  alerts.ts / alertPolicy.ts / mail.ts  operator alerting
  heartbeat.ts    /watchdog
```

The valuation math (`computeNetWorth`, FX conversion, `currenciesInPlay`, the day-move rule)
lives in `packages/shared` because `apps/web` and `apps/mcp` compute the same figures. The
price sources live in `packages/shared/src/quotes` (below).

## The source chain

The sources live in `packages/shared/src/quotes/`, reached as `@portfolio/shared/quotes`.
`apps/cms` refuses a `holdings.symbol` that no source recognises, and that check must ask the
same chain a refresh asks; `cms` importing `prices` would invert the deploy-unit boundary. The
separate export path keeps the scrapers out of the `web` and `mcp` bundles.

Every source implements `id`, `supports(symbol)` and `fetchQuote(symbol, signal?)`.
`resolveInstrument` in `packages/shared/src/quotes/instrument.ts` classifies each symbol first
and pins both its `allowedSources` and (where known) `expectedCurrency`; `chain.ts` then walks
only the allowed sources that claim the symbol until one answers and rejects any response whose
currency disagrees with `expectedCurrency`:

- `gold-spot` (`XAU`, `XAUUSD`, `XAUUSD=X`) → `gold-api` only (`expectedCurrency: 'USD'`)
- `gold-future` (`GC=F`) → `yahoo` → `gold-api` (`expectedCurrency: 'USD'`)
- `bvb-bond` (`R\d{4}[A-Z]{1,2}\.RO`) → `scrape` only, with trading currency parsed from BVB
- `bvb-equity` (`*.RO`) → `yahoo` → `scrape`
- `crypto` (`<BASE>-<QUOTE>`, e.g. `BTC-USD`) → `yahoo` only (`expectedCurrency` = `<QUOTE>`)
- `equity` → `yahoo` → `cnbc` (when mapped in `CNBC_COUNTRIES`), otherwise `yahoo` only

[ADR-004](../../docs/adr/004-cnbc-replaces-stooq.md) records why CNBC is the fallback for US and
western European listings.

Constraints the code relies on:

- **A source never throws.** `fetchQuote` returns `{ ok: true, quote }` or
  `{ ok: false, failure }`, and the chain records every attempt. A provider outage is data in
  `price-fetch-log`, not a stack trace.
- **Parsing is split from fetching.** Every `parse*` function is pure over a decoded body, so
  the tests cover every provider from captured fixtures with no network.
- **Each source gets 4 s** (`QUOTE_TIMEOUT_MS`), with caller `AbortSignal` propagation so
  shorter budgets (like the CMS symbol check) cancel in-flight fetches cleanly.
- **Returned-symbol identity and strict number parsing.** Both Yahoo (`meta.symbol`) and CNBC
  (`symbol` / `altSymbol`) verify the returned ticker against the requested symbol and reject a
  mismatch as `no-price`. CNBC parses `last` with a strict grouped-thousands grammar
  (`STRICT_CNBC_NUMBER`) instead of loosely stripping commas, and non-positive prices (`<= 0`)
  are rejected at parse time across all sources.
- **Explicit minor-unit mapping.** `currencies.ts` maps known minor-unit codes (`GBp`, `GBX`,
  `GBx` → `GBP`; `ZAc`, `ZAC` → `ZAR`; `ILa`, `ILA` → `ILS`) to their major unit by dividing by
  100 rather than using case heuristics; any code outside `CURRENCY_CODES` is rejected as
  `unknown-currency`.
- **Yahoo symbols are allowlisted and encoded.** `isSafeQuoteSymbol` enforces a 1–24 character
  allowlist (disallowing `..`) before `encodeURIComponent` builds the chart URL.
- **gold-api and `GC=F` are different instruments** (spot XAU against the COMEX front-month
  future). Yahoo stays primary for `GC=F` so the stored series does not switch instrument
  between runs, while explicit spot symbols (`XAU`, `XAUUSD`, `XAUUSD=X`) go straight to
  `gold-api`.
- **The BVB parser works on table rows, not byte offsets.** The page carries two `Data/ora`
  rows; the right one is the first after `Ultimul pret`. Labels match without diacritics, the
  currency row (`Moneda` / `Currency` / `Trading currency`) is parsed so EUR-denominated Fidelis
  bonds keep `EUR` (defaulting to `RON` when absent), and the Bucharest wall clock is converted
  through `Intl`, so EET and EEST are both right.
- **CNBC and Yahoo are undocumented endpoints.** The chain asks a fallback only for a symbol
  the source before it failed on.

## The run

### Shared half and per-account half

`prices` and `fx-rates` rows are keyed by symbol or currency pair and have no owner: two
accounts holding `ASML.AS` want the same row. So `run.ts` gathers every account's settings,
holdings, watched notes and active alerts first, prices the union of their symbols once, and
settles FX once per base currency. Six accounts on `EUR` cost one FX call. Only then does
`runTenant` run per account, the only part that knows an owner: net worth against that
account's thresholds, the snapshot, the alert stage.

**The gather is three reads whatever the number of accounts**: one `where[owner][in]` query
each for holdings, research notes and alerts, paged to the end. Only the agent identity reaches
across tenants, so this batching exists only here. The cost: a failed read fails for every
account, and each account's summary carries the error.

**Symbol planning is fair across accounts.** `planSymbols` takes symbols round-robin across
accounts, ordered by oldest per-symbol attempt so neither a busy account nor a repeatedly
failing symbol starves others, up to 100 held and 50 watched per account and 500 per run. Held
symbols beyond the cap are counted as `deferredHeldCount` (which marks the run degraded) and
wait for a later run. A watched symbol that fails three fleet runs in a row backs off
exponentially, up to a day (member refreshes read the backoff but never write it); a held symbol
never backs off. Quote fetches and CMS writes run under bounded
concurrency pools with stagger and one retry on transient failures.

**Accounts run in a pool of three** (`TENANT_CONCURRENCY`). A Worker invocation has six
simultaneous outbound connections; a request over the cap waits, and its 5 s CMS timeout
starts when it is issued. Three accounts at up to two requests each stay inside six. Raise the
width only with evidence that the cap is not in play. `mapLimited` starts nothing new after a
rejection.

**One account cannot fail the run for the others.** A failed read becomes a string in that
account's `errors[]`. An account whose holdings could not be read gets no snapshot
(`skipped-unreadable`) rather than a zero. The run is fatal only when no `user-settings` row
is readable, or the stored-market read fails: without stored rows every quote would look like
a first one, with no magnitude guard and no confirmation, so the run stops before it writes.

**"In play" is a wire contract.** `currenciesInPlay` in `packages/shared` decides which
`fx-rates` rows are ever written: the currencies of held prices and manual values, minus the
base. Readers in `apps/mcp` ask for the same set. A watched-only symbol never adds an FX pair.

### FX

`frankfurter.dev` (ECB reference rates, no key; publishes RON) with `open.er-api.com` behind
it. One provider walk covers every currency of a base, with mixed-provider per-currency
coverage: `frankfurter` runs first and `er-api` is asked only for the currencies `frankfurter`
omitted. If currencies remain uncovered after both providers, the run logs an `incomplete-fx`
entry and records the gap in `errors`. Only positive finite rates (`> 0`) are accepted.

Both providers normalise `fetchedAt` to midnight UTC on their value date
(`YYYY-MM-DDT00:00:00.000Z`), so the write is idempotent: a day of runs sees the same UTC day
and adds one row. On the same value day, `frankfurter` takes precedence over `er-api`
(`FX_PROVIDER_RANK`). `checkedAt` is the run clock of the last refresh that confirmed the rate,
and it is what staleness is measured against. Confirmations allow 0.5% tolerance within the same
provider and 1.5% across providers (`CROSS_PROVIDER_FX_TOLERANCE`). A rate stays confirmed over
a weekend while the providers answer; only an outage or a stopped cron makes it `stale-fx`.

### Authoritative observation admission and idempotency

Every resolved quote passes through `decidePriceObservation` in `admission.ts`, returning an
`ObservationDecision` (`accepted`, `confirmed`, `unchanged`, `conflict`, or `unavailable`):

- **Positive-only and clock-bounded.** Non-finite or non-positive (`<= 0`) prices are rejected
  as `invalid-price`; timestamps more than 10 minutes ahead of the run clock are rejected as
  `future-timestamp`.
- **Currency-mismatch protection and primary recovery.** If a fallback provider (such as CNBC
  when the stored row came from Yahoo, or any later attempt in a chain) returns a different
  currency than the stored row, it is rejected as `currency-mismatch` without writing or
  confirming. Primary recovery from an earlier fallback is allowed to restore the primary
  currency; BVB bonds recovering from an older `RON` row to parsed `EUR` are checked against the
  magnitude guard; same-provider currency switches are verified through `fxIndex` (applying the
  5× magnitude guard in the stored currency) and rejected as `currency-mismatch` if no FX rate
  can verify bounds.
- **`gold-api` unchanged-price dedup.** Because `gold-api` advances its timestamp even when spot
  gold has not moved, an identical price and currency from `gold-api` confirms `checkedAt` (or
  stays `unchanged` inside the confirm window) rather than inserting a duplicate row every tick.

`[symbol, fetchedAt]` on `prices` and `[base, quote, fetchedAt]` on `fx-rates` are unique, and
Payload reports a unique violation as HTTP 500, indistinguishable from a real fault. So nothing
is inserted blind: the latest row is read first, and only a strictly newer accepted quote
becomes a row. Outside market hours that is the normal case, and a run adds nothing.

**A run that adds nothing still records that it checked.** A quote that is not newer, in the
same currency, with the same trade time or within 0.5% of the stored price, confirms the row by
moving `checkedAt`. Staleness is measured from `checkedAt`, never from the trade time, so a
closed market reads as confirmed and a failing chain turns `stale-price` after the account's
threshold. A quote that disagrees confirms nothing and logs
`not confirmed — <source> answered <figure>, stored <figure>`. FX follows the same rule.

**A confirmation is written only when due**: when the stored `checkedAt` is older than a
quarter of the smallest threshold among the accounts holding the symbol. A symbol costs at most
one write per run. Confirmations go out as one bulk `PATCH ... where[id][in]=…` of
`{ checkedAt }` per 50 rows; when a bulk `PATCH` answers `400` with partial errors, confirmed
IDs are reconciled individually so succeeded rows keep their new `checkedAt` and only failed
rows keep their earlier `checkedAt` and log an error.

**The latest row is also the fallback price.** When a symbol's whole chain fails, net worth
uses the last stored row with its `checkedAt` unchanged. A snapshot does not get a hole because
one provider was down.

The latest rows come from one CMS endpoint, `GET /api/market/latest`
(`apps/cms/src/marketLatest.ts`), through `readLatestMarket` in `packages/shared/src/market.ts`:
the newest row per symbol and the newest rate per pair, one index probe per key, batched by both
symbol count (`MARKET_SYMBOLS_PER_REQUEST = 500`) and encoded query byte length
(`MARKET_SYMBOLS_MAX_QUERY_BYTES = 4000`, staying well under Cloudflare's 16 KB URL limit). The
web app and the MCP server read prices the same way, so the three agree on which row is newest.
The subrequest ceiling on Workers Paid defaults to 10,000 per invocation, and every CMS call,
quote and FX call spends one.

### Every `[in]` list is split at 50

D1 refuses a statement with more than 100 bound parameters, and each `[in]` value is one;
`limit`, `offset` and the other filters take some of the rest. `inBatches` in
`packages/shared/src/inList.ts` splits every list at 50 distinct values
(`IN_VALUES_PER_QUERY`), and every `[in]` query in this worker and in `apps/mcp` goes through
it: `listByOwner` (holdings, research, alerts) and `confirmRows`. Batches go one after another,
so a large run opens no more connections than a small one, and a refused batch fails alone.

**The CMS refuses a list that skipped `inBatches`.** `apps/cms/src/inListGuard.ts` runs first in
its middleware, adds up every `[in]` and `[not_in]` value in the query string, and answers `400`
past 50. Without it D1 answers `500` ("too many SQL variables") at about 99 values, which a test
with a short list never sees. A `POST` with `X-Payload-HTTP-Method-Override: GET` carries its
query in the body and is not checked; the Payload admin's list pages stop at 50 rows for that
reason.

### Snapshots

Snapshots are upserted: `snapshots.date` is unique and truncated to midnight UTC, so a day has
one row, rewritten by every run. **Today's row is a rolling last-known valuation, not a
midnight fixture.** The instant of a valuation is its `updatedAt`; a day move compares against
the newest row from an earlier day. `previousDayClose` and `dailyMovement` in `packages/shared`
hold that rule for every consumer.

**The snapshot is written with whatever the run could value.** Skipping a run that is more
degraded than the stored row looks safe and is not: one holding with a symbol that never
resolves makes every later run more degraded, and the account's history would freeze for every
other position too. A holding whose quote failed is still valued from its last stored price;
only a holding with no price at all is left out, and it is counted in `unvaluedCount`, which
travels with the row. When a run is more degraded than the stored row, it writes anyway and
logs a `SNAPSHOT <date>` row with both counts.

**The exception is a run that lost valuations to a failed read.** When the run values fewer
holdings than the stored row *and* leaves more holdings unvalued for `missing-price` or
`missing-fx` than the stored row left unvalued in total, the stored row stays
(`kept-stored`) and a `SNAPSHOT <date>` row records both counts. A holding valued earlier
today has a stored price, so it drops out that way only when this run could not read stored
prices or rates. A new holding that never resolves adds to `unvaluedCount` without taking from
`valuedCount`, so it still writes. The rule compares only against the same day's row.

`unvaluedCount` and `valuedCount` are top-level fields so a consumer can filter degraded days
without parsing `breakdown`.

Concurrency is handled by re-reading, not locking: a `POST` that loses a race to another
isolate fails on the unique index, and the upsert re-reads and retries once. A second failure
is a real fault and goes to `errors`.

### Partial failure and timeouts

No symbol can abort a run. Every stage collects errors into a list; the run always reaches the
snapshot, and the summary says what went wrong.

**A missing secret fails fast and names itself.** `runRefresh` checks `AGENT_API_KEY` and
`REFRESH_TOKEN` first, and the error carries the `wrangler secret put` line. Otherwise a missing
key surfaces as a Payload 403 halfway through the run.

**Timeouts are layered.** A service-binding call never times out by itself, so every CMS
request carries a 5 s `AbortSignal.timeout`. On top, the run has a 60 s deadline: the gathering
client is bound to it, and the FX call is skipped once it has passed. The client that writes
the snapshot and the fetch log is **not** bound to the deadline, because aborting those would
throw away the result the run spent its budget computing. The summary then says
`partial: true`. A timed-out `GET` is retried once per run, because the first call of a tick can
land on a cold CMS isolate; a write is never retried, because it may have landed.

**Every run records where its time went**: `gatherMs`, `quotesMs`, `fxMs`, `tenantsMs`,
`fetchLogMs`. A run that throws rethrows with the stage and the timings in the message.

**A failed cron run fails visibly.** `scheduled()` writes a `RUN cron` row to `price-fetch-log`,
reports the failure to the operator alert book, and re-throws into `ctx.waitUntil`, so the
platform records a failed invocation.

### What gets logged to `price-fetch-log`

A row is written when a price row was written, a chain failed, a write or a confirmation was
refused, an answer disagreed with the stored row, a snapshot was written over a less degraded
one or kept, or a run aborted. Not on every symbol of every run: "Yahoo answered, nothing
changed" is recorded as `checkedAt` on the price row. Each row is built by the stage that knows
the facts, so a failed FX row names the provider that was actually tried last.

### The magnitude guard

A quote more than **5×** away from the last stored price, in either direction — in the same
currency, or converted through `fxIndex` on a verified primary currency change — is rejected by
`decidePriceObservation`: nothing is written or confirmed, the summary counts it in
`quotesRejected`, and a `magnitude-anomaly` row names both figures. A source that keeps sending
such a number lets the stored row go stale rather than vouching for it.

Minor-unit mistakes, a different instrument under the same ticker, a lost decimal point: all
are wrong by a factor that no type or schema can see, and once stored, the bad value becomes the
fallback price. 5× is far from a plausible day's move and clear of a takeover spike. A fallback
returning a different currency is rejected outright as `currency-mismatch`; a primary recovery
from an earlier fallback is allowed to restore the primary currency. A stock split reported by
the source between the two prices also lets the quote through when the split ratio explains the
move; `splitJumps.ts` then suppresses each price alert rule individually only when that rule's
own baseline predates the split (using both live split metadata and the stored row's `splitAt`).
A genuine 5× move is rejected and logged; a person decides. Watch-only symbol conflicts roll
into `watchedFailed` rather than `quotesRejected` or `errors`, so a bad research `quoteSymbol`
never pages the operator.

## Price alerts

An `alerts` row is one account's standing question about one symbol: a research note's
`quoteSymbol` or a holding's `symbol`. The rules are `enters-buy-zone`, `crosses-above`,
`crosses-below` and `day-move-exceeds-pct`. The CMS owns their shape (see
[`apps/cms/README.md`](../cms/README.md#alerts-and-their-events)); this worker
is the only place they are evaluated. `alertRules.ts` is pure: a rule, a reading, a clock.

**Every rule fires on a crossing, never on a state.** Each account tracks its last evaluated
price observation per active alert (`alert:<id>`) in `state/alert-cursors/<owner>.json` in `OPS`, so a reading pairs
this run's quote with the observation that account actually saw last — even when another
tenant's manual refresh or a partial run interleaved writes in between. "Below 120" is not a
firing condition; *falling through* 120 is. A state rule would be true on every run of a day
under the line and turn the cooldown into the whole notification policy. A closed market
evaluates every rule and fires none, with no market-hours special case; a symbol with no prior
observation stays silent. Fleet runs prune cursor objects belonging to departed accounts.

**A threshold must be in the quote's currency.** A price rule whose currency differs from the
quote's is skipped, not guessed. The CMS refuses the write, the web explains it on the note,
and the evaluator refuses to act; only the wording is shared, from `packages/shared`.

**A stale buy zone stays quiet.** `buyZone.stale` means the note's valuation moved after the
zone was set, so the member no longer stands behind the range. The note offers a one-click
confirmation that brings the alert back.

**The cooldown is a mute, not a queue.** After a firing, `lastFiredAt` is stamped and the rule
is skipped for `cooldownHours` (default 168). A crossing inside the window is not reported
later. `lastFiredAt` is machine-written so a member cannot reset the window by editing the row.

A firing writes an `alert-events` row, then stamps the cooldown, in that order: a stamp without
an event would be a silent loss. The event's `message` is stored as a whole sentence so the
inbox reads correctly after the rule is edited or deleted.

**A firing the CMS could not record is retried next run.** The run stores the new price before
the alert stage, so the next run would see no crossing. A firing whose event write or cooldown
stamp failed goes to `state/alert-retries/<owner>.json` in `OPS` with its original `firedAt`.
The next run records it first, writing the event only if none exists for that alert and
`firedAt`. A `400` or `404` from the CMS (the alert was deleted) drops it. A fleet run deletes
the retry objects of accounts it did not serve, so an erased account's firing is gone after one
fleet run.

**Member mail is not operator mail.** One mail per account per run lists what fired, with a
link to the page that manages each alert, goes to the account's own address, and comes from
`MEMBER_MAIL_FROM`. A member's reply must not reach the operator's alert inbox. An account with
no address still gets its events in the dashboard inbox; the mail is a copy, the row is the
record. Nothing in this stage can fail a run.

**Acknowledged events are pruned after 90 days**, per account, at the end of its turn. An
unacknowledged event is never pruned. See
[`docs/operations.md#retention`](../../docs/operations.md#retention) for the other collections.

`push.ts` sends the same firings to the phones in `push-devices`, beside the mail. It has no retry of
its own: a failure is a line in `errors[]`, and the mail and the inbox still carry the alert. When
Apple or Google says that a phone is gone, the worker deletes its row.
[ADR-018](../../docs/adr/018-price-alerts-through-apple-and-google.md) records why it speaks to both
directly.

## Alerting the operator

[Price alerts](#price-alerts) are the member's channel. This one is the service reporting on
itself, from `ALERT_FROM` to `ALERT_TO`. What it does not catch is in
[`docs/operations.md`](../../docs/operations.md#alerting-and-what-it-cannot-see).

- **No second notion of "degraded".** `degradedReasons` in `alertPolicy.ts` reads the
  `RunSummary` the run already produced (`quotesFailed`, `quotesRejected`,
  `deferredHeldCount > 0`, `partial`, kept, skipped and failed snapshots, `errors`).
- **Steady states do not mail.** `unvaluedCount` and `stale` are shown on the dashboard; a
  closed market or a manual holding without a value would otherwise mail every day, and a daily
  mail gets filtered. There is no success mail.
- **`run-degraded` is flapping-aware.** It waits an hour before its first mail and repeats at
  most daily, using a rolling observation window so alternating degraded and healthy ticks
  cannot indefinitely reset the grace clock; recovery requires both two consecutive clean ticks
  and the rolling window clearing below threshold. A single isolated bad tick never reaches
  anyone.
- **`run-failed` mails on the second abort within six hours** and repeats at most every six
  hours. Single aborts recovered by the next tick are common (a cold CMS, a slow source) and
  need no action. A refresh that stops for good shows on `/watchdog` after 45 minutes.
- **`housekeeping-failed` mails immediately** (repeating at most every 12 hours) whenever the
  nightly housekeeping job throws or any chore reports an error/`207`.
- **The state outlives the isolate**, in `state/alerts.json` in `OPS`. A module variable would
  reset the grace window on every eviction.
- **Nothing about alerting can fail a run.** Every entry point is wrapped and logs on failure.
- **`lastNotifiedAt` is written only after a send succeeds.** Stamped first, a failing send
  (for example an unverified `ALERT_TO`) would look delivered and the repeat window would
  suppress every retry.
- **The mail names what broke, not what it is worth**: reasons, unpriced held symbols with
  every source attempt, counts, timings, the first ten errors. Never `totalValue`.
- **Only cron alerts.** `POST /refresh` returns its summary to a caller who is watching.

### The heartbeat

An alert sent from inside the worker cannot report that the worker never ran, and Cloudflare has
no built-in alert for failed cron triggers below Enterprise. So each job publishes a heartbeat
and `GET /watchdog` answers `200` only while every critical job is inside its budget:

| Job            | Heartbeat                                                | Stale after |
| -------------- | -------------------------------------------------------- | ----------- |
| `refresh`      | `state/last-run/refresh.json` in `OPS`                   | 45 minutes  |
| `housekeeping` | `state/last-run/housekeeping.json` in `OPS`              | 26 hours (`unknown` is bootstrap-grace before first run; `stale` fails with `503`) |
| `backup`       | read from `portfolio-backup`'s `/watchdog` over `BACKUP` | 26 hours    |
| `report`       | `state/last-run/report.json` in `OPS`                    | 8 days; listed but does not change the top-level status |

One external HTTP monitor on this URL therefore covers refresh, housekeeping and backup. If the
backup worker cannot be reached, the backup job reads `unknown` and the top-level status is not
`ok`. The answer is cached for 60 seconds, because each uncached probe costs R2 reads. It is
built on durable heartbeats, not on `lastRun`, because an evicted isolate would report a healthy
worker as dead. Like the health route, it reveals only status, timestamps and ages.

## The weekly price-failure report

The `report` job reads every `ok: false` row of `price-fetch-log` from the last 7 days and the
operator alert book, groups them (`report.ts`), stores the result as
`reports/weekly/<YYYY-MM-DD>.json` in `OPS`, and writes its heartbeat. A failed job logs and
throws; it sends no mail. Groups: `aborts`, `symbols`, `fx`, `snapshots`, `timeoutsByMinute`
and `alerts`. Reading and triggering it: [`docs/operations.md`](../../docs/operations.md#the-weekly-price-failure-report).

The report classifies the free-text `message` of each row, so changing a message format in
`run.ts`, `stages.ts`, `fxStage.ts`, `snapshot.ts` or the quote sources can move rows into
`other`. Nothing prunes `reports/weekly/`.

## Valuation rules

`computeNetWorth` in `packages/shared/src/networth.ts` is the only place portfolio value is
computed, and it is pure: no `fetch`, no clock, no bindings. The web app, the MCP server and
this worker all call it. Its tests live in `apps/prices/test`, beside the pipeline that feeds
it. The rules that are easy to undo by accident:

- **An unvalued holding is `null`, never zero.** It is counted in `unvaluedCount`. A zero would
  shrink net worth and look like a real number. The same goes for a zero, negative or
  non-finite `unitMultiplier` (`invalid-multiplier`); the multiplier is what lets grams of gold
  meet a per-troy-ounce feed.
- **Conversion tries direct, inverse, then bidirectional triangulation across any available
  bridge currency.** When both a direct and inverse rate exist for a leg, `resolveConversion`
  prefers the fresher `checkedAt`. Triangulation is not dead code: after a member changes the
  base currency (or when mixed currencies share a common bridge in the full market FX set), a
  cross rate bridges the gap until the next run settles direct pairs.
- **Positive-only prices and rates.** `computeNetWorth` ignores any stored price or FX rate
  that is non-finite or `<= 0`, matching parser, admission and CMS validation rules.
- **`stale` comes only from the age issues** (`stale-price`, `stale-fx`, `stale-manual-value`).
  Stale means "real but unconfirmed for too long"; a missing number is a different issue and is
  counted as unvalued. A manual value with no date is `undated-manual-value`, which does not set
  `stale`: nobody can say how old it is.
- **`delisted` and `suspended`.** A delisted holding's stored quote is ignored
  (`delisted-unvalued`, counted unvalued, not stale), and its symbol leaves the fetch list unless
  another holding still needs it. A suspended holding is valued from its last quote and keeps
  being fetched. Neither is written by this worker; see
  [`apps/cms/README.md`](../cms/README.md#data-model-decisions).

The whole breakdown is stored in `snapshots.breakdown`, so a past day renders without
recomputation.

## Symbols

Symbols are whatever `holdings.symbol` and `research.quoteSymbol` say, in Yahoo's dialect:
`AAPL`, `ASML.AS`, `TLV.RO`, `GC=F`. There is no registry. A run prices the union of open
price-feed holdings and watched notes; a symbol held and watched is fetched once.
`research.ticker` is display-only. A bare ticker is the usual mistake outside the US: `TLV`
resolves on Yahoo to an unrelated listing with no currency and is rejected as `no-price`;
Banca Transilvania is `TLV.RO`.

**A watched symbol cannot degrade the run; a held one can.** `quotesFailed` counts only held
symbols and is an alert condition; `watchedFailed` is informational. `research.quoteSymbol` is
free text, and a typo there must not page anyone every 15 minutes. For the same reason a watched
symbol never adds an FX pair.

**A held symbol that never priced does not page either.** `quotesFailed` counts a held symbol
only when a price row already exists: a listing that priced before and does not now. A held
symbol with no stored row is a data-entry fault, counted as `symbolsNeverResolved` and shown to
the member as `missing-price`. A condition no operator can clear must not alert. The CMS
refuses an unresolvable symbol on write, so this counter catches older rows and a source
dropping a listing before it ever stored a row.

**The watched-research read may fail.** A rejection becomes one error and the run continues
with an empty watchlist, so an opt-in feature can never stop net worth from being recorded.

The per-exchange suffix table and what to check when a symbol will not price are in
[`docs/operations.md#adding-a-ticker`](../../docs/operations.md#adding-a-ticker).

## Testing

```bash
pnpm --filter prices test
```

Vitest with `@cloudflare/vitest-pool-workers`, so the tests run inside `workerd`, the runtime
the worker ships to. The config uses the `cloudflareTest()` plugin and does not load
`wrangler.jsonc`: these are unit tests, and loading the worker would pull in the `CMS` service
binding for nothing.

- **No network.** Every provider is covered by a fixture captured from the live endpoint
  (`test/fixtures/`), including the `GBp` case and Yahoo's null-currency listing.
- **The CMS is faked at two levels.** Stage tests use a fake `CmsClient` (`test/fakes/`) that
  records what it was asked to write. Client tests use a stub `Fetcher` and assert the shape of
  the Payload requests, because a wrong query string still returns a valid-looking empty page.
- **Pure functions are tested as tables**: `computeNetWorth`, the alert rules, the alert
  policy, the report grouping.
- **Fixtures and stubs carry no real secrets**; the tokens in them are literal strings that say
  so.

## Related

- [`docs/operations.md`](../../docs/operations.md): running, diagnosing and extending the engine.
- [`docs/api.md`](../../docs/api.md): the CMS API this worker writes through.
- [`apps/cms/README.md`](../cms/README.md): the data model.
- [`apps/backup/README.md`](../backup/README.md): the nightly D1 backup.
