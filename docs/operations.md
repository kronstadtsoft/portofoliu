# Operations

Running the thing. What happens on its own, what to do when it does not, and the rules that
keep a change from breaking production.

- [Hostnames](#hostnames)
- [Deploy procedure](#deploy-procedure)
- [The cron](#the-cron)
- [Diagnosing a failing symbol](#diagnosing-a-failing-symbol)
- [Staleness thresholds](#staleness-thresholds)
- [Alerting, and what it cannot see](#alerting-and-what-it-cannot-see)
- [When an account erasure logs a failure](#when-an-account-erasure-logs-a-failure)
- [Backups and restore](#backups-and-restore)
- [Migration rules](#migration-rules)
- [Adding a ticker](#adding-a-ticker)
- [Adding a price source](#adding-a-price-source)
- [Platform limits that matter](#platform-limits-that-matter)
- [Retention](#retention)

## Hostnames

| What                | Where                                                 |
| ------------------- | ----------------------------------------------------- |
| The app             | <https://portofoliu.app>                              |
| The CMS and its API | <https://cms.portofoliu.app>                          |
| The MCP server      | <https://mcp.portofoliu.app>                          |
| The prices worker   | <https://prices.portofoliu.app> (`PRICES_ORIGIN` in `packages/shared/src/types.ts`) |
| The backup worker   | <https://backup.portofoliu.app> (`BACKUP_ORIGIN` in `packages/shared/src/types.ts`) |

All five are Workers Custom Domains on the `portofoliu.app` zone (Free plan), declared as `routes` in each app's
`wrangler.jsonc`.
Wrangler creates the proxied DNS record and provisions the certificate on the first deploy
that mentions a new pattern; expect the host to refuse connections for a couple of minutes
before the certificate is live, then answer normally. All five workers set
`"workers_dev": false`, so their `*.workers.dev` addresses return 404.

Four places have to agree on the CMS host, and nothing checks them for you:

1. `routes` in `apps/cms/wrangler.jsonc`
2. `CMS_ORIGIN` in `packages/shared/src/types.ts`
3. `serverURL` in `apps/cms/src/payload.config.ts` (which reads `CMS_ORIGIN`)
4. `CMS_DEV_URL` in `apps/web/.dev.vars`, and the `CMS_URL` repository secret if the CI
   e2e job is ever enabled

If (2) and (3) drift apart, artifact downloads 404 silently — `apps/web`'s proxy only
follows an upload URL whose origin matches `CMS_ORIGIN`.

The MCP host is checked for you: `apps/mcp/test/provider.test.ts` parses that worker's
`wrangler.jsonc` and fails if a route pattern stops matching the host in `MCP_ORIGIN`.

### The registry TXT record on `portofoliu.app`

One record in this zone is load-bearing and is **not** Wrangler's to manage. It proves our
ownership of the MCP Registry namespace `app.portofoliu/portofoliu`, and it sits on the
**apex** — not under a `_mcp-auth` or `_mcp-registry` selector, which is the mistake the
registry's own error text exists to catch:

```
portofoliu.app.  IN  TXT  "v=MCPv1; k=ed25519; p=<base64 Ed25519 public key>"
```

Deleting it does not break the running server — it breaks the next `mcp-publisher login dns`,
so the failure surfaces at publish time rather than in production. On key rotation, **remove
the old record**; a stale MCPv1 record left at the apex is tried first and fails verification.
The private key is not in this repository. Background is in
[ADR-005](adr/005-rename-to-portofoliu.md).

**Not published yet.** On 2026-12-03 the apex of `portofoliu.app` carried no `v=MCPv1` record
(`dig +short TXT portofoliu.app @1.1.1.1` showed only the Email Routing SPF). Nothing is
broken by that, because nothing has been published to the registry yet. Add the record before
the first `mcp-publisher login dns`.

### Token scopes

`pnpm --filter cms deploy` runs `deploy:database` first, and that step needs a **D1 scope**
on the Cloudflare token — both for the pre-migration export and for the closing
`wrangler d1 execute D1 --command 'PRAGMA optimize' --remote`. Without it the step fails
with `code: 7403` *after* `payload migrate` has already run, because remote bindings reach
D1 through the Workers API and are unaffected by the missing scope. That asymmetry is the
trap: the schema change lands, the restore point does not.

The scopes this repo needs, all granted on the current token:

```bash
npx wrangler login --scopes account:read user:read workers:write workers_kv:write \
  workers_routes:write workers_scripts:write workers_tail:read zone:read \
  email_sending:write challenge-widgets.write d1:write
```

`zone:read` is for the custom domains, `email_sending:write` for password-reset mail, and
`challenge-widgets.write` for Turnstile. Editing the `scopes` array in
`~/.wrangler/config/default.toml` does nothing — it only records what the token was issued
with, and the grant is enforced server-side. The token must be reissued.

If a deploy ever has to skip the database step, `pnpm --filter cms run deploy:app` ships
the code alone — but only do that when `payload migrate:status` shows nothing pending.

## Deploy procedure

CI deploys every merge to main: the `deploy` job in `.github/workflows/ci.yml` runs after the
`ci` job passes, in the order of `pnpm run deploy`, and fails when a worker's `GET /version` does
not name the pushed commit or when `scripts/drift.ts --wait` finds drift. To deploy, merge and watch that
run. If a worker breaks production, roll it back at once with `wrangler rollback` from its app
directory, then fix forward through a PR.

The CI token is a Cloudflare API token stored in the repository secret `CLOUDFLARE_API_TOKEN`. On the account it grants Workers Scripts,
Workers KV Storage, D1, Workers R2 Storage and Email Sending edit, and Account Settings read; on
the `portofoliu.app` zone, Workers Routes edit and Zone read. D1 is the scope that matters most,
see [Token scopes](#token-scopes). A deploy that fails with an authentication code needs a
reissued token with the missing permission, set again with `gh secret set CLOUDFLARE_API_TOKEN`.

`pnpm run deploy` from a laptop is the fallback, for when CI cannot deploy:

1. **Copy the env files when you deploy from a worktree or a new clone.** The build reads the gitignored files `apps/cms/.env` and `apps/cms/.dev.vars`. Copy both env files from your main clone first. Do not commit them.

## The cron

`portfolio-prices` carries **three** schedules, declared in `apps/prices/wrangler.jsonc`:
`4,19,34,49 * * * *` is the price refresh, 96 times a day, kept off the top of the hour because
the timeouts clustered there; `7 3 * * *` runs the daily CMS housekeeping chores (five minutes
before `portfolio-backup`'s `12 3 * * *` nightly D1 export); and `11 6 * * 1` is the
[weekly price-failure report](#the-weekly-price-failure-report).

`scheduled()` dispatches through `CRON_JOBS` in `apps/prices/src/jobs.ts`, a table keyed by
the cron expression:

| Cron                 | Job            | Runs                                      |
| -------------------- | -------------- | ----------------------------------------- |
| `4,19,34,49 * * * *` | `refresh`      | The price refresh below.                  |
| `7 3 * * *`          | `housekeeping` | The daily CMS housekeeping chores.        |
| `11 6 * * 1`         | `report`       | The weekly price-failure report to R2 (`OPS`). |

Nightly D1 backups run in the isolated `portfolio-backup` worker on `12 3 * * *` (declared in
`apps/backup/wrangler.jsonc`), and `portfolio-prices`'s `/watchdog` aggregates `backup` via the
`BACKUP` service binding.

**A cron with no entry in the table runs nothing.** It logs `no job is registered for this
cron` and returns. It used to fall through to a refresh, which meant that editing the backup
minute in `wrangler.jsonc` — something the comment beside it openly invites — would have
turned the nightly backup into a third daily price refresh with no error and no alert. The
job name is also the heartbeat key, so a job that stops running goes stale on `/watchdog`.

The two lists cannot drift apart quietly: `test/jobs.test.ts` parses `wrangler.jsonc` and
asserts the declared triggers are exactly the table's keys, so changing one without the
other fails the suite rather than failing silently at 03:07.

Every refresh run does the same thing, start to finish:

1. **Gate.** Check `AGENT_API_KEY` and `REFRESH_TOKEN` are installed. A missing secret
   throws immediately, naming the secret and the `wrangler secret put` line that installs
   it, rather than surfacing later as an unexplained 403 from the CMS.
2. **Read.** Every account's `user-settings` row, then three reads for all those accounts
   together: open holdings, watched research notes and active alerts, over the `CMS` service
   binding. Each read is one `where[owner][in]` query, paged until `hasNextPage` is false, and
   the worker groups the rows by owner. A query names at most 50 owners, because D1 refuses a
   statement with more than 100 bound parameters. `user-settings` being unreadable, or empty,
   is the one fatal case — there is then nothing to compute for. When the holdings read fails,
   every account is skipped (`snapshotAction: 'skipped-unreadable'`), each with the error, and
   the run still writes the fetch log.
3. **Quote.** One source chain per distinct symbol across *every* account, run in parallel but
   staggered ~100 ms apart so Yahoo does not see a burst from one IP. `prices` is
   symbol-keyed and tenant-agnostic, so a symbol two accounts share is fetched once.
4. **Write prices.** The latest stored row per symbol is read first (one batched query, not
   one per symbol). The **magnitude guard** then rejects any quote more than 5× from the
   stored price with the currency unchanged. A quote whose trade time is strictly newer
   becomes a new row. A quote that is not newer confirms the stored row instead, when it
   agrees with the row and the row's last confirmation is older than a quarter of the
   smallest `priceStaleAfterMinutes` among the accounts that hold or watch the symbol. The
   quote agrees when it has the same currency, and the same trade time or a price within
   0.5% of the stored one. One bulk `PATCH` per run moves `checkedAt` on all those rows. A
   quote that disagrees confirms nothing and leaves a `not confirmed —` row in
   `price-fetch-log`. A symbol whose chain failed is not confirmed either, and its
   `checkedAt` stays where it was.
5. **FX.** One provider call per distinct base currency covers every currency any account
   with that base has in play — `frankfurter.dev`, with `open.er-api.com` behind it. Accounts
   that share a base share the call, the latest-rate read, the writes and the confirmations.
   Identity is the provider's value date, so only the first run of a publication day adds a
   row. A later run that sees the same value date, or an older one with a rate within 0.5% of
   the stored rate, confirms the stored row the same way, when its last confirmation is older
   than a quarter of the smallest `fxStaleAfterHours` among the accounts on that base
   currency. Each base currency sends one bulk `PATCH`.
6. **Compute.** `computeNetWorth` from `@portfolio/shared` — the same pure module the web
   dashboard runs, which is why the page and the stored snapshot cannot disagree.
7. **Snapshot.** Upsert one row for today's UTC day, per account, **always** — with whatever
   valuation the run computed. A holding whose quote failed is valued from its last stored
   price; one that has no stored price contributes nothing and is counted in `unvaluedCount`.
   A run that could value fewer holdings than the stored row still writes and records a
   `SNAPSHOT <date>` row in `price-fetch-log` saying so, because a snapshot with a known hole
   in it is more useful than a day missing from net-worth history. The only account that gets
   no snapshot is one whose holdings could not be read at all
   (`snapshotAction: 'skipped-unreadable'`): there is then no valuation to store, and writing
   a zero would be a lie rather than a hole.
8. **Alerts.** Evaluate that account's active rules against the quotes this run resolved,
   write an `alert-events` row for each firing, stamp its cooldown, and send the account one
   mail listing them — from `MEMBER_MAIL_FROM`, to the address on its own user record, and
   never through the operator's `ALERT_FROM`. Then prune that account's acknowledged events
   older than 90 days. Nothing in this step can fail the run.
9. **Log.** Write the collected `price-fetch-log` entries.

Step 2 costs three reads whatever the number of accounts, so `gatherMs` stays flat as accounts
are added. Steps 6 to 8 run **once per account**, up to three accounts at a time, over the shared price
and FX maps that steps 3 to 5 produced. Each pass returns a `TenantSummary`; the run summary
carries them all under `perTenant`, and every error one collected is prefixed with the owner
id. The run summary also carries `timings`: the milliseconds each stage took (`gatherMs`,
`quotesMs`, `fxMs`, `tenantsMs`, `fetchLogMs`).

A run has a 60-second deadline. When it passes, the gathering stages stop but the snapshot
and the log still get written, the summary reports `partial: true`, and `errors` says which
stages were skipped. A partial snapshot that says it is partial beats no snapshot.

A failed cron run is **visible**: `scheduled()` writes a `RUN cron` row to
`price-fetch-log`, mails the operator, and re-throws, so Cloudflare records a failed
scheduled invocation instead of a silent no-op. See
[Alerting](#alerting-and-what-it-cannot-see).

Forcing a run and reading the summary is documented in
[`api.md`](api.md#triggering-a-price-refresh).

**Concurrency is best-effort.** A module-scope in-flight promise collapses a cron tick and a
manual refresh that land on the same isolate, which is the overwhelmingly common case. It
does not coordinate across isolates — the real defences against a lost update are the unique
indexes and the snapshot upsert's re-read-and-retry.

## Diagnosing a failing symbol

`price-fetch-log` is the audit trail. It is written only when something happened worth
recording, so its volume tracks real events rather than the cron schedule.

The two `curl` calls below are the operator's way in. A member — or an agent acting as one —
asks the same two questions through the MCP server instead: `list_price_log({ ok: false })`
and `list_price_log({ symbol: "VOD.L" })`, which are the same query with the same sort. Any
active account reads the collection; only a cross-tenant request writes it.

```bash
export PORTFOLIO_API_KEY=$(grep '^AGENT_API_KEY=' apps/cms/.admin-credentials.local | cut -d= -f2-)
export CMS=https://cms.portofoliu.app
export AUTH="Authorization: users API-Key $PORTFOLIO_API_KEY"

# everything that failed, newest first
curl -sS -G -H "$AUTH" "$CMS/api/price-fetch-log" \
  --data-urlencode 'where[ok][equals]=false' \
  --data-urlencode 'sort=-at' --data-urlencode 'limit=25' --data-urlencode 'depth=0'

# one symbol's history
curl -sS -G -H "$AUTH" "$CMS/api/price-fetch-log" \
  --data-urlencode 'where[symbol][equals]=VOD.L' \
  --data-urlencode 'sort=-at' --data-urlencode 'limit=20' --data-urlencode 'depth=0'
```

A healthy row reads `AAPL yahoo ok 2026-08-01T01:42` with
`message: "yahoo: 308.91 USD at 2026-07-31T20:00:01.000Z"`. A failure carries every attempt
in the chain, joined by ` | `, so one row tells you what each provider said.

A run that confirms an unchanged quote writes no row here. The confirmation is recorded on the
price row itself, as `checkedAt`. If the CMS refuses that confirmation, the symbol gets an
`ok: false` row whose message begins `confirmation rejected —`. A quote that is not newer
and disagrees with the stored row gets an `ok: false` row whose message begins
`not confirmed —` and names both figures with their times.

`symbol` also carries pseudo-symbols for run-level events:

| `symbol`            | Written when                                                          |
| ------------------- | --------------------------------------------------------------------- |
| `RUN cron`          | A scheduled run aborted before it could finish. `message` has the cause. |
| `SNAPSHOT <date>`   | The day's snapshot was written although this run could value fewer holdings than the stored row, with both unvalued counts. The row is a record of the degradation, not of a skip. |
| `FX <base>`         | No FX provider answered.                                              |
| `FX <base>/<quote>` | The CMS refused a new rate, or refused the confirmation of a stored one, or a provider answered an older rate more than 0.5% from the stored one. |

One kind of row is written by `apps/cms` rather than by `apps/prices`: `source: "cms"`, an
ordinary ticker in `symbol`, and a message beginning "the holding carrying …". That is the
symbol check on `holdings.symbol` reporting that it could not reach a price source and let
the write through unverified. See
[`apps/cms/README.md`](../apps/cms/README.md#a-price-feed-symbol-is-checked-against-the-price-sources-before-it-is-stored).

Failure kinds, and what each one usually means:

| Kind                | Cause                                                                     |
| ------------------- | ------------------------------------------------------------------------- |
| `unsupported`       | No source in the chain claims this symbol shape. Check the ticker.        |
| `http` / `network`  | The provider answered badly or not at all. Usually transient; a `429` from Yahoo means the run got rate-limited. |
| `parse`             | The body was not what the parser expects, for example an HTML error page, or a CNBC quote with no trade time. |
| `no-price`          | The provider resolved the symbol but returned no quote — often the wrong ticker. `TLV` resolves to an unrelated NasdaqGS row with `currency: null`; `TLV.RO` is the Bucharest listing. |
| `unknown-currency`  | The quote currency is not in `CURRENCY_CODES`. Rejected rather than stored under a guess. |
| `magnitude-anomaly` | The quote is more than 5× from the stored price with the same currency. Nothing was written or confirmed. |
| `not confirmed`     | The quote is not newer than the stored row and disagrees with it: another currency, or more than 0.5% from its price at another trade time. Nothing was written or confirmed. |

A `magnitude-anomaly` is the one that wants a human. It exists for the failure class that no
type check can see — a minor-unit mistake, a provider serving a different instrument under
the same ticker, a decimal point lost in a scrape — all of which produce a number wrong by a
*factor* and, stored, poison the series that the fallback path then reaches for. Read the log
entry, decide whether the move is real, and if it is, let the next run through by clearing
the stale row.

A `not confirmed` row that repeats on every run means that a source and the stored row
disagree. The stored row turns stale after the threshold. Compare both figures with the
provider's own page. If the stored row is the wrong one, clear it, and let the next run
store the quote.

**Ordinary quiet days look like failures and are not.** `pricesWritten: 0` and
`fxWritten: 0` are the normal weekend result: every quote resolved, none was newer than what
is stored, so no row was added and the snapshot is still correct. `pricesConfirmed` and
`fxConfirmed` count the stored rows that the run confirmed instead, and they are `0` too on a
run where no confirmation was due. A closed market does not make a figure stale. `stale: true` means that no refresh has confirmed a figure within the account's
threshold: the sources failed for that long, or the cron did not run.

When the CMS itself is the problem, the run fails at step 2 with a `502` from `/refresh` and
nothing is written at all.

## The weekly price-failure report

Every Monday at 06:11 UTC the `report` job groups the last 7 days of failed
`price-fetch-log` rows and stores the result in R2 at `reports/weekly/<YYYY-MM-DD>.json`.
The groups and the error classes are in `apps/prices/README.md`.

Use the report, not `list_price_log`, for a week of failures. The MCP tool returns at most
300 rows and has no date filter, and the BVB bonds alone write about 500 failed rows a week.

```bash
export PRICES=https://prices.portofoliu.app   # PRICES_ORIGIN in packages/shared/src/types.ts

# the newest stored report
curl -sS -H "x-admin-token: $ADMIN_TOKEN" "$PRICES/report"

# build and store one now, over the 7 days up to this moment
curl -sS -X POST -H "x-admin-token: $ADMIN_TOKEN" "$PRICES/report"
```

`GET /report` answers `404` with `no_report` until the first report exists. A `POST` on the
same date replaces that date's object.

To read an older week, fetch the object from R2:

```bash
wrangler r2 object get portfolio-ops/reports/weekly/2026-10-19.json \
  --jurisdiction eu --remote --pipe
```

If the job fails, it logs `weekly report failed` and writes no heartbeat. `/watchdog` lists
`report` as `stale` after 8 days but still answers `200`, so a missed report does not page.
The weekly review routine reads `generatedAt` from `GET /report` and files a "Weekly price
report missing" ticket when it is more than 2 days old. Run `POST /report` by hand to see
the error.

## Staleness thresholds

Three numbers in the account's `user-settings` row decide when a figure is called stale. They
are inputs to `computeNetWorth`, so they change what the dashboard flags — they never
change stored data. Every account has its own row; there is no global any more.

| Setting                     | Default | Measured against                                          |
| --------------------------- | ------- | --------------------------------------------------------- |
| `priceStaleAfterMinutes`    | `120`   | `prices.checkedAt`: the last refresh that confirmed the price |
| `fxStaleAfterHours`         | `36`    | `fx-rates.checkedAt`: the last refresh that confirmed the rate |
| `manualValueStaleAfterDays` | `180`   | `holdings.manualValue.asOf`                                |

A refresh confirms a price or a rate when a source answers with a usable figure. A newer
figure becomes a new row with `checkedAt` set to the run clock. A figure that is no newer
moves `checkedAt` on the stored row when it agrees with it: the same trade time or value
date, or a value within 0.5% of the stored one in the same currency. A closed market, a
weekend and a day without an ECB publication therefore leave the figure confirmed, and the
flags stay off. A failed check confirms nothing, and neither does an answer that disagrees
with the stored figure or a run that never happens. The two market thresholds are
therefore the time a source may stay down before the dashboard says so. The quote's own
time, `prices.fetchedAt`, is still shown as the day the quote traded, but it decides nothing
about staleness.

To save writes, a run moves `checkedAt` only when the stored value is older than a quarter
of the smallest threshold among the accounts that use the figure. At the default 120
minutes a price is confirmed every other run, and at the default 36 hours a rate about every
nine hours. While the sources answer, a figure is therefore never older than a quarter of
its threshold plus one cron interval. When they stop, the flag appears between three
quarters of the threshold and the full threshold after the last successful check.

Change them in the admin (**System → User settings**) or over the API. `/mine` answers the
row belonging to whatever credential you present:

```bash
SETTINGS=$(curl -sS -H "$AUTH" "$CMS/api/user-settings/mine" \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')

curl -sS -X PATCH "$CMS/api/user-settings/$SETTINGS" -H "$AUTH" \
  -H 'Content-Type: application/json' -d '{"priceStaleAfterMinutes":60}'
```

Two distinctions worth keeping straight when reading the flags:

- **stale is not unvalued.** `stale` is computed only from the age-based issues
  (`stale-price`, `stale-fx`, `stale-manual-value`). A holding with no price at all is not
  stale, it is unvalued, and it is counted in `unvaluedCount`.
- **undated is not stale.** A manual value with no `asOf` reports `undated-manual-value` and
  does **not** set `stale`. The value is used and the holding is valued; nobody can say how
  old the number is. Fix it by putting a date on it, not by re-entering the amount.

### Deploying the `checkedAt` columns

Migration `20261016_143711_prices_fx_checked_at` adds `checked_at` to `prices` and
`fx_rates`. Run it before the `prices` worker deploys: `pnpm run deploy` does this, because
`cms` migrates first and `prices` ships last. A price that the old `prices` worker adds
before the new `cms` is live gets no `checked_at`, and the new code cannot read that row.
After the deploy, fill those rows. Run this from `apps/cms`:

```bash
npx wrangler d1 execute D1 --remote --command \
  "UPDATE prices SET checked_at = updated_at WHERE checked_at IS NULL; UPDATE fx_rates SET checked_at = updated_at WHERE checked_at IS NULL;"
```

## Alerting, and what it cannot see

`portfolio-prices` sends mail through the Cloudflare `send_email` binding, from
`alerts@portofoliu.app` (the `portofoliu.app` zone is onboarded for Email Sending; see
ADR-005), to the address in the `ALERT_TO` secret. Three conditions, each with its own noise budget:

| Condition        | Raised when                                                      | First mail | Repeats |
| ---------------- | ---------------------------------------------------------------- | ---------- | ------- |
| `run-failed`     | A cron refresh threw for the second time within 6h.               | 2nd abort  | 6h      |
| `run-degraded`   | A cron refresh finished, but not cleanly.                         | after 1h   | 24h     |
| `backup-failed`  | The nightly D1 export did not land in R2.                         | at once    | 12h     |

**This is the operator's channel, and it is not the members'.** A price alert somebody wrote
on a research note is evaluated by the same worker in the same run, but it is mailed from
`MEMBER_MAIL_FROM` (`no-reply@portofoliu.app`) to that account's own address, with no
`[portofoliu]` subject prefix and no budget beyond each rule's own cooldown. Two senders, so
that a member replying to an alert cannot land in the operator's alerting inbox. A member mail
that cannot be sent — no address on the owner record, a rejected send — is one line in the
run's `errors[]`, which is enough to make the run *degraded* and reach the operator that way;
the events themselves still stand in that member's dashboard inbox, which is the record rather
than the mail. The reasoning is in
[`apps/prices/README.md#price-alerts`](../apps/prices/README.md#price-alerts).

**There is no nightly "all is well" mail.** A message that arrives every night is a message
nobody reads. What does arrive, once, is a **recovery notice** — and only for a condition
the operator was actually told about. A spell that resolved before anyone heard of it stays
unmentioned.

"Degraded" is not a new judgement. It is read off the `RunSummary` the run already produces:
`quotesFailed`, `quotesRejected`, `partial`, a `snapshotAction` of `kept-stored`,
`skipped-unreadable` or `failed`, and the `errors` list that already decides whether `/refresh` answers `207`.
`unvaluedCount` and `stale` are deliberately **not** in it — a manual holding with no value
is a data-quality fact the dashboard already shows, and alerting on it would mail every day
forever about something no run can fix. Nor is `watchedFailed`: `quotesFailed` counts only
symbols that back an open holding, and a research note's hand-typed `quoteSymbol` that no
source resolves is a `price-fetch-log` row and nothing more. One member typing a bare
`ASML` must not be able to page the owner every 15 minutes for good.

**A symbol that never resolved is not an outage, and does not page.** `quotesFailed` counts
only held symbols that have a stored price row and failed *today* — a listing that priced
yesterday and does not now, which is a real fault somebody can act on. A held symbol that has
never once produced a price row is counted separately as `symbolsNeverResolved` and is
deliberately outside every alert condition. Nothing the operator can do fixes a ticker that
was never real, so wiring it to mail would raise a condition that never clears: the same
"page the owner forever" hole the `watchedFailed` split closes on the research side, closed on
the holdings side too. It reaches the member instead, as `missing-price` on the holding in
`list_holdings` and on the dashboard, which is where a data-entry fault belongs — and
`list_price_log({ symbol })` is how they find out it was never real, rather than waiting for
an outage that is not coming.

The CMS now refuses an unresolvable `holdings.symbol` on write, so `symbolsNeverResolved`
should stay at zero: what is left for it to catch is rows created before that check existed,
and a source quietly dropping a listing that used to price but never got as far as a stored
row.

The hour of grace on `run-degraded` is the whole anti-noise mechanism: at one run every 15
minutes it means **four consecutive failing runs**. `run-failed` waits for a second abort within
six hours, clean runs between them or not: one abort on its own sends nothing. A refresh that stops for
good is the `/watchdog`'s job, not this mail's. A single Yahoo `429` that the next tick recovers from
never reaches a mailbox. The counter is kept in R2 (`state/alerts.json`, beside the backups)
rather than in a module global, because a module global does not survive an isolate and
would reset the grace window on every eviction.

Nothing about alerting can fail a run. Every path is wrapped; a broken `EMAIL` binding or a
missing `ALERT_TO` is logged and swallowed.

The mail carries the failing detail — the reasons, each held symbol no source could price with
every source attempt of its chain (marked `never priced` when it has no stored row), the
counts, the stage timings, the first ten error strings — and **not** `totalValue`. The
`run-failed` mail's error line names the stage that threw and the time each stage took up to
that point. Use the timings to find the slow stage when the run hits its deadline. The run
summary is a description of a private portfolio and an alert only needs the part that broke.

Only the **cron** path alerts. A manual `POST /refresh` hands its summary straight back to
whoever asked for it; mailing about a run somebody is watching in a terminal is noise.

### What this does not catch

**An alert that only sends from inside the worker cannot report the worker not running.**
That is not a gap that can be closed from in here, and Cloudflare does not close it either:
as of August 2026 there is **no native alert for Worker exceptions, error-rate spikes or
failed Cron Triggers on any non-Enterprise plan**. The zone-level Origin Error Rate and
Advanced Error Rate alerts are Enterprise-only. Workers Logs and Analytics Engine are
query-only and cannot drive a notification. So in-worker mail is the whole of what is
available, and these stay uncovered by it:

- either cron trigger never firing at all (a bad deploy, a disabled trigger, a platform
  incident, an account-level suspension)
- the `EMAIL` binding, the sending zone or the destination address breaking — the alerter
  cannot alert about itself
- anything that happens between ticks and is repaired before the next one
- a rate limiter or service binding missing from a deployed worker. Since KFI-136 every
  request served unmetered writes an **error-severity** line naming the binding, on all three
  workers, and every missing binding — limiter or service — uses the phrase `is not bound to
  this worker`. But that line only exists to be *found*: nothing here can turn it into a
  notification. After any deploy that touched a binding block, check it with

  ```bash
  npx wrangler tail portfolio-web --status error
  ```

  rather than a Workers Logs query. `head_sampling_rate` is `0.01` on `portfolio-web` and
  `0.05` on `portfolio-cms`, so Workers Logs ingests a fraction of records and a low-traffic
  form could produce no queryable line for hours. `wrangler tail` is a live stream and is
  unaffected by that rate. The severity is what makes `--status error` work, so a report
  written through `console.log` instead of `workerLog` silently loses this

### A deployed worker that lags main

`pnpm run deploy` and each `pnpm --filter <app> run deploy` first run `scripts/deploy-guard.ts`. It
refuses a tree with uncommitted or untracked files, and a HEAD that is not `origin/main`. The
root deploy runs the guard once, before the first worker ships, so a refusal never leaves the
stack half-deployed. Each worker's `deploy:worker` step then stamps the commit into
`DEPLOYED_COMMIT`. A public `GET /version` on each worker's origin returns it as `{ commit }`.
The origins are the `*_ORIGIN` constants in `packages/shared/src/types.ts`.

The `Deploy drift` workflow runs `scripts/drift.ts` daily at 06:17 UTC and on demand. It holds
no secrets. For each worker, it fails when the deployed commit lacks the latest change on main
to that worker's `apps/<app>` directory, `packages/shared` or `pnpm-lock.yaml`. Files no worker
ships do not count: the test suites and their configuration (`NOT_SHIPPED` in the script) and
the apps' READMEs. It also fails
when `/version` does not answer or names no commit. Passing `--wait` (as the post-deploy check in
`.github/workflows/ci.yml` does) retries propagation and transient HTTP/fetch failures for up to a
minute while Cloudflare Workers edge servers converge, while failing immediately on permanent
local or format errors. The log lists the missing commits per
worker. When it fails, deploy the named worker from main with `pnpm --filter <app> deploy`.
Deploy `cms` and `web` together, in that order, as the Deploy section of `CLAUDE.md` states.

### The external check that closes it

`GET /watchdog` on `portfolio-prices` exists for exactly this, and it is unauthenticated on
purpose so a third-party monitor can read it:

```bash
curl -sS https://prices.portofoliu.app/watchdog   # PRICES_ORIGIN
# {"service":"portfolio-prices","status":"ok","jobs":[
#   {"job":"refresh","status":"ok","lastRunAt":"2026-08-01T03:00:12.114Z",
#    "ageSeconds":248,"staleAfterSeconds":2700},
#   {"job":"backup","status":"ok","lastRunAt":"2026-08-01T03:07:41.802Z",
#    "ageSeconds":21697,"staleAfterSeconds":93600}]}
```

**It lists every job in the cron table, each against a budget of its own.** `refresh` may be
45 minutes behind — three missed ticks — `backup` 26 hours, one missed night plus an hour of
slack, and `report` 8 days, one missed Monday plus a day. Anything past that is `stale`; a job
that has never completed is `unknown`. The top-level `status` is the worst of `refresh` and
`backup`, and either of them `stale` or `unknown` answers **503**. `report` is listed but does
not change the top-level `status`: a missing weekly report is not an outage.

Both budgets matter, and the backup's is the one that took longest to notice was missing.
A refresh that stops is loud within the day — the dashboard goes stale under the owner's
eyes. A backup that stops is silent indefinitely: nothing throws, so no `backup-failed`
alert is ever raised, and the retention floor keeps the last seven dumps in the bucket for
good. The bucket stays comfortably populated while the newest copy in it ages past
usefulness. That is the longest-fused failure in this system, and one job-keyed heartbeat is
what closes it.

Each timestamp comes from `state/last-run/<job>.json` in R2, written by that job when it
*completes*, and **not** from the `lastRun` module variable that `/health` reports: that
variable lives in one isolate, and an isolate that has been evicted would report a healthy
worker as dead.

Set up **one free UptimeRobot monitor** (the free tier allows 50 monitors at 5-minute
intervals) as an HTTP(s) monitor on that URL, alerting on any non-2xx. One monitor still
covers both jobs. That is the only thing in this system that can tell you the worker stopped
running, because it is the only thing that is not the worker.

The answer is cached in the Workers cache for 60 seconds. The endpoint is unauthenticated,
by design, and each uncached hit is a billed R2 read per job — a 30-second monitor would be
thousands a day, and anyone who finds the URL could drive that number at will. A monitor
polling faster than the cache simply reads the cached copy; no schedule this worker keeps is
measured in seconds, so a minute of staleness costs nothing.

`/watchdog` deliberately carries a status, a timestamp and an age per job, and nothing else.
It is public, and the rule that the anonymous surface says nothing about the portfolio — the
rule that shrank `/health` to `{service, status, time}` after it was publishing net worth —
holds here too. The CMS's own health endpoint was left alone for the same reason: it would
have to learn about the price worker's schedule to answer this question, and it is the wrong
place to grow a field.

`status: "unknown"` is what a bucket that has never seen a given job answers. The heartbeats
live in R2, not in the isolate, so they survive a deploy: expect `unknown` only on a genuinely
new bucket — until the first refresh lands, and then until the first backup does.

## When an account erasure logs a failure

Deleting an account is one `beforeDelete` chain in `portfolio-cms`
(`src/hooks/cascade.ts`). It is deliberately built to **finish and complain** rather than
stop half-way: a refusal mid-cascade would leave a live user row over an emptied portfolio,
which is worse for the person who asked to be deleted than a residue an operator can clear.
So the lines below are the only signal that anything was left behind, and each carries
the `userId` — which is what you need, because `owner` is `ON DELETE SET NULL` and the rows
stop being attributable to anyone the moment the user row goes.

Query them in Workers Logs on `portfolio-cms` (retention 7 days; error records are not
sampled):

| Log line | What survived | Remedy |
| --- | --- | --- |
| `account erasure could not remove every row of a collection` | D1 rows in the named `collection`, still owned by `userId` at the time. `err` says why | Read the companion line `account erasure left data behind…`, emitted by the same delete. Its `survivors` name the ids (first 200 per collection): delete each with `DELETE /api/<collection>/<id>` as the operator. Its `versions` name a versioned collection: run `wrangler d1 execute portfolio-db-eu --remote --command "delete from _<collection>_v where version_owner_id = $ID"` (the child tables cascade) |
| `account erasure could not remove the uploaded files from R2` | The objects named in `filenames`, in `portfolio-artifacts` | `wrangler r2 object delete "portfolio-artifacts/<filename>" --jurisdiction eu --remote` for each. The companion line's `files` names the ones R2 still answered for |
| `R2 is not bound to this worker` | The same objects, and nothing was attempted | Restore the `R2` entry in `r2_buckets` and redeploy, then delete the objects as above |
| `account erasure could not list the uploaded files before removing their rows` | Possibly objects in `portfolio-artifacts`, with no filename to name them | List the bucket in the dashboard and compare it with `select filename from artifacts`. Delete every object no row names |
| `account erasure could not record itself in the erasure ledger` or `ERASURE_LEDGER is not bound to this worker` | Everything in D1 — the delete fails closed with HTTP `503` before removing any row so an account cannot be erased without a durable ledger record | Restore the `ERASURE_LEDGER` R2 binding or R2 write health, redeploy if needed, and ask the member (or operator) to retry the deletion |
| `account erasure could not revoke the OAuth grants held for this account` | The member's OAuth grants and their tokens, in `OAUTH_KV` on `portfolio-mcp` | Below |
| `MCP is not bound to this worker` | The same, but nothing was even attempted | The `services` block naming `portfolio-mcp` is missing from the deployed `portfolio-cms`. Redeploy it, then clear the residue below. Every erasure since the bad deploy left grants standing, so widen the query rather than treating it as one account |

The OAuth lines are the only cases that reach outside Cloudflare's EU stores.
Nothing is live: the `api-keys` row went with the cascade, so the grant authenticates nothing
from the moment of erasure, and every entry carries a TTL — refresh tokens and grants age out
within **90 days** on their own. Clearing it by hand is a privacy nicety, not an incident.

```bash
# the account id is in the log line
ID=42
NS=YOUR_OAUTH_KV_NAMESPACE_ID   # the OAUTH_KV "id" in apps/mcp/wrangler.jsonc

# what is still there
wrangler kv key list --namespace-id "$NS" --remote --prefix "grant:$ID:"

# each grant id from that listing also has tokens under its own prefix
wrangler kv key list --namespace-id "$NS" --remote --prefix "token:$ID:"

# delete what the two listings named, tokens first
wrangler kv key delete --namespace-id "$NS" --remote "token:$ID:<grantId>:<tokenId>"
wrangler kv key delete --namespace-id "$NS" --remote "grant:$ID:<grantId>"
```

`--remote` is not optional: without it these read and write the local miniflare namespace and
answer "no keys", the same trap as `d1 execute`.

The trailing colon in each prefix is load-bearing: without it `grant:1:` also matches
account `10`. Deleting a token key alone is safe (the grant is what authorises); deleting the
grant while leaving tokens is also safe, and the provider's own `purgeExpiredData` sweep
treats a token with no grant as orphaned. If the listing comes back empty, the revocation had
in fact succeeded and the failure was in the reply, not the work.

**If it is failing repeatedly rather than once**, the cause is the binding rather than the
data: check that `portfolio-mcp` still exports the `GrantErasure` entrypoint the `services`
block in `apps/cms/wrangler.jsonc` names. A renamed or removed entrypoint makes every
erasure log this line while erasing the D1 side perfectly. A binding that is gone altogether
logs the third line instead, which is the same fault one step earlier.

## Suspending an account

Suspension is the operator's abuse control.

1. Open the account in the admin, under **System · Users**.
2. Set **Status** to Suspended and save.

Every session on the account ends at once, and every key and MCP grant stops working. The
account is deleted 12 months after `suspendedAt` by the daily `account retention` chore. To
delete it sooner, delete the user in the admin. To lift the suspension, set **Status** back to
Active; that clears `suspendedAt`.

## Backups and restore

**One mechanism, one destination, one restore procedure.** The isolated `portfolio-backup` worker
exports the production D1 to R2 at **03:12 UTC** every night (five minutes after
`portfolio-prices`'s `03:07 UTC` housekeeping), and the pre-migration restore point goes
through the same endpoint. There is no second exporter and no local `backups/` directory any
more.

### The nightly job

| What        | Where                                                            |
| ----------- | ---------------------------------------------------------------- |
| Schedule    | `12 3 * * *` in `apps/backup/wrangler.jsonc`                     |
| Bucket      | `portfolio-backups` (R2, EU jurisdiction), bound as `BACKUPS`    |
| Key         | `d1/portfolio-db/portfolio-db-20260801T031200Z.sql`              |
| Mechanism   | D1 REST export → signed URL → streamed into R2                   |

**The key still says `portfolio-db`, and that is on purpose.** The database it dumps is now
`portfolio-db-eu`, but `BACKUP_PREFIX` in `apps/backup/src/backup.ts` is what the retention
pruner scans. Renaming it to match would leave every dump written before the rename outside
the pruner's reach — copies of members' financial records with nothing left to expire them.
A path that reads slightly stale is the cheaper of the two mistakes.

**03:07, not 03:00.** After midnight UTC, so the dump contains a finished previous day's
`snapshots` row; off the `:00/:15/:30/:45` grid, so the backup tick never lands in the same
minute as a price tick — they would share an isolate and a subrequest budget, and a D1
export blocks the database while it runs; and 06:07 in Bucharest, hours after the US close,
so a slow export cannot slow a run that matters.

**`wrangler d1 export` is a CLI and does not exist inside a Worker.** The job calls the D1
REST endpoint instead — `POST /accounts/{account}/d1/database/{database}/export` with
`output_format: "polling"` — polls until the job hands back a signed URL, and streams that
response body straight into R2. Nothing is buffered in the isolate. An in-Worker dump built
from `sqlite_master` was the alternative and is strictly worse: it would have to re-implement
SQL escaping, and it would spend a subrequest per table.

**A separate bucket from `portfolio-artifacts`, deliberately.** That bucket holds user
uploads served back through the CMS and lives as long as the documents that reference them.
This one holds full copies of production and expires on a schedule. Different lifecycles,
different blast radius — a prune bug in one must not be able to reach the other — and
nothing but this worker ever reads or writes here.

**Retention is sized against D1 Time Travel, not against nothing.** Time Travel already
covers the last **30 days at minute granularity** on the paid plan, so a pile of dailies
inside that window is redundant with a better tool. What the dumps are for is the horizon
Time Travel cannot reach and the failure Time Travel cannot survive — a dropped database, a
lost account. So:

- every dump is kept for **35 days** — just past Time Travel's edge, so there is no gap when
  the window expires;
- the **first dump of each month** is kept for **12 months**;
- and **never fewer than 7** objects are kept, however old they are. An age-only rule would
  delete every copy if the job stopped running for a season and then ran once.

### Taking and listing one by hand

`POST /backup` and `GET /backup` on `portfolio-backup`, behind the operator-only
`X-Admin-Token` secret (`ADMIN_TOKEN`, separate from `portfolio-web`'s `REFRESH_TOKEN`):

```bash
export ADMIN_TOKEN=$(grep '^ADMIN_TOKEN=' apps/cms/.admin-credentials.local | cut -d= -f2-)
export BACKUP=https://backup.portofoliu.app   # BACKUP_ORIGIN in packages/shared/src/types.ts

# take one now
curl -sS -X POST -H "x-admin-token: $ADMIN_TOKEN" "$BACKUP/backup"

# what is in the bucket, newest first
curl -sS -H "x-admin-token: $ADMIN_TOKEN" "$BACKUP/backup"
```

`pnpm --filter cms backup:database` still exists and still gates on
`payload migrate:status` — an app-only `pnpm run deploy` must not dump the whole database — and
`deploy:database` still chains it with `&&`, so **if the backup fails the migration never
starts.** It now calls `POST /backup` instead of running its own export, which means the
pre-migration restore point is off-site rather than on one laptop, and there is one
retention policy rather than two.

### Restore

**Inside 30 days, reach for Time Travel first.** It restores the live database in place, at
minute granularity, with no dump involved:

```bash
wrangler d1 time-travel info portfolio-db-eu
wrangler d1 time-travel restore portfolio-db-eu --timestamp=2026-08-01T14:31:00Z
```

That is the right answer for a half-applied migration. The R2 dumps are for what Time Travel
cannot do: going back further than 30 days, restoring into a *different* database, or
recovering when the database itself is gone.

**Time Travel does not reach across the EU migration.** The window belongs to a database, not
to a name, and `portfolio-db-eu` was created on 2026-08-05. Nothing before that is reachable
this way. The last state of the retired `portfolio-db` survives only as a dump, at
`d1/portfolio-db/portfolio-db-20260805T141900Z.sql`, and it ages out on the normal retention
schedule like any other.

**The quirk: `wrangler d1 execute --file` cannot replay a `d1 export` dump.** Verified
against wrangler 4.118.0 — it dies with `no such table: main.users`. The dump is ordered as
SQLite stored the tables, so `INSERT INTO users_sessions` runs long before `CREATE TABLE
users`, and the dump's own leading `PRAGMA defer_foreign_keys=TRUE` does not save it:
deferral postpones *checking* a foreign key, and the complaint here is that the referenced
table does not exist yet. D1 also ignores `PRAGMA foreign_keys=OFF` — it is not in D1's
supported pragma list — so the escape hatch that makes this work locally is not available
remotely. The fix is to load **all schema first, then all data**.

```bash
# 1. find the dump
curl -sS -H "x-admin-token: $ADMIN_TOKEN" "$BACKUP/backup"

# 2. pull it out of R2
#    `--jurisdiction eu` is not optional: the bucket lives in the EU namespace, and a command
#    that omits the flag looks in the default namespace and reports that the key is missing.
wrangler r2 object get portfolio-backups/d1/portfolio-db/portfolio-db-20260801T030700Z.sql \
  --jurisdiction eu --remote --file /tmp/dump.sql

# 3. VERIFY IT BEFORE YOU NEED IT. sqlite3 honours foreign_keys=OFF, so it swallows the
#    dump's ordering in one pass — this is the step that turns a file into a backup.
rm -f /tmp/verify.sqlite
sqlite3 /tmp/verify.sqlite "PRAGMA foreign_keys=OFF" ".read /tmp/dump.sql"
sqlite3 /tmp/verify.sqlite \
  "select (select count(*) from users) users, (select count(*) from holdings) holdings, \
          (select count(*) from snapshots) snapshots;"

# 4. split schema from data — the INSERTs are one per line, everything else is DDL
grep -v '^INSERT INTO' /tmp/dump.sql | grep -v '^PRAGMA' > /tmp/schema.sql
{ echo 'PRAGMA defer_foreign_keys=TRUE;'; grep '^INSERT INTO' /tmp/dump.sql; } > /tmp/data.sql

# 5. restore into a NEW database, never over the live one. `--jurisdiction eu` is load-bearing:
#    jurisdiction is fixed at creation and cannot be applied afterwards, so a restore that
#    omits it lands outside the EU namespace and quietly breaks the residency the privacy
#    notice states. Getting it wrong means creating the database again, not correcting it.
wrangler d1 create portfolio-db-restore --jurisdiction eu
wrangler d1 execute portfolio-db-restore --remote --file /tmp/schema.sql -y
wrangler d1 execute portfolio-db-restore --remote --file /tmp/data.sql -y
wrangler d1 execute portfolio-db-restore --remote \
  --command 'select count(*) from holdings' -y

# 6. repoint apps/cms/wrangler.jsonc — BOTH the top-level `d1_databases` and the one under
#    `env.remote` — at the new database_id, then `pnpm --filter cms run ship:app`
```

`ship:app` skips the deploy guard, because the repoint is not on main yet. Merge the repoint
next and deploy from main, so the stamped commit matches what runs.

Step 4's `PRAGMA defer_foreign_keys=TRUE` is load-bearing: with every table created, the
INSERTs still arrive child-before-parent, and without deferral D1 answers
`FOREIGN KEY constraint failed`. Both halves of this were verified against a real dump on
wrangler 4.118.0 (locally, against miniflare's D1 — the remote leg has not been rehearsed
against production, and rehearsing it is the point of step 5 creating a *new* database).

**7. Erase again what the restore brought back.** Every erasure since the dump was taken is
in the ledger at `erasures/` in `portfolio-erasure-ledger`, and the accounts it names are now live
again. As soon as the CMS points at the restored database:

```bash
curl -sS -X POST -H "x-admin-token: $ADMIN_TOKEN" "$PRICES/housekeeping"
```

Each call erases up to ten accounts and answers `remaining` in the `erasure replay` result.
Repeat until it is `0`. The same call also runs the `price fetch log prune` and the
`account retention` chores. The same call runs every night before the backup, so a missed step
closes within a day, but a restored account is a breach of an erasure request until it does.
A Time Travel restore needs the same step.

**Seed the ledger once, at the first deploy that carries it.** Accounts erased before the
ledger existed have no entry, so a restore would bring them back without notice. Every kept
dump still holds them. Run this once after the first deploy, with the same `REFRESH_TOKEN` and
`PRICES` as above:

```bash
# every account any kept dump holds, as id|created_at
rm -f /tmp/then.txt
for KEY in $(curl -sS -H "x-admin-token: $ADMIN_TOKEN" "$BACKUP/backup" | jq -r '.backups[].key'); do
  wrangler r2 object get "portfolio-backups/$KEY" --jurisdiction eu --remote --file /tmp/dump.sql
  rm -f /tmp/dump.sqlite
  sqlite3 /tmp/dump.sqlite "PRAGMA foreign_keys=OFF" ".read /tmp/dump.sql"
  sqlite3 /tmp/dump.sqlite "select id || '|' || created_at from users" >> /tmp/then.txt
done
sort -u /tmp/then.txt -o /tmp/then.txt

# every account live now
wrangler d1 execute portfolio-db-eu --remote --json \
  --command "select id || '|' || created_at as k from users" | jq -r '.[0].results[].k' | sort -u > /tmp/now.txt

# one ledger entry for each account a dump holds and the live database does not
comm -23 /tmp/then.txt /tmp/now.txt | while IFS='|' read -r ID CREATED; do
  wrangler r2 object put "portfolio-erasure-ledger/erasures/$ID/$CREATED" --file /dev/null --jurisdiction eu --remote
done
rm -f /tmp/dump.sql /tmp/dump.sqlite /tmp/then.txt /tmp/now.txt
```

The dumps are full copies of production data: run this on the operator's machine only, and
delete the files afterwards as the last line does.

Restoring **over** the live database is not supported here and is not a good idea: the dump
carries `CREATE TABLE` for every table, which collides with the tables already there. Create,
verify, repoint.

A dump is a full copy of production data. Do not commit one, do not paste one anywhere.

## Migration rules

Migrations live in `apps/cms/src/migrations`, are committed, and are the source of truth for
both the local and remote schema. Create one with:

```bash
pnpm --filter cms payload migrate:create
```

### Never run `migrate:down` against remote

> `migrate:down`, `migrate:reset` and `migrate:refresh` with `CLOUDFLARE_ENV=remote` are
> forbidden. Payload's `down` is generated by drizzle, not written by hand: it drops tables
> and columns to restore the previous shape, and every row in them goes with it. There is no
> rollback of the rollback.

Fix a bad production migration by writing a new forward migration, by rewinding with
[Time Travel](#restore), or by restoring the dump `deploy:database` took. `migrate:down` is a
local-development tool only.

### Never let a generated migration rebuild a table

**Always read the generated SQL before committing it, and expect to rewrite parts of it.**

Drizzle rebuilds a SQLite table whenever a column's type or nullability changes: it creates
`__new_<table>`, copies rows across with `INSERT INTO … SELECT`, drops the original and
renames. Two things go wrong with that on D1.

1. **The copy selects columns that do not exist yet.** Drizzle builds the SELECT from the
   *new* column list, so a column being added in the same migration is read from a table
   that does not have it. SQLite does not error — a double-quoted unknown identifier is
   silently reinterpreted as a string literal — so every migrated row gets the column *name*
   as its value. `20260731_233708_domain_model` line 366 has this bug; it did no damage only
   because `payload_locked_documents_rels` was empty at the time, which was verified against
   the remote database.
2. **D1 ignores `PRAGMA foreign_keys=OFF`.** It is not in D1's supported pragma list, so the
   `DROP TABLE` in the middle of a rebuild hits a live foreign key and the migration dies
   half-applied — with no transaction to unwind it, because the adapter does not wrap
   migrations in one. **Miniflare honours the pragma, so this passes locally and fails only
   against production.** `20260801_001515_schema_v2` failed exactly this way on its first
   run.

So: rewrite any rebuild as `ALTER TABLE … ADD COLUMN` / `DROP COLUMN`. D1 supports those,
they touch no rows, and they cannot leave the database half-changed.

`20260801_015853_snapshot_counts_fx_observed` is what it looks like when it goes right:
three added columns and one index, generated already as pure `ALTER TABLE … ADD` with no
rewrite needed, because every new column is **nullable** and no existing column changed type
or nullability. Aim for that shape — additive, optional, therefore rebuild-free.

`20260801_123007_tenancy` is the largest rewrite so far and the shape to copy for anything
touching many tables at once. Generated, it carried three separate ways to fail:

1. **Every `ADD COLUMN` came out `integer NOT NULL REFERENCES users(id)`**, because the
   Payload `owner` field says `required: true`. SQLite cannot add a NOT NULL column with no
   default to a table that already holds rows, so all nine would have failed on the first
   statement. They ship nullable, and `required` is enforced by Payload on every write.
2. **No backfill at all.** Nine `UPDATE`s were added by hand, assigning every pre-existing
   row to the owner, and the version tables take their owner from their parent document.
3. **The generated `down` rebuilt eight tables** behind `PRAGMA foreign_keys=OFF` — the
   exact shape this section forbids. It was rewritten to `DROP INDEX` +
   `ALTER TABLE … DROP COLUMN`, which also makes a local `down`/`up` cycle worth running.

Two more things it demonstrates. `migrate:create` **prompts** when a table appears and
another disappears in the same diff ("Is `user_settings` created or renamed from another
table?"); drizzle-kit reads those prompts off a raw-mode stdin, so a piped answer is
ignored and the command hangs forever with the prompt buffered out of sight. And the
statements are ordered so that **every prefix leaves a working database** — create and seed
the new table, then add columns, then backfill, then reindex — because D1 gives a migration
no transaction and a failure halfway has to be survivable on its own.

`20260801_075220_auth_approval_gate` is what it looks like when it goes wrong and gets
fixed. Changing `users.role`'s `defaultValue` from `owner` to `member` is a column-default
change, so drizzle generated a full `users` rebuild carrying **both** failures above at
once: the `INSERT … SELECT` read `status`, `_verified` and `_verificationtoken` from a table
that did not have them yet (every existing user would have been stamped with the literal
string `'status'`), and the `DROP TABLE users` in the middle runs against live foreign keys
from `users_sessions`, `payload_locked_documents_rels` and `payload_preferences_rels`. It
was rewritten by hand to three `ALTER TABLE … ADD COLUMN`, one `UPDATE` backfill and one
`CREATE INDEX`. The DDL default on `users.role` is therefore still `'owner'` while the
committed snapshot and Payload both say `'member'` — unreachable divergence, because
Payload resolves `defaultValue` in its own `beforeValidate` pass and always sends `role` in
the INSERT, so SQLite's default never fires.

### When a rebuild is unavoidable, order it so no single statement violates a key

`ALTER TABLE` cannot drop `NOT NULL` in SQLite, so a column that has to become optional
leaves no choice but a rebuild. That is not a reason to keep the wrong schema — it is a
reason to order the rebuild by hand. `20260804_082151_holding_account_optional`, which made
`holdings.account_id` and `_holdings_v.version_account_id` nullable, is the worked example.

Two facts about how migrations actually reach D1 set the constraints, and both were checked
against the installed packages rather than assumed:

- **Every `db.run()` is its own statement, in its own implicit transaction.**
  `deploy:database` runs `payload migrate` with `CLOUDFLARE_ENV=remote`, which resolves the
  D1 binding through `getPlatformProxy({ remoteBindings: true })`; the adapter is built with
  no `transactionOptions`, so Payload falls back to `defaultBeginTransaction`, which returns
  `null` — `@payloadcms/drizzle`'s runner therefore hands the migration the plain drizzle
  handle. Nothing is batched.
- **Which means `PRAGMA defer_foreign_keys` buys nothing here.** D1 honours it *within a
  batch*, and there is no batch. `PRAGMA foreign_keys=OFF` is not supported at all. The
  ordering has to stand on its own.

The keys pointing at `holdings(id)` are exactly three — grep the migrations for
`REFERENCES \`holdings\``: `_holdings_v.parent_id` (SET NULL), `events.holding_id`
(SET NULL) and `payload_locked_documents_rels.holdings_id` (CASCADE). Nothing references
`_holdings_v`. The trap is that `DROP TABLE` performs an **implicit `DELETE FROM`** for
foreign-key purposes, so dropping `holdings` *fires* those actions: it would silently null
every version's parent link and every calendar entry's subject. No error, just quiet data
loss. The order that avoids it:

1. **Start at `CREATE TABLE __new_holdings` — no `DROP TABLE IF EXISTS` cleanup first.** An
   earlier draft opened with `DROP TABLE IF EXISTS` on all three scratch tables and called
   it re-run safety. It is the opposite. Between the copies and the renames those scratch
   tables hold the *only* copy of `holdings` and `_holdings_v`; a crash followed by a re-run
   would drop them as its first act and destroy the data outright. Without the cleanup, a
   re-run over a half-applied database dies at `table __new_holdings already exists` before
   touching anything — which is the correct outcome, because the recovery is a restore, not
   a retry (see *If it stops halfway* below).
2. Create `__new_holdings` and copy into it. Both statements are pure inserts against
   `accounts` and `users`, so a bad row fails here — **before anything is dropped**.
3. Create `__new__holdings_v` with its `parent_id` pointing at **`__new_holdings`**, not at
   `holdings`, and copy into it. This is the whole trick: the version table is already
   detached from the table about to be dropped.
4. Copy `events(id, holding_id)` into `__events_holding_backup`, because `events` keeps its
   `REFERENCES holdings` clause across the swap and its values will be nulled by the drop.
   This snapshot sits here, immediately after the version copy, rather than after the
   `_holdings_v` drop, purely to shorten the window in step 5.
5. `DROP TABLE _holdings_v`, then `DROP TABLE holdings`, then the two renames, back to back
   with nothing in between. **This is the hard-downtime window**: for those four statements
   one or both tables do not exist, and any request the app serves in the gap fails with
   `no such table: holdings`. It is short but it is real — run the deploy at a quiet moment
   rather than assuming the rebuild is invisible.
   Dropping `holdings` fires the three keys, and what fires is survivable: the lock rows in
   `payload_locked_documents_rels` cascade away (document locks are ephemeral by
   construction) and `events.holding_id` goes null, which step 7 undoes. `_holdings_v` is
   already gone and its replacement never pointed at `holdings`, so no version loses its
   parent.
6. The first rename is what rewrites the version table's foreign key from `__new_holdings`
   back to `holdings`: SQLite updates `REFERENCES` clauses in other tables when a table is
   renamed, which is normally a nuisance and here does the work. Recreate every index
   afterwards — `DROP TABLE` took the old ones with it, so the names are free.
7. Restore `events.holding_id` from the backup, **guarded so one bad row cannot cost every
   good one**:

   ```sql
   UPDATE events SET holding_id = (SELECT b.holding_id FROM __events_holding_backup b WHERE b.id = events.id)
   WHERE id IN (SELECT b.id FROM __events_holding_backup b WHERE EXISTS (SELECT 1 FROM holdings h WHERE h.id = b.holding_id));
   ```

   The unguarded form is a single `UPDATE` against a live foreign key: one backed-up row
   pointing at a holding that no longer exists aborts the whole statement, and *every*
   event link stays null — permanently, because the backup table is dropped two statements
   later. The `EXISTS` clause skips the unrestorable rows and leaves the rest restored.
8. Reap the lock parents orphaned by the cascade:
   `DELETE FROM payload_locked_documents WHERE id NOT IN (SELECT parent_id FROM payload_locked_documents_rels);`
   The cascade in step 5 removes the `_rels` rows but not the documents that owned them.
   Locks are ephemeral, so deleting them is free and stops orphans accumulating.
9. Drop `__events_holding_backup`.

`down` throws. `holdings.account_id` cannot be made `NOT NULL` again once a
held-directly row exists, so a rollback is not merely lossy, it is unconstructible; the
recovery path is the export, and the migration says so instead of pretending otherwise.

**Preflight, against production, before `payload migrate`.** Each of these must come back
as noted; anything else means stop and fix the data first, because the rebuild will either
abort half-applied or silently drop rows.

```sql
PRAGMA foreign_key_check;                                   -- must be empty
SELECT count(*) FROM holdings WHERE account_id NOT IN (SELECT id FROM accounts);   -- 0
SELECT count(*) FROM _holdings_v
  WHERE version_account_id IS NOT NULL
    AND version_account_id NOT IN (SELECT id FROM accounts); -- 0
SELECT name FROM sqlite_master
  WHERE name IN ('__new_holdings','__new__holdings_v','__events_holding_backup'); -- empty
```

The last one matters most: a leftover scratch table means an earlier attempt died in the
middle and the database has not been restored yet.

**If it stops halfway, restore — never re-run.** `deploy:database` takes a pre-migration
backup before it applies anything; that export is the recovery, and the Time Travel window
above is the fallback. Re-running a half-applied rebuild is not recovery: at best it dies
at `table … already exists`, and every variant that "cleans up" first deletes the only
surviving copy of the rows. Restore, verify the preflight comes back clean, then apply once
more from the top.

Verify locally with representative rows in `holdings`, `_holdings_v`, `events` and
`payload_locked_documents_rels`, then `PRAGMA foreign_key_check` on the result and count
what survived. A clean `foreign_key_check` on an empty child table proves nothing. Compare
`pragma table_info` and `pragma foreign_key_list` for both rebuilt tables against a database
built by replaying the previous migrations: the only cells that may differ are
`holdings.account_id` and `_holdings_v.version_account_id` going `notnull=1` → `notnull=0`.
In particular `owner_id`, `kind`, `version_owner_id` and `version_kind` are **nullable** in
the live DDL — Payload enforces them, SQLite does not (see *`push` must stay off* below) —
and the rebuild has to keep them that way. Writing them `NOT NULL` because the committed
`.json` snapshot claims `notNull: true` would abort on legacy rows and, for `owner_id`,
would make deleting a user impossible: its key is `ON DELETE SET NULL`.

### `push` must stay off

`sqliteD1Adapter` is configured with `push: false`. Left at its dev default, the adapter
diffs the Payload config against the **live** schema on every `next dev` boot and rebuilds
any table whose DDL disagrees — which is every table where this repo deliberately enforces
a constraint in Payload rather than in DDL. That is the forbidden rebuild, run
automatically, and it does not even survive its own first statement: `DROP TABLE accounts`
trips `NOT NULL constraint failed: _holdings_v.version_account_id`. Committed migrations
are the source of truth for the local schema as well as the remote one.

The cost is that a pure `NOT NULL` tightening on an existing column (`accounts.type`,
`holdings.kind`, and every `owner` column) is not applied at the SQLite level. Payload's `required` still enforces it
on every write, and `migrate:create` diffs against the committed `.json` snapshot rather
than the live schema, so nothing drifts. Prefer a Payload-level constraint over DDL whenever
one will do: `holdings.unitMultiplier`'s `min: 0.000001` bound has no DDL at all.

## Adding a ticker

There is no registry to maintain. `apps/prices` lists every open holding with
`valuation: price-feed` and every research note carrying a `quoteSymbol` on each run, and
prices the union of the symbols it finds — so adding a holding, or filling in a note's
quote symbol, is the whole procedure. A symbol that is both held and watched is fetched
once. What matters is getting the symbol right.

Symbols are in **Yahoo's dialect**. Suffix conventions:

| Exchange              | Suffix   | Example     | Status                              |
| --------------------- | -------- | ----------- | ----------------------------------- |
| US (NYSE, Nasdaq)     | none     | `AAPL`      | Verified live                       |
| Euronext Amsterdam    | `.AS`    | `ASML.AS`   | Verified live                       |
| XETRA                 | `.DE`    | `SAP.DE`    | Supported                           |
| London Stock Exchange | `.L`     | `VOD.L`     | Verified live; quotes in **GBp**, normalised to GBP on write |
| Bucharest (BVB)       | `.RO`    | `TLV.RO`    | Verified live                       |
| COMEX futures         | `=F`     | `GC=F`      | Verified live                       |
| Euronext Paris        | `.PA`    | `AIR.PA`    | Supported                           |
| Borsa Italiana        | `.MI`    | `ENI.MI`    | Supported                           |
| SIX Swiss             | `.SW`    | `NESN.SW`   | Supported                           |
| Warsaw / Stockholm / Oslo / Copenhagen / Budapest / Prague | `.WA` `.ST` `.OL` `.CO` `.BD` `.PR` | | Supported |
| Toronto / Sydney / Tokyo | `.TO` `.AX` `.T` |       | Supported                           |

"Supported" means the source chain will attempt it and the currency mapping exists.
"Verified live" means a real quote was fetched from Cloudflare's egress.

Three things to check when a new symbol does not price:

- **The bare ticker is usually wrong outside the US.** `TLV` resolves to an unrelated
  NasdaqGS ECN row with `currency: null` and no price; the parser correctly rejects it as
  `no-price`. The Bucharest listing is `TLV.RO`.
- **The currency has to be in `CURRENCY_CODES`.** A quote in a currency the vocabulary does
  not know is rejected as `unknown-currency` rather than stored under a guess. Adding one
  means editing `packages/shared/src/types.ts`, which also requires a label — the compiler
  enforces that.
- **Units.** If the feed's unit and your `quantity` disagree, set `unitMultiplier`. Gold held
  in grams against the USD-per-troy-ounce `GC=F` feed needs `0.0321507`. The formula is
  `value = price × quantity × unitMultiplier`.

Then force a run and read the summary, or check `price-fetch-log` for the symbol.

## Adding a price source

A source is one module in `packages/shared/src/quotes/` implementing three members:

```ts
interface QuoteSource {
  readonly id: PriceSource                                  // from @portfolio/shared
  readonly supports: (symbol: string) => boolean
  readonly fetchQuote: (symbol: string) => Promise<QuoteResult>
}
```

The steps:

1. **Add the id to `PRICE_SOURCES` in `packages/shared/src/types.ts`**, with a label in
   `PRICE_SOURCE_LABELS`. The label map is `Record<Union, string>`, so this fails to compile
   until both exist. `prices.source` is a select over that vocabulary; a value that is not
   in it cannot be stored.
2. **Write the module.** Split the parse from the fetch: `parseXyz(body, now)` must be a
   pure function over an already-decoded body. That is what lets the whole provider be
   tested from a captured fixture without a single network call, and every existing source
   is written that way.
3. **Never throw.** Return `quoteOk(quote)` or `quoteFailed(kind, message)`. A provider
   going down is data — it belongs in `price-fetch-log`, not in a stack trace nobody reads.
4. **Normalise the currency.** Run the quote's currency through `normalizeMinorUnits` and
   `toCurrencyCode` in `packages/shared/src/currencies.ts`. Minor units are the trap: the LSE quotes in pence
   and reports `GBp`, and storing `117.85 GBP` for a share worth £1.18 is a hundredfold error
   nothing downstream would catch. Anything outside `CURRENCY_CODES` must be rejected as
   `unknown-currency`, not guessed.
5. **Register it in `DEFAULT_SOURCE_CHAIN` in `packages/shared/src/quotes/chain.ts`**, in
   priority order. `chain.ts` filters the list by `supports(symbol)` and walks it until one answers, so the
   chain for a symbol falls out of the symbol itself.
6. **Add a fixture and a test.** Capture a real body into `test/fixtures/` and assert the
   parser against it, including at least one failure case. `test/sources.test.ts` has a
   cross-source assertion — the same `VOD.L` quote read through two parsers must agree to
   within 1% — which is the shape to copy if the new source overlaps an existing one.

The current chain:

| Symbol shape | Chain                      |
| ------------ | -------------------------- |
| `AAPL`       | yahoo → cnbc               |
| `ASML.AS`    | yahoo → cnbc               |
| `TLV.RO`     | yahoo → bvb scrape         |
| `GC=F`       | yahoo → gold-api           |

CNBC is offered only for the markets that answered when it was chosen (ADR-004): US, London,
XETRA, Amsterdam, Paris, Brussels, Lisbon, Dublin, Milan, Madrid, Swiss, Stockholm, Helsinki, Oslo,
Toronto and Sydney. To
add a market, probe a real listing from a Worker, then add its row to `CNBC_COUNTRIES` in
`packages/shared/src/quotes/cnbc.ts`.

Note that a fallback can be a *different instrument*. `gold-api` quotes spot XAU; `GC=F` is
the COMEX front-month future. Both are USD per troy ounce and they tracked ~1.4% apart on the
day this was written — the contango basis. Yahoo stays primary so the stored series does not
silently switch instrument between runs, and the substitution is visible in `prices.source`
when it happens.

## Platform limits that matter

| Limit                            | Value                    | Why it matters here                            |
| -------------------------------- | ------------------------ | ---------------------------------------------- |
| Worker bundle size               | 10 MB compressed (Paid)  | The `portfolio-cms` bundle exceeds the free-plan limit, which is why this project needs **Workers Paid**. Payload + Next is the bulk of it; watch the number after adding a Payload plugin. |
| Subrequests per invocation       | 1000 (Paid)              | Every CMS call, every quote and every FX call spends one. The latest-price and latest-FX reads are batched into one query per 50 symbols, so the read cost grows by one subrequest per 50 symbols, not one per holding. The confirmations are batched the same way: one bulk `PATCH` per 50 prices a run confirmed. The per-symbol quote fetches are irreducible. The FX stage adds a fixed handful per distinct base currency — its latest-rate read, its provider call, its writes and one confirmation `PATCH`. The gather costs three reads, plus one for each further page or each further 50 accounts. The per-account loop then adds a roughly fixed handful per active account — its snapshot upsert, its alert stage and its prune — so the ceiling is a function of accounts *and* symbols. A few hundred price-feed holdings, or a few dozen accounts, is the scale at which to re-check. |
| Cron expressions per Worker      | 5                        | `portfolio-prices` uses three: `4,19,34,49 * * * *` for the refresh, `7 3 * * *` for daily housekeeping and `11 6 * * 1` for the weekly report. `portfolio-backup` uses one (`12 3 * * *`) in its own isolate. |
| R2 single-part upload            | ~5 GiB via the binding   | The nightly dump is streamed from the signed export URL into `BACKUPS.put()` in one part. A database that outgrew this would need a multipart upload; at the current size (~75 KB) that is not close. |
| D1 queries per invocation        | 1000 (Paid)              | One request to `portfolio-cms` is one invocation. Account erasure deletes one table per statement rather than one row per Payload delete for this reason, and the erasure replay and the account-retention purge of suspended accounts each stop at ten accounts a call. |
| Service binding request timeout  | none by default          | A service binding is not a network call and will not time out on its own. Every CMS request carries `AbortSignal.timeout(5s)` and the run carries a 60-second deadline on top; a wedged CMS would otherwise hold the invocation until the platform killed it, with nothing written and nothing logged. |
| D1 bound parameters per query    | 100                      | Every `[in]` value is one parameter. `inBatches` in `packages/shared/src/inList.ts` splits every `[in]` list at 50 values; see [Every `[in]` list is split at 50](../apps/prices/README.md#every-in-list-is-split-at-50). A new `[in]` query must go through it; `apps/cms/src/inListGuard.ts` refuses a query string with more than 50 `[in]` values with a `400`. `research` is the widest table at ~41 columns, 47 in `_research_v` — inside the limit. That headroom is why `checklist`, `indicators` and the money groups are groups and `updates` is an array. **Add depth, not width.** |

## Retention

**`prices` and `fx-rates` grow without bound. Nothing prunes them.** `price-fetch-log` keeps
90 days: the nightly housekeeping before the backup deletes older rows with one statement.

**Unused accounts are deleted.** The third housekeeping chore, `account retention`, calls
`POST /api/account-retention/purge` on `portfolio-cms`. It deletes every member whose address
was never confirmed 7 days after signup, in one statement, and erases suspended members whose
`suspendedAt` is older than 12 months, at most ten a night, through the normal erasure, each
written to the erasure ledger like any other deletion. The result lands in the `portfolio-prices` log as
`account retention finished`, at error severity when any erasure failed; `remaining` above `0`
means the backlog clears over the next nights.

The compound unique indexes stop exact duplicates, and the dedupe rules — a price row only
when the quote is strictly newer, an FX row only when the provider's value date changes, a
log row only when something happened — bound the growth a great deal. A quiet weekend adds
almost nothing: a confirmation updates `checkedAt` on the stored row and adds no row. But a
busy market week over a few dozen symbols still adds thousands of rows, and `snapshots` is the
only collection with a natural ceiling (one row per day).

**`alert-events` is the one collection that prunes itself.** Each refresh deletes, per
account, the events that have been acknowledged *and* fired more than 90 days ago, up to 500
rows a run. An unacknowledged event is never pruned at any age — the dashboard inbox is the
only place it exists, and an unread notice that deletes itself is worse than no notice. The
rest of the table's growth is bounded by the cooldown on each rule rather than by a job.

There is no pruning job for `prices` and `fx-rates`. That is known future work, not an oversight.
Until it exists:

```bash
# keep an eye on the row counts
for c in prices fx-rates price-fetch-log snapshots; do
  printf '%-18s ' "$c"
  curl -sS -H "$AUTH" "$CMS/api/$c?limit=0&depth=0" \
    | python3 -c 'import sys,json; print(json.load(sys.stdin)["totalDocs"])'
done
```

When it does become a problem, `snapshots` is the long-term series a dashboard actually
reads; the raw tables behind it are what a retention job should trim. Deleting old `prices`
rows is safe for history but **not** free of consequence: the newest row per symbol is also
the fallback price when a whole source chain fails, so a prune must never remove a symbol's
most recent row.
