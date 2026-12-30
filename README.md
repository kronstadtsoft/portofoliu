# Portofoliu

**A private net-worth and investment research ledger with an OAuth MCP server, on Cloudflare Workers.**

Track what you own and owe in one ledger: stocks, ETFs, funds, bonds, crypto, cash, real estate,
gold and liabilities, in 14 currencies. Prices refresh every 15 minutes, and one snapshot a day
builds your history. Next to the numbers sits a research ledger for the reasoning behind each
position: theses, buy zones, checklists and a calendar of what to revisit.

Connect Claude, ChatGPT or any MCP client to your own ledger, and ask it what you own in plain
language.

- **Hosted:** <https://portofoliu.app>
- **Claude Connector:** <https://claude.ai/directory/connectors/portofoliu>
- **MCP endpoint:** `https://mcp.portofoliu.app/mcp`
- **Source:** MIT licensed, this repository

![The dashboard of a demo ledger: net worth, 30-day trend, allocation and multi-currency holdings](docs/images/dashboard.png)

![A research note in Portofoliu: intrinsic value margin of safety, buy zone and alert](docs/images/research.png)

## What it does, and what it does not

You type what you hold. Portofoliu values it and keeps a record of what you thought and when.
It never asks for a broker password. [Look around a sample portfolio](https://portofoliu.app/sample)
before you sign up: everything in it is invented, and nothing you change is saved.

- **Your ledger, nobody else's.** Every row belongs to one member, and the CMS enforces that on
  every read and write.
- **No third-party analytics, ads or trackers.** The app sets three cookies, all its own and all
  essential: the session, and two short-lived tokens that carry an emailed link to its form. Others appear only
  when you use what they serve: Apple or Google sign-in, two-step sign-in, hiding amounts, choosing a
  language, and the sample portfolio.
- **EU data residency** for the database, uploads and backups.
- **Your data leaves with you.** Download a full copy of your ledger, or delete your membership,
  at any time.
- **Honest numbers.** A holding that cannot be valued is shown with its reason, never counted as
  zero.

### Connect an AI assistant

The MCP server is an OAuth 2.1 provider. Your assistant never sees your password.

1. In Claude, install **Portofoliu** directly from the [Claude Connectors directory](https://claude.ai/directory/connectors/portofoliu), or in any MCP client, add a custom remote server with the URL `https://mcp.portofoliu.app/mcp`.
2. Sign in to Portofoliu when the browser opens, choose read-only or read-write access, and
   approve the connection.
3. Ask: *"What is my net worth in EUR, and which researched stocks are in their buy zone?"*

It works with any client that speaks MCP over Streamable HTTP with OAuth (Dynamic Client
Registration and Client ID Metadata Documents are both supported). The tools and the consent
flow are in [`apps/mcp/README.md`](apps/mcp/README.md). There is also a REST API with personal
keys: [`docs/api.md`](docs/api.md).

## Run it locally

You need Node 22 or later, [pnpm](https://pnpm.io) (`package.json` pins the version), [Bun](https://bun.sh)
and `openssl`. You do not need a Cloudflare account: everything runs on local miniflare.

**1. Clone and install.**

```bash
git clone https://github.com/kronstadtsoft/portofoliu.git
cd portofoliu
pnpm install
```

**2. Write the local secret files, create the database and the first owner.** Run this once, from
the repository root. It generates fresh random values; never reuse a production secret locally.

```bash
secret() { openssl rand -hex 32; }
PAYLOAD_SECRET=$(secret); SIGNUP_SECRET=$(secret)
MCP_FRONT_DOOR_SECRET=$(secret); MCP_CONSENT_REQUEST_SECRET=$(secret)
KEYS=$(bun scripts/mcp-grant-keypair.ts)
MCP_GRANT_SIGNING_KEY=$(echo "$KEYS" | grep -A1 'MCP_GRANT_SIGNING_KEY (' | tail -1)
MCP_GRANT_PUBLIC_KEY=$(echo "$KEYS" | grep -A1 'MCP_GRANT_PUBLIC_KEY (' | tail -1)
export OWNER_EMAIL=owner@local.portofoliu.app OWNER_PASSWORD=$(secret)

cat > apps/cms/.dev.vars <<EOF
PAYLOAD_SECRET=$PAYLOAD_SECRET
SIGNUP_SECRET=$SIGNUP_SECRET
MCP_FRONT_DOOR_SECRET=$MCP_FRONT_DOOR_SECRET
MCP_GRANT_PUBLIC_KEY=$MCP_GRANT_PUBLIC_KEY
EOF
cp apps/cms/.dev.vars apps/cms/.env
echo "CMS_SERVER_URL=http://localhost:3000" >> apps/cms/.env

cat > apps/web/.dev.vars <<EOF
CMS_DEV_URL=http://localhost:3000
SIGNUP_SECRET=$SIGNUP_SECRET
MCP_CONSENT_REQUEST_SECRET=$MCP_CONSENT_REQUEST_SECRET
MCP_GRANT_SIGNING_KEY=$MCP_GRANT_SIGNING_KEY
DEV_LOGIN_EMAIL=$OWNER_EMAIL
DEV_LOGIN_PASSWORD=$OWNER_PASSWORD
TURNSTILE_SITE_KEY=1x00000000000000000000AA
TURNSTILE_SECRET=1x0000000000000000000000000000000AA
EOF

cat > apps/mcp/dev/.dev.vars <<EOF
MCP_FRONT_DOOR_SECRET=$MCP_FRONT_DOOR_SECRET
MCP_CONSENT_REQUEST_SECRET=$MCP_CONSENT_REQUEST_SECRET
MCP_GRANT_PUBLIC_KEY=$MCP_GRANT_PUBLIC_KEY
EOF

pnpm --filter cms run payload migrate
pnpm --filter cms run payload run scripts/create-first-owner.ts
```

Every file it writes is gitignored. The values that must match across files match because they
come from one variable. The owner address can be any address on a real domain: the CMS refuses
reserved ones such as `example.com`, and the local stack delivers no mail. The Turnstile keys are Cloudflare's public always-pass test keys. The
owner's email, password and API key land in `apps/cms/.admin-credentials.local`.

**3. Start the CMS** (terminal 1):

```bash
pnpm --filter cms dev
```

**4. Seed a demo ledger and start the app** (terminal 2, once the CMS answers on
<http://localhost:3000>):

```bash
bun run scripts/seed.ts
pnpm --filter web dev
```

**5. Sign in.** Open <http://localhost:5173/dev-login>. That route exists only under the dev
server and signs you in as the owner from step 2. The CMS admin is at
<http://localhost:3000/admin>.

The seed writes clearly labelled example accounts, holdings, research notes and manual prices,
so the dashboard has something to show before any price refresh. To run the MCP server locally
as well, see [`apps/mcp/README.md`](apps/mcp/README.md#local-development).

### Checks

| Command | What it does |
| ------- | ------------ |
| `pnpm check` | Biome lint and format; warnings are errors. `pnpm check:fix` applies fixes |
| `pnpm typecheck` | `tsc` across every package |
| `pnpm test` | Unit tests, including the price engine inside workerd, then `bun test ./scripts` |
| `pnpm build` | Builds every app |
| `pnpm types` | Regenerates the committed Cloudflare, Payload and route types. Needs the files from step 2; run it before `pnpm build` |
| `pnpm test:e2e` | Playwright, against the local stack above |

## How it is built

Five Workers, no other server.

```
          browser                                   AI assistant (MCP client)
             |                                                |
             | HTTPS, __Host- session cookie                  | HTTPS, OAuth 2.1 bearer
             v                                                v
   +-------------------+                            +-------------------+
   |  portfolio-web    |                            |  portfolio-mcp    |
   |  React Router     |                            |  MCP server and   |
   |  SSR, no database |                            |  OAuth provider   |
   +----+---------+----+                            +---------+---------+
        |         |        service bindings only              |
        |         |    (never over the public internet)       |
        |         v                                            v
        |   +------------------------------------------------------+
        |   |                    portfolio-cms                     |
        |   |   Payload v3 on Next.js: the only worker that binds  |
        |   |   the ledger database and the uploads bucket         |
        |   +----------+------------------------------+------------+
        |              |                              |
        |          D1 (EU)                        R2 (EU)
        |          the ledger                     uploads
        |              ^
        v              | service binding
   +-------------------+---+         +---------------------------+
   |   portfolio-prices    | ------> |     portfolio-backup      |
   |   cron every 15 min:  | watchdog|  nightly D1 export to R2  |
   |   quotes, FX, alerts  |         |  (EU), retention, pruning |
   +-----------------------+         +---------------------------+
```

| Worker | Source | Role |
| ------ | ------ | ---- |
| `portfolio-web` | [`apps/web`](apps/web/README.md) | The app: dashboard, holdings, research, calendar, settings, OAuth consent |
| `portfolio-cms` | [`apps/cms`](apps/cms/README.md) | Payload v3 CMS. Owns the ledger, enforces tenancy, quotas and API keys |
| `portfolio-mcp` | [`apps/mcp`](apps/mcp/README.md) | MCP server and OAuth 2.1 provider. Owns no data; acts only as the member |
| `portfolio-prices` | [`apps/prices`](apps/prices/README.md) | Price engine: quotes, FX, daily snapshots, price alerts, housekeeping, weekly report |
| `portfolio-backup` | [`apps/backup`](apps/backup/README.md) | Nightly D1 backup, backup retention and erasure-ledger pruning |

`packages/shared` holds the vocabularies and the valuation math every worker imports, so the
dashboard and the stored snapshot cannot disagree about what a holding is worth.

The decisions behind this shape are in [`docs/adr/`](docs/adr/README.md), in particular
[ADR-007](docs/adr/007-payload-on-workers-with-d1-and-r2.md) (one worker holds the ledger) and
[ADR-006](docs/adr/006-isolate-the-nightly-backup-in-its-own-worker.md) (the backup runs
alone).

| Document | Covers |
| -------- | ------ |
| [`docs/architecture.md`](docs/architecture.md) | The whole system: workers, bindings, rate limits, quotas, deploy order, secrets |
| [`docs/api.md`](docs/api.md) | The REST API: keys, roles, query syntax, collections, examples |
| [`docs/operations.md`](docs/operations.md) | Running it: cron, diagnosis, staleness, migrations, backups and restore |
| [`docs/auth-plan.md`](docs/auth-plan.md) | Signup, verification and recovery |
| [`apps/*/README.md`](apps/) | The constraints and decisions behind each worker |

## Self-host on your own Cloudflare account

You need everything from [Run it locally](#run-it-locally), plus a Cloudflare account on
**Workers Paid** (the CMS bundle exceeds the free size limit) and a zone for your domain. The
hosted service's names, logos and domains are not part of the license; see [License](#license).

**1. Sign in to Cloudflare and create the resources.**

```bash
npx wrangler login
npx wrangler d1 create portfolio-db-eu --jurisdiction eu
npx wrangler r2 bucket create portfolio-artifacts --jurisdiction eu
npx wrangler r2 bucket create portfolio-erasure-ledger --jurisdiction eu
npx wrangler r2 bucket create portfolio-ops --jurisdiction eu
npx wrangler r2 bucket create portfolio-backups --jurisdiction eu
npx wrangler kv namespace create OAUTH_KV
npx wrangler email sending enable example.com
```

**2. Write your configs.** Each worker ships an example config with placeholder ids and
hosts (`cloudflare.example.config.ts` in `apps/web`, `wrangler.example.jsonc` in the other apps).
Copy each over its live config and fill in your own values, including `D1_DATABASE_ID` in
`apps/backup/wrangler.jsonc`.

```bash
cp apps/web/cloudflare.example.config.ts apps/web/cloudflare.config.ts
for app in cms mcp prices backup; do
  cp apps/$app/wrangler.example.jsonc apps/$app/wrangler.jsonc
done
```

Set your hosts in `CMS_ORIGIN`, `WEB_ORIGIN`, `MCP_ORIGIN`, `PRICES_ORIGIN` and `BACKUP_ORIGIN`
in `packages/shared/src/types.ts`; they must match the `routes` in the configs. Search the
repository for `portofoliu.app` to find the other mentions of the hosted domain (sender
addresses, the privacy notice, `apps/mcp/server.json`). Do not publish `server.json` under this
project's registry namespace.

**3. Install the secrets.** [`docs/architecture.md#secrets`](docs/architecture.md#secrets) lists
every worker secret and has the one script that installs them. `AGENT_API_KEY` comes in step 5.

**4. Deploy for the first time.** Cloudflare refuses a service binding to a worker that does not
exist yet. `portfolio-cms` and `portfolio-mcp` bind each other, `portfolio-prices` binds
`portfolio-backup`, and `portfolio-web` binds `portfolio-prices`. So the first deploy goes in
this order, with each app's `deploy:worker` script:

1. `pnpm --filter backup run deploy:worker`
2. Remove the `CMS` service binding from `apps/mcp/wrangler.jsonc`, run
   `pnpm --filter mcp run deploy:worker`, then put the binding back.
3. Apply the schema to the empty database and deploy the CMS:
   `NODE_ENV=production CLOUDFLARE_ENV=remote PAYLOAD_SECRET=<your PAYLOAD_SECRET> pnpm --filter cms run payload migrate`,
   then `pnpm --filter cms run ship:app`.
4. `pnpm --filter prices run deploy:worker`, then `pnpm --filter web run deploy:worker`, then
   `pnpm --filter mcp run deploy:worker` again, now with its `CMS` binding.

**5. Create the owner and the price engine's user.**

```bash
cd apps/cms
CLOUDFLARE_ENV=remote NODE_ENV=production PAYLOAD_SECRET=<your PAYLOAD_SECRET> \
  OWNER_EMAIL=<your address> OWNER_PASSWORD=<a long password> \
  pnpm run payload run scripts/create-first-owner.ts
cd ../..
CMS_URL=https://cms.example.com bun run scripts/seed.ts --production
```

The seed creates the machine user the price engine runs as and writes its key as
`AGENT_API_KEY` into `apps/cms/.admin-credentials.local`. It also adds the demo ledger to the
owner; delete it in the app if you do not want it. Install `AGENT_API_KEY` on
`portfolio-prices` as the end of [`docs/architecture.md#secrets`](docs/architecture.md#secrets)
shows, then open your web host.

**Later deploys.** Commit your config changes and run `pnpm run deploy` from a clean checkout of
your `main`. It checks the tree, then deploys every worker in the order the root `package.json`
encodes, with the CMS migrations in between. Use `pnpm run deploy`, not `pnpm deploy`, which is
a different, built-in pnpm command. Backups, restore and migration rules are in
[`docs/operations.md`](docs/operations.md).

## Contributing

Bug reports, fixes and documentation are welcome. Read [`CONTRIBUTING.md`](CONTRIBUTING.md)
first, and follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Reporting a vulnerability

Do not open a public issue. Report it privately as [`SECURITY.md`](SECURITY.md) describes.

## License

The source code is licensed under the [MIT License](LICENSE).

The license covers the source code only. The **Portofoliu** and **Kronstadtsoft** names, logos,
icons and domains remain the property of Kronstadt Family Invest S.R.L. Forks and hosted copies
must use their own branding and make clear they are unofficial.

---

Built by [Kronstadtsoft](https://kronstadtsoft.ro).
