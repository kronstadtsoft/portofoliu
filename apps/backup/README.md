# backup (`portfolio-backup`)

The nightly D1 backup. It exports the production database (`portfolio-db-eu`) to R2
(`portfolio-backups`), applies retention, prunes settled entries from the account-erasure
ledger (`portfolio-erasure-ledger`), and publishes its own heartbeat on `GET /watchdog`. It has
no D1 binding: it reads the database only through Cloudflare's D1 REST export API.

It is a worker of its own so that `portfolio-prices`, which talks to public market-data sites,
holds neither the account-wide `CF_API_TOKEN` nor any binding to the dumps or the ledger.
[ADR-006](../../docs/adr/006-isolate-the-nightly-backup-in-its-own-worker.md) records the
decision.

URL: `https://backup.portofoliu.app` (`BACKUP_ORIGIN` in `packages/shared/src/types.ts`).

The operator's view (taking and listing a dump by hand, and the restore sequence) is in
[`docs/operations.md#backups-and-restore`](../../docs/operations.md#backups-and-restore) and
[`docs/operations.md#restore`](../../docs/operations.md#restore).

## Bindings and secrets

| Name             | Kind          | Used for |
| ---------------- | ------------- | -------- |
| `BACKUPS`        | R2 bucket     | `portfolio-backups` (EU). The SQL dumps, the heartbeat `state/last-run/backup.json`, and the alert state `state/backup-alerts.json`. |
| `ERASURE_LEDGER` | R2 bucket     | `portfolio-erasure-ledger` (EU), shared with `portfolio-cms`. This worker only prunes it. |
| `EMAIL`          | `send_email`  | Failure and recovery mail to the operator. |
| `D1_DATABASE_ID` | Var           | The database the export API dumps. |
| `ALERT_FROM`     | Var           | `alerts@portofoliu.app`. |
| `CF_ACCOUNT_ID`  | Secret        | The Cloudflare account of the export endpoint. |
| `CF_API_TOKEN`   | Secret        | An API token with **Account → D1 → Edit**, which the export endpoint requires. |
| `ADMIN_TOKEN`    | Secret        | Authorises `GET /backup` and `POST /backup` (`X-Admin-Token`). |
| `ALERT_TO`       | Secret        | The operator mailbox. |

Creating the buckets and installing the secrets:
[`docs/architecture.md#secrets`](../../docs/architecture.md#secrets). D1 Edit is account-wide,
which is why the token lives in this small worker that makes no other outbound calls.

`wrangler types` reads the empty, committed `typegen.env` and the secrets are declared by hand
in `env.d.ts`, for the same reason as in [`apps/prices`](../prices/README.md#bindings-and-secrets).

## HTTP surface

| Route          | Method | Auth            | Purpose |
| -------------- | ------ | --------------- | ------- |
| `/`, `/health` | GET    | none            | `{ service, status, time }`. |
| `/version`     | GET    | none            | `{ commit }`: the stamped `DEPLOYED_COMMIT`, or `null`. |
| `/watchdog`    | GET    | none            | Whether the last backup landed within 26 hours. `200`, or `503` when stale or unknown. Cached for 60 s. `portfolio-prices` reads it over its `BACKUP` service binding. |
| `/backup`      | GET    | `X-Admin-Token` | The dumps in `portfolio-backups`, newest first. |
| `/backup`      | POST   | `X-Admin-Token` | Take a dump and run retention now. `apps/cms/scripts/backup-database.ts` calls it before remote migrations, so the pre-migration restore point is the same artifact as a nightly one. |

## Cron schedule

`12 3 * * *` (03:12 UTC): `backupDatabase`, then the heartbeat, then the failure or recovery
mail. It runs after midnight UTC, so the dump holds a finished day's snapshots, five minutes
after `portfolio-prices`'s `7 3 * * *` housekeeping, and off the price-refresh minutes.

## How a dump is taken

**`wrangler d1 export` is a CLI; a Worker has no binding method that dumps a database.** The
alternative, walking `sqlite_master` and generating `INSERT`s, would re-implement SQL literal
escaping in code whose bugs show only on the day of a restore. The D1 REST export endpoint is
what `wrangler d1 export` itself calls, so a dump from this worker is the same artifact the CLI
produces, and one restore procedure covers both.

The endpoint polls: `POST /accounts/{account}/d1/database/{database}/export` with
`output_format: "polling"` returns a bookmark; the same call with `current_bookmark` repeats
until `result.result.signed_url` appears (every 2 s, for at most 90 polls). An export that stops
being polled cancels itself. The signed URL's body is **streamed** into `BACKUPS.put()`, never
read into memory, so the worker's memory use does not grow with the database.

Dumps are keyed `d1/portfolio-db/portfolio-db-<YYYYMMDDTHHMMSSZ>.sql`. The prefix still says
`portfolio-db` although the database is now `portfolio-db-eu`: retention scans `BACKUP_PREFIX`,
and renaming it would leave every older dump outside the pruner's reach.

**A dump that cannot be trusted is deleted and the run fails.**

- A zero-byte dump is deleted. An empty backup is worse than none, because it satisfies every
  check that counts objects.
- A truncated dump is deleted. A stream that closes early leaves a non-zero, unrestorable
  `.sql` that looks like a good one by name, size and count, and a "successful" run would clear
  the failure alert. `storeDump` compares the size R2 stored with the `Content-Length` the
  signed URL declared. When the response declares no length, there is nothing to compare: the
  dump is kept on the zero-byte check alone and a `warn` log says its size went unverified.
  Refusing every unsized response would turn a transfer-encoding change at Cloudflare into a
  nightly outage of the only off-site copy.

**A separate bucket from `portfolio-artifacts`.** That bucket holds member uploads and lives as
long as the documents that reference them. This one holds full copies of production and deletes
on a schedule. Different lifecycles behind one binding would let a pruning bug reach an upload.

## Retention

Retention is sized against **D1 Time Travel**, which already gives 30 days of point-in-time
restore at minute granularity on the paid plan. Dumps earn their keep past that edge and in the
failures Time Travel cannot survive: a dropped database, a lost account. So `retention.ts`
keeps:

- every dump for **35 days**, past Time Travel's edge so there is no seam;
- the first dump of each month for **12 months**;
- never fewer than **7** dumps, whatever their age.

The floor is the rule that matters. An age-only policy on a job that stopped for a season would
delete every copy on its first successful run back.

`expendable(backups, now)` is a pure function with an R2 wrapper, so "which files do I delete"
is tested with a table of dates rather than by watching a bucket.

## Pruning the erasure ledger

When a member erases their account, `portfolio-cms` writes an entry under `erasures/` in
`portfolio-erasure-ledger`. After a restore from an older dump or a Time Travel point, the
ledger is replayed (`portfolio-prices` asks the CMS to replay it every night) so an erased
account does not come back.

An entry is therefore needed while any copy of the database that still holds the account
exists. After retention runs, `pruneErasureLedger` deletes an entry only when it is older than
both the oldest dump still kept and the 30-day Time Travel window. With no dump kept, the Time
Travel window alone decides.

## Alerting

A failed scheduled backup writes `state/backup-alerts.json` and mails the operator, at most every
12 hours while the failure lasts. The next successful run deletes the record and sends one
recovery mail, only if a failure mail went out. Mail delivery errors are logged and never fail
the backup. A manual `POST /backup` returns its error to the caller and does not mail.

An alert cannot report a job that never ran, and a stopped backup is silent: nothing throws, and
the retention floor keeps seven dumps however old they are. That case is what the heartbeat is
for. Each successful scheduled run writes `state/last-run/backup.json`; `/watchdog` reports
`stale` after 26 hours (one missed night plus an hour), and `portfolio-prices`'s `/watchdog`
folds that into its own answer.

## Testing

```bash
pnpm --filter backup test
```

Vitest with `@cloudflare/vitest-pool-workers`, inside `workerd`, without loading
`wrangler.jsonc`. No network: the tests stub `fetch` to play the export API (polling, error
envelopes, a `403`, zero-byte, truncated and unsized bodies) and use in-memory R2 fakes
(`test/fakes/`). Retention is tested as a pure function over tables of dates, including the
floor and the monthly keeper.
