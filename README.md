# Portofoliu

**A private net-worth and investment research ledger with an OAuth MCP server, running on 4 Cloudflare Workers.**

Track everything you own and owe in one ledger: stocks, ETFs, funds, bonds, crypto, cash, real
estate, gold and liabilities, across 14 currencies. Prices refresh every 15 minutes, net worth is
recomputed on every page load, and one snapshot per day builds your history. Next to the numbers
sits a research ledger for the reasoning behind each position: theses, buy zones, checklists and
a calendar of what to revisit.

Then connect Claude, ChatGPT or any MCP client to your own account, and ask it about your
portfolio in plain language.

> Nothing here is advice - it is a record.

- **Hosted:** <https://portofoliu.app>
- **MCP endpoint:** `https://mcp.portofoliu.app/mcp`
- **Self-host:** [five steps on your own Cloudflare account](#self-host-on-your-own-cloudflare-account)

## Why it exists

Most portfolio trackers want your broker password, sell your data or fill the page with
recommendations. Portofoliu does none of that. You type what you hold, it values it, and it keeps
an honest record of what you thought and when.

- **Your ledger, nobody else's.** Every row belongs to one tenant, enforced in the data layer.
- **No third-party analytics, no ads, no trackers.** The app sets two cookies, both its own.
- **EU data residency.** The database and file storage are pinned to Cloudflare's EU jurisdiction.
- **Your data leaves with you.** Download a full copy of your account, or delete it, at any time.
- **Honest numbers.** A holding that cannot be valued is shown with its reason, never silently
  counted as zero.

## Connect an AI assistant

The MCP server is an OAuth 2.1 provider. Your assistant never sees your password: you sign in to
Portofoliu, review the requested access scope (read-only or read-write) on the consent screen, and
approve or decline the connection.

1. Add a custom connector (or remote MCP server) in your client with the URL
   `https://mcp.portofoliu.app/mcp`.
2. Sign in to Portofoliu when the browser opens, and approve the connection.
3. Ask: *"What is my net worth in EUR, and what moved it this week?"*

It works with Claude, ChatGPT and any client that speaks MCP over Streamable HTTP with OAuth
(Dynamic Client Registration and Client ID Metadata Documents are both supported). The tools,
their limits and the consent flow are documented in [`apps/mcp/README.md`](apps/mcp/README.md).

There is also a REST API keyed per user: [`docs/api.md`](docs/api.md).

## Architecture

Four Workers, no other server.

```
                      browser                         AI assistant (MCP client)
                         |                                      |
                         | HTTPS, __Host- session cookie        | HTTPS, OAuth 2.1 bearer
                         v                                      v
               +-------------------+                  +-------------------+
               |  portfolio-web    |                  |  portfolio-mcp    |
               |  React Router v8  |                  |  MCP server and   |
               |  SSR, no database |                  |  OAuth provider   |
               +---------+---------+                  +---------+---------+
                         |                                      |
                         |        service bindings only         |
                         |    (never over the public internet)  |
                         v                                      v
               +----------------------------------------------------------+
               |                      portfolio-cms                       |
               |    Payload v3 on Next.js: the only worker with data      |
               +--------+-------------------------------------+-----------+
                        |                                     |
                   D1 (EU)                               R2 (EU)
                   the ledger                            uploads and backups
                        ^
                        | service binding
               +--------+----------+
               | portfolio-prices  |  cron every 15 minutes: quotes and FX
               | price engine      |  from public market-data sources
               +-------------------+
```

| Worker | Source | Role |
| ------ | ------ | ---- |
| `portfolio-web` | [`apps/web`](apps/web/README.md) | The app: dashboard, holdings, research, calendar, settings, OAuth consent |
| `portfolio-cms` | [`apps/cms`](apps/cms/README.md) | Payload v3 CMS. Owns D1 and R2, enforces tenancy, quotas and API keys |
| `portfolio-mcp` | [`apps/mcp`](apps/mcp/README.md) | MCP server and OAuth 2.1 provider. Owns no data; acts only as the member |
| `portfolio-prices` | [`apps/prices`](apps/prices/README.md) | Price engine: quotes, FX, daily snapshots, price alerts, daily housekeeping, weekly report |
| `portfolio-backup` | [`apps/backup`](apps/backup/README.md) | Isolated nightly D1 backup, backup retention and erasure-ledger pruning |

`packages/shared` holds the vocabularies and the valuation math every worker imports, so the
dashboard and the stored snapshot cannot disagree about what a holding is worth.

The full system reference, covering bindings, the public CMS origin, rate limits, quotas, deploy
order and secrets, is [`docs/architecture.md`](docs/architecture.md).

## Self-host on your own Cloudflare account

You need Node 22 or later, pnpm (the version is pinned in `package.json`), [Bun](https://bun.sh),
and a Cloudflare account on **Workers Paid** (the CMS bundle exceeds the free size limit) with a
zone for your domain.

**1. Clone, install, sign in.**

```bash
git clone https://github.com/kronstadtsoft/portofoliu.git && cd portofoliu
pnpm install
npx wrangler login
```

**2. Create the Cloudflare resources and the configs.** Each app ships a
`wrangler.example.jsonc` with placeholder ids and hosts. Copy it over the app's `wrangler.jsonc`
and fill in your own values.

```bash
npx wrangler d1 create portfolio-db-eu --jurisdiction eu
npx wrangler r2 bucket create portfolio-artifacts --jurisdiction eu
npx wrangler r2 bucket create portfolio-erasure-ledger --jurisdiction eu
npx wrangler r2 bucket create portfolio-ops --jurisdiction eu
npx wrangler r2 bucket create portfolio-backups --jurisdiction eu
npx wrangler kv namespace create OAUTH_KV
npx wrangler email sending enable example.com

for app in web cms mcp prices backup; do
  cp apps/$app/wrangler.example.jsonc apps/$app/wrangler.jsonc
done
```

Then set your hosts in `CMS_ORIGIN`, `WEB_ORIGIN`, `MCP_ORIGIN`, `PRICES_ORIGIN` and
`BACKUP_ORIGIN` in `packages/shared/src/types.ts`; they must match the `routes` in the configs.
Search the repo for `portofoliu.app` to catch the remaining mentions of the hosted domain
(sender addresses, the privacy page).

**3. Set the secrets.** Generate and install the worker secrets listed in
[`docs/architecture.md`](docs/architecture.md#secrets),
[`apps/prices/README.md`](apps/prices/README.md#bindings-and-secrets) and
[`apps/backup/README.md`](apps/backup/README.md#bindings-and-secrets) (including `PAYLOAD_SECRET`,
`SIGNUP_SECRET`, `MCP_FRONT_DOOR_SECRET`, `MCP_CONSENT_REQUEST_SECRET`, the Ed25519 grant
keypair, Turnstile keys, `REFRESH_TOKEN`, `ADMIN_TOKEN`, `CF_ACCOUNT_ID`, `CF_API_TOKEN` and
`ALERT_TO`). Generate `REFRESH_TOKEN` (shared between `portfolio-web` and `portfolio-prices`
for `POST /refresh` only), `ADMIN_TOKEN` (operator-only on `portfolio-backup` for `/backup` and
on `portfolio-prices` for `/report`, `/housekeeping` and detailed `/health`), and
`MCP_FRONT_DOOR_SECRET` (shared between `portfolio-cms` and `portfolio-mcp` for
`/api/api-keys/grant` only) explicitly (for example `openssl rand -hex 32`). Keep
`CF_ACCOUNT_ID` and `CF_API_TOKEN` on `portfolio-backup` only. Never commit secrets; every local
secrets file is gitignored.

**4. Bootstrap and deploy.** Because `portfolio-cms` binds `portfolio-mcp` (`GrantErasure`),
`portfolio-mcp` binds `portfolio-cms` (`CMS`), `portfolio-prices` binds `portfolio-backup`
(`BACKUP`), and `portfolio-web` binds `portfolio-prices` (`PRICES`), Cloudflare requires each
target Worker to exist before another Worker can bind it. During first-time setup use
`run deploy:worker` (which runs Wrangler directly; the top-level `pnpm run deploy` enforces a
clean `origin/main` checkout):

1. Deploy `portfolio-backup` first (so `portfolio-prices` can bind `BACKUP`):
   `pnpm --filter backup run deploy:worker`.
2. Temporarily remove the `CMS` service binding from `apps/mcp/wrangler.jsonc` and deploy a stub
   `portfolio-mcp`: `pnpm --filter mcp run deploy:worker`.
3. Restore the `CMS` service binding in `apps/mcp/wrangler.jsonc`.
4. On an empty database, run the initial schema migration directly (skipping the pre-migration
   backup call) and deploy the CMS worker:
   `NODE_ENV=production CLOUDFLARE_ENV=remote PAYLOAD_SECRET=<your PAYLOAD_SECRET> pnpm --filter cms run payload migrate`,
   then `pnpm --filter cms run ship:app`.
5. Deploy `portfolio-prices` next (so `portfolio-web` can bind it), then `portfolio-web`, then
   redeploy `portfolio-mcp` with its restored `CMS` binding:
   `pnpm --filter prices run deploy:worker`,
   `pnpm --filter web run deploy:worker`,
   `pnpm --filter mcp run deploy:worker`.

After that first bootstrap, commit your config changes and use `pnpm run deploy` on `main` for
normal updates (note: always use `pnpm --filter <app> run deploy:worker` or `run deploy`, because
bare `pnpm deploy` is a built-in pnpm command).

**5. Create the owner and seed.** `scripts/create-first-owner.ts` turns an empty database into
one with a verified owner and writes the owner's API key to `apps/cms/.admin-credentials.local`.
`scripts/seed.ts` then provisions the machine user the price engine runs as (`AGENT_API_KEY`) and
adds clearly labelled sample data for you to edit or delete.

```bash
cd apps/cms
CLOUDFLARE_ENV=remote NODE_ENV=production PAYLOAD_SECRET=<the value you installed> \
  OWNER_EMAIL=you@example.com OWNER_PASSWORD=<a long password> \
  pnpm run payload run scripts/create-first-owner.ts
cd ../..
CMS_URL=https://cms.example.com bun run scripts/seed.ts --production
```

Finally, install `AGENT_API_KEY` from `apps/cms/.admin-credentials.local` onto `portfolio-prices`
(alongside `REFRESH_TOKEN`, `ADMIN_TOKEN` and `ALERT_TO`), and verify `CF_ACCOUNT_ID`,
`CF_API_TOKEN`, `ADMIN_TOKEN` and `ALERT_TO` are installed on `portfolio-backup`, then open your
web host.

## Local development

```bash
pnpm install
pnpm dev          # every app in parallel, on local miniflare D1 and R2
```

The local secrets files and how to create them are listed in
[`CONTRIBUTING.md`](CONTRIBUTING.md#local-setup). Builds, type generation and tests need no
Cloudflare credentials.

| Command | What it does |
| ------- | ------------ |
| `pnpm dev` | Every app's dev server |
| `pnpm check` | Biome lint and format, warnings are errors |
| `pnpm typecheck` | `tsc` across every package (run `pnpm types` first) |
| `pnpm test` | Unit tests, including the price engine inside workerd |
| `pnpm test:e2e` | Playwright end-to-end suite |
| `pnpm build` | Builds every app |

## Documentation

| Document | Covers |
| -------- | ------ |
| [`docs/architecture.md`](docs/architecture.md) | The whole system: workers, bindings, rate limits, quotas, deploy order, secrets |
| [`docs/api.md`](docs/api.md) | The REST API: keys, roles, query syntax, every collection, worked examples |
| [`docs/operations.md`](docs/operations.md) | Running it: cron, diagnosis, staleness, migrations, backups, limits |
| [`docs/adr/`](docs/adr/README.md) | Architecture decision records |
| [`apps/*/README.md`](apps/) | The reasoning behind each worker |

## Contributing and security

Contributions are welcome: read [`CONTRIBUTING.md`](CONTRIBUTING.md). To report a vulnerability,
do not open an issue; follow [`SECURITY.md`](SECURITY.md).

## License

The source code is licensed under the [MIT License](LICENSE).

The MIT License covers the source code only. The **Portofoliu** and **Kronstadtsoft** names,
logos, icons and domains remain the property of Kronstadt Family Invest S.R.L.; forks and hosted
derivatives must use their own branding and make clear they are unofficial.

---

Built by [Kronstadtsoft](https://kronstadtsoft.ro).
