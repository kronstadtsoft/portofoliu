# ADR-005 — Rename the product to Portofoliu, served from `portofoliu.app`

**Status:** Superseded by [ADR-008](008-five-hosts-and-the-registry-listing.md) (18 Dec 2026)
**Context owners:** Alexandru Adam

## Context

The product is renamed from Patrimoniu to Portofoliu. The name is the domain:
[ADR-002](002-mcp-registry-namespace-on-the-product-domain.md) put the app on `patrimoniu.app`,
`cms.patrimoniu.app` and `mcp.patrimoniu.app`, and derived the MCP Registry namespace
`app.patrimoniu/patrimoniu` from that zone. ADR-002 named a rename as the trigger to supersede it.

The product is pre-launch, and `CLAUDE.md` rules out compatibility paths. Nothing has been
published to the MCP Registry yet (KFI-67 has no `server.json`), so the namespace has no
listing to move.

## Decision

- The product name is **Portofoliu** in every screen, page title, e-mail, legal notice and MCP
  server text.
- The hosts are `portofoliu.app` (web), `cms.portofoliu.app` (cms) and `mcp.portofoliu.app`
  (mcp). Mail goes out from `no-reply@portofoliu.app` and `alerts@portofoliu.app`, and the
  privacy contact is `privacy@portofoliu.app`.
- The MCP server is named `portofoliu` and is published to the MCP Registry as
  **`app.portofoliu/portofoliu`**, proven by the same apex TXT record as before, now on
  `portofoliu.app`.
- The cut is clean. The code names no `patrimoniu.app` host, and no worker answers on one.
- The internal identifiers stay: the `portfolio-*` worker, D1, R2 and package names, the
  `pat-` class prefix of the admin styles, and the `pat_` marker on personal API keys.

## Why

ADR-002's reasoning holds unchanged on the new zone. The namespace is the identity the member
recognises, the endpoint sits inside the namespace it claims, and `.app` keeps the TLD-level
HSTS guarantee for all three hosts.

**Against redirecting the old hosts from the code.** A worker route or a second origin on
`patrimoniu.app` would be a second entrance. The `__Host-` session cookie and the OAuth issuer
both rest on there being exactly one per worker.

**Against renaming the internal identifiers.** A new D1 or R2 name means a new resource and a
data copy, for a name no member sees. The `pat_` marker is part of every key minted so far, and
the strict bearer parse would refuse them all if it changed.

## Consequences

**Every session and every MCP connection ends at cutover.** The session cookie is host-locked
to the web host, and the OAuth issuer and RFC 8707 audience move with `MCP_ORIGIN`. Members sign
in again and reconnect their assistants. This is the hazard ADR-001 described, two issuers
against one `OAUTH_KV`, avoided by removing the old hosts rather than running both.

**The zone is set up again before the first deploy.** Email Sending (DKIM, DMARC), Email
Routing for `privacy@`, the Turnstile widget's hostname, and the registry TXT record all belong
to the zone, not to the repository. Deliverability is checked end to end again on the new zone.

**External deployment tracking.** Any external monitoring or release tooling that references the
previous product key is updated outside this repository.

**Data protection.** The controller, purposes and processors do not change. The privacy notice
and the Art. 30 record in `docs/legal-copy.md` change only the product name and the contact
address. The contact address must receive mail before the new notice is published.
