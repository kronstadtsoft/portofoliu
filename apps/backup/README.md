# backup (`portfolio-backup`)

Isolated nightly D1 backup worker. It exports `portfolio-db-eu` to R2 (`portfolio-backups`),
applies backup retention, prunes expired entries from `portfolio-erasure-ledger`, and reports
its own heartbeat on `GET /watchdog`.

It is deliberately split from `portfolio-prices` so the worker that scrapes public market-data
feeds holds neither the account-wide `CF_API_TOKEN` (D1 Edit) credential nor any binding to
`portfolio-backups` or `portfolio-erasure-ledger`.

URL: `https://backup.portofoliu.app` (`BACKUP_ORIGIN` in `packages/shared/src/types.ts`).

## Bindings and secrets

| Binding          | Kind          | Notes |
| ---------------- | ------------- | ----- |
| `BACKUPS`        | R2 bucket     | `portfolio-backups` (EU). Nightly D1 SQL dumps, `state/last-run/backup.json`, and `state/backup-alerts.json`. |
| `ERASURE_LEDGER` | R2 bucket     | `portfolio-erasure-ledger` (EU). Account erasure records pruned once older than every kept dump. |
| `EMAIL`          | `send_email`  | Cloudflare Email Sending for operator failure/recovery alerts. |
| `D1_DATABASE_ID` | Var           | Database exported by the D1 REST export API. |
| `ALERT_FROM`     | Var           | `alerts@portofoliu.app`. |
| `CF_ACCOUNT_ID`  | Worker secret | Cloudflare account ID for the D1 REST export endpoint. |
| `CF_API_TOKEN`   | Worker secret | Least-privilege Cloudflare API token scoped strictly to **Account -> D1 -> Edit**. |
| `ADMIN_TOKEN`    | Worker secret | Operator-only secret authenticating `GET /backup` and `POST /backup` (`X-Admin-Token`). |
| `ALERT_TO`       | Worker secret | Operator mailbox for backup failure/recovery notices. |

### Provisioning secrets

```bash
wrangler r2 bucket create portfolio-backups --jurisdiction eu
wrangler r2 bucket create portfolio-erasure-ledger --jurisdiction eu

wrangler secret put CF_ACCOUNT_ID --name portfolio-backup
wrangler secret put CF_API_TOKEN  --name portfolio-backup
wrangler secret put ADMIN_TOKEN   --name portfolio-backup
wrangler secret put ALERT_TO      --name portfolio-backup
```

`CF_API_TOKEN` requires **Account -> D1 -> Edit** (D1 Read returns HTTP 401/10000 on the D1
export endpoint; see `docs/operations.md#backups-and-restore`). Because D1 Edit is account-wide,
keeping it isolated inside this minimal, non-scraping worker minimizes its blast radius.

## HTTP surface

| Route           | Method | Auth                     | Purpose |
| --------------- | ------ | ------------------------ | ------- |
| `/`, `/health`  | GET    | none                     | Liveness only: `{ service, status, time }`. |
| `/version`      | GET    | none                     | `{ commit }`: stamped `DEPLOYED_COMMIT`, or `null`. |
| `/watchdog`     | GET    | none                     | Whether the nightly backup landed within 26h (`200`/`503`). Also read by `portfolio-prices` over the `BACKUP` service binding. |
| `/backup`       | GET    | `X-Admin-Token` header   | List SQL dumps in `portfolio-backups`, newest first. |
| `/backup`       | POST   | `X-Admin-Token` header   | Run a D1 export and retention pass immediately. Used by `apps/cms/scripts/backup-database.ts` before remote migrations. |

## Cron schedule

- `12 3 * * *` (03:12 UTC, five minutes after `portfolio-prices`'s `7 3 * * *` daily housekeeping):
  runs `backupDatabase`, writes `state/last-run/backup.json`, and emails on failure or recovery.
