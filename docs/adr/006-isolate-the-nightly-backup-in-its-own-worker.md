# ADR-006 — Run the nightly backup in its own worker

**Status:** Accepted (18 Dec 2026)
**Context owners:** Kronstadtsoft

## Context

The nightly backup exports the whole D1 database through Cloudflare's REST export API, the same
endpoint `wrangler d1 export` calls. There is no Worker binding that dumps a database. That
endpoint refuses a token with D1 Read; it needs **Account → D1 → Edit**, and that permission
covers every D1 database in the Cloudflare account, not one.

The backup used to run inside `portfolio-prices`. That worker fetches and parses responses from
public market-data sources (Yahoo, CNBC, `bvb.ro`, Gold API, the FX sources) every 15 minutes. It
is the worker that handles the most untrusted input.

The backup also prunes `portfolio-erasure-ledger`, the record of deleted accounts that must
outlive every dump still holding them.

## Decision

- The backup runs in `portfolio-backup` (`apps/backup`), a worker that does nothing else: the
  nightly export to R2 bucket `portfolio-backups`, backup retention, erasure-ledger pruning, and
  its own heartbeat on `GET /watchdog`.
- `CF_ACCOUNT_ID` and `CF_API_TOKEN` (D1 Edit) are secrets of `portfolio-backup` only.
- Only `portfolio-backup` binds `portfolio-backups`. `portfolio-prices` does not bind either
  bucket the backup writes.
- An on-demand backup (`POST /backup`, used before a remote migration) needs `ADMIN_TOKEN`.

## Why

A bug in a parser that reads untrusted responses should not run next to an account-wide database
write credential. Splitting the worker removes the credential from that blast radius at the cost
of one more deploy unit.

Rejected: keeping the backup in `portfolio-prices` with a narrower token. No narrower token
reaches the export endpoint. Rejected: an in-Worker dump (`SELECT *` per table, generated
`INSERT`s) over the CMS's D1 binding. It would reimplement SQL literal escaping, and its bugs
would only show on the day of a restore.

## Consequences

- Five workers instead of four. `portfolio-backup` has its own host (`backup.portofoliu.app`),
  its own cron (`12 3 * * *`) and its own alert mail.
- `portfolio-backup` names the database it exports by id (`D1_DATABASE_ID` in
  `apps/backup/wrangler.jsonc`), not by binding. A restore into a new database must repoint that
  id as well as the CMS binding. The restore procedure in `docs/operations.md` says so.
- `portfolio-prices` still binds `portfolio-backup` to read its `/watchdog`, so `portfolio-backup`
  deploys first on a fresh account.
- Data protection: dumps stay in an EU-jurisdiction bucket, as before. Nothing in the privacy
  notice changes.
