# ADR-007 — One CMS worker on Payload, D1 and R2 holds the ledger

**Status:** Accepted (18 Dec 2026)
**Context owners:** Kronstadtsoft

## Context

This decision was in force from the first public commit. It was never recorded on its own. This
ADR records it as the code has it.

Portofoliu stores personal financial records for several unrelated people. Every row belongs to
one member, and a member must never see another member's rows. The product needs an operator
admin, member authentication, per-member API keys, uploads, and a version history of each
valuation. Everything else in the system runs on Cloudflare Workers, and workers reach each
other over service bindings that do not cross the public internet.

## Decision

- `portfolio-cms` runs Payload v3 on Next.js, built for Workers with `@opennextjs/cloudflare`.
- The ledger lives in one D1 database and uploads in one R2 bucket, both created in Cloudflare's
  EU jurisdiction.
- `portfolio-cms` is the only worker that binds the ledger database and the uploads bucket. Every
  other worker reads and writes the ledger through it: `web`, `prices` and `mcp` over a service
  binding, as a member or as the price engine's machine user.
- Tenancy is enforced once, in the CMS: Payload access functions plus the owner hooks in
  `apps/cms/src/fields/owner.ts` and `apps/cms/src/access/`.

## Why

One worker holding the data gives one place to enforce tenancy, rate limits, quotas and key
scopes. A second worker with its own D1 binding would need its own copy of every one of those
rules, and the first copy it missed would be a cross-tenant leak.

Payload supplies the admin, authentication, API keys, access control and document versions that
the product would otherwise build by hand. D1 and R2 keep the data on the same platform as the
workers, reachable by binding, and can be pinned to the EU at creation.

Rejected: a database outside Cloudflare. It would need credentials on every worker and a network
path over the public internet. Rejected: giving `web` a read-only D1 binding for speed. It would
move tenancy enforcement into a second codebase.

## Consequences

- The CMS bundle exceeds the Workers Free size limit, so self-hosting needs Workers Paid.
- Payload's local API defaults to `overrideAccess: true`. Code that reads tenant data for a
  member must use the owner-scoped helpers, or it bypasses tenancy.
- D1 does not honour `PRAGMA foreign_keys=OFF`, so table rebuilds that pass locally can fail half
  applied in production. `docs/operations.md#migration-rules` sets out how to rebuild safely.
- `next dev` serves the CMS on a port, not as a worker. Local workers that bind the CMS by
  service binding need a small proxy worker (`apps/mcp/dev/cms-proxy`).
- `apps/cms` pins an older TypeScript than the rest of the repository until Next and Payload
  build cleanly on the newer one (`pnpm-workspace.yaml`).
- Data protection: the ledger and uploads stay in the EU. The OAuth grant store of
  `portfolio-mcp` (Workers KV) cannot be pinned to a region; it holds no ledger data.
