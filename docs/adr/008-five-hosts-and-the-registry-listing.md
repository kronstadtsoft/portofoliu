# ADR-008 — Five hosts on `portofoliu.app`, and the registry listing in `server.json`

**Status:** Accepted (18 Dec 2026)
**Context owners:** Kronstadtsoft

## Context

[ADR-005](005-rename-to-portofoliu.md) renamed the product to Portofoliu and put it on three
hosts: `portofoliu.app`, `cms.portofoliu.app` and `mcp.portofoliu.app`. When it was written, no
`server.json` existed for the MCP Registry.

Two things are now different:

- `portfolio-prices` and `portfolio-backup` have their own hosts. Every public worker sets
  `workers_dev: false`, so without a custom domain these two had no address for `/health`,
  `/watchdog` and `/version`. The deploy job reads `/version` from every worker to confirm it
  serves the commit just deployed.
- `apps/mcp/server.json` describes the MCP server for the registry.

## Decision

- The product name is **Portofoliu** on every screen, page title, email, legal notice and MCP
  server text, as ADR-005 decided.
- Five hosts, each a Workers Custom Domain on the `portofoliu.app` zone and named in
  `packages/shared/src/types.ts`: `portofoliu.app` (web), `cms.portofoliu.app`,
  `mcp.portofoliu.app`, `prices.portofoliu.app` and `backup.portofoliu.app`. No worker has a
  `*.workers.dev` entrance.
- Mail goes out from `no-reply@portofoliu.app` and `alerts@portofoliu.app`. The privacy contact
  is `privacy@portofoliu.app`.
- The MCP server is described for the registry as **`app.portofoliu/portofoliu`** in
  `apps/mcp/server.json`. Its only remote is `https://mcp.portofoliu.app/mcp`. Its `title`,
  `websiteUrl`, `icons` and `version` match the `serverInfo` the worker sends, and
  `apps/mcp/test/serverJson.test.ts` holds them together.
- The internal identifiers stay as ADR-005 set them: the `portfolio-*` worker, D1, R2 and package
  names, and the `pat_` marker on personal API keys.

## Why

One host per worker keeps the `__Host-` session cookie and the OAuth issuer and audience tied to
exactly one origin each. A custom domain for `prices` and `backup` gives the external health checks and
the deploy check a stable address without reopening `workers.dev`. The registry namespace is the
reverse-DNS form of the zone the endpoint lives on, so the two can be checked against each other,
as ADR-002 reasoned.

## Consequences

- Moving any host is a change to `packages/shared/src/types.ts`, the `routes` in that worker's
  `wrangler.jsonc`, and for `mcp` the namespace, issuer and audience too. Supersede this ADR
  rather than editing a route.
- Publishing `server.json` to the registry needs the apex TXT record on `portofoliu.app`. That
  record belongs to the zone, not to this repository.
- A self-hosted copy uses its own hosts and must not publish under this namespace.
