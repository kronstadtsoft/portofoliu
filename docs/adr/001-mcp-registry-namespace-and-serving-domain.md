# ADR-001 — Publish the MCP server as `ro.kronstadtsoft/patrimoniu`, served from `mcp.kronstadtsoft.ro`

**Status:** Superseded by [ADR-002](002-mcp-registry-namespace-on-the-product-domain.md) (12 Aug 2026)
**Context owners:** Alexandru Adam

## Context

`apps/mcp` is ready to be listed in the official MCP Registry. Listing requires a name, and in
that registry a name is not a label — it is an authenticated claim. The namespace half of
`<namespace>/<name>` is the part the registry proves you own, and how you prove it decides what
the namespace may be:

- **GitHub authentication** grants `io.github.<user>/*` or `io.github.<org>/*`. Organisation
  namespaces require you to be an **Owner** of the org, not merely a member.
- **Domain authentication** (DNS or HTTP) grants the reverse-DNS form of a domain you control.
  Proving `kronstadtsoft.ro` grants publish on `ro.kronstadtsoft/*` **and** `ro.kronstadtsoft.*`,
  because the handler passes `allowSubdomains = true` and `BuildPermissions` emits both patterns
  (`internal/api/handlers/v0/auth/{dns,common}.go`, read 12 Aug 2026).

Two facts about the registry are worth writing down because they are easy to assume wrongly.

**The TXT record goes on the apex, not under a selector.** MCP DNS auth follows SPF-style
placement, not DKIM-style. The registry's own handler keeps a list of the selectors people
reach for by instinct — `_mcp-auth`, `_mcp-registry` — and probes them purely so it can return
a better error than "signature invalid". A record parked under a selector is simply not seen.

**The registry authenticates the namespace, not the `remotes` URL.** We looked for a validator
tying a remote's host to the namespace domain and did not find one: `validators.go` checks URL
shape and rejects localhost, and `registry_service.go` only rejects a remote URL already claimed
by another server. So a listing named `ro.kronstadtsoft/patrimoniu` pointing at a host on some
unrelated domain would, as the code stands today, publish. That makes host alignment a choice we
are making rather than a rule being imposed on us — and the reason to make it is that a namespace
and an endpoint that disagree are exactly the shape of a hijacked listing. A reviewer, an
aggregator, or a future tightening of the registry's own rules should all find them agreeing.

The decision is not free of history. `apps/mcp` already serves from `mcp.patrimoniu.app`, and
that host is load-bearing in more than a route: `MCP_ORIGIN` in `packages/shared/src/types.ts`
pins the RFC 8707 resource audience to `https://mcp.patrimoniu.app/mcp`, and the OAuth issuer in
the authorization-server metadata is derived from the host a request arrives on. Both domains —
`kronstadtsoft.ro` and `patrimoniu.app` — are already on the same Cloudflare account, so either
is available as a Workers Custom Domain today.

## Decision

The MCP server is published to the official MCP Registry as **`ro.kronstadtsoft/patrimoniu`**,
and is served from **`mcp.kronstadtsoft.ro`**.

Ownership of the namespace is proven by DNS authentication against `kronstadtsoft.ro`, with this
TXT record at the **apex** of the zone:

```
kronstadtsoft.ro.  IN  TXT  "v=MCPv1; k=ed25519; p=<base64 Ed25519 public key>"
```

The name is `kronstadtsoft.ro` itself — no `_mcp-auth`, no `_mcp-registry`, no other selector.
`p=` carries the base64 of the raw 32-byte Ed25519 public key (the tail of the DER encoding), and
the private half never enters the repository. ECDSA P-384 is an accepted alternative with
`k=ecdsap384`; we use Ed25519. Generating the key on macOS needs OpenSSL 3 explicitly, because
the system LibreSSL has no Ed25519 in `genpkey`.

No `server.json` exists in this repository yet — writing and publishing it is KFI-67. When it is
written, its `remotes` entry will point at `https://mcp.kronstadtsoft.ro/mcp`, on the proven
domain; this ADR fixes that host so the publishing work has nothing left to decide.

## Why

**Against `io.github.kronstadtsoft/patrimoniu`.** It is the cheapest option — GitHub OAuth, no DNS
record, and no constraint on where the server is served from. It is rejected because the namespace
is the first thing a person evaluating the listing reads, and `io.github.*` reads as a side
project. We are asking people to connect an assistant to their own financial ledger; the namespace
should say a company stands behind it. This one also carries a governance condition that is easy
to trip over later: publishing under the org namespace requires org **Owner** rights and a token
with `read:org`, and a token lacking it degrades silently to the personal namespace.

**Against `ro.patrimoniu/...` on a product domain.** Cleaner product branding, but it credits no
company, and `patrimoniu.ro` is a domain we would have to acquire and then keep renewed forever —
a namespace whose proof lapses is a namespace someone else can claim. Note that the closest
already-owned variant is not `ro.patrimoniu` but `app.patrimoniu`, the reverse-DNS form of
`patrimoniu.app`; that would have cost no code change at all (see Consequences). It loses for the
same reason as the branding argument in reverse: the product domain is the newer, narrower asset,
and the registry identity should hang off the company that will still exist if the product is
renamed.

**For `ro.kronstadtsoft/patrimoniu`.** The proof is a DNS record on the company's own long-held
domain, which is the strongest ownership signal the registry offers and the one least likely to
lapse. The listing credits Kronstadtsoft, which is accurate — the company operates the service.
The subdomain grant means this one apex record also covers any future server we publish under
`ro.kronstadtsoft.*`, so the second product costs no new proof. And serving from
`mcp.kronstadtsoft.ro` puts the endpoint inside the namespace it claims, which is the property we
want a sceptical reader to be able to check in one glance.

## Consequences

**The serving host moves, and the move is not cosmetic.** `mcp.patrimoniu.app` becomes
`mcp.kronstadtsoft.ro` in `MCP_ORIGIN`, in the `apps/mcp` route, and in the prose across
`apps/mcp`, `apps/cms` and `apps/web`. Two things break for anyone already connected: the OAuth
issuer changes, and the RFC 8707 audience pinned in `provider.ts` changes with it, so every
existing grant, registered client and refresh token in `OAUTH_KV` is invalid against the new host.
Members reconnect their clients once. This is acceptable only because the product is pre-launch
and the connected population is us; the same change after launch would need a migration, and this
ADR should be read as spending that budget now precisely so it is not owed later.

**The old host must be decommissioned by hand, and no redirect replaces it.** A dangling
`mcp.patrimoniu.app` that answers OAuth metadata would advertise a second issuer for the same
server, which is the exact failure `workers_dev: false` exists to prevent — and worse here,
because the issuer follows the request host while the RFC 8707 `resource` stays pinned to
`MCP_ORIGIN`, so the old host would serve a metadata pair that contradicts itself while minting
against the same `OAUTH_KV`. Deleting the route from `wrangler.jsonc` does **not** achieve this:
a Workers Custom Domain is an account-level object that outlives the config entry. The route is
removed, the Custom Domain object is explicitly deleted, and the result is verified against the
dead host — the step-by-step is in
[docs/operations.md](../operations.md), and it belongs in the same maintenance window as the
first deploy to the new host.

**We lose TLD-enforced HTTPS, and have to configure it back before first deploy.** Every host
this system has had so far sits on `.app`, which is on the HSTS preload list: browsers refuse
plaintext before a request leaves the machine, so the repo has never configured an HSTS header
and the root README says so. `.ro` is **not** preloaded, and that sentence does not travel with
the host. A plaintext request to `mcp.kronstadtsoft.ro` would be answered — and this is a host
where `/authorize` and `/callback` are browser navigations and every tool call carries a Bearer
token, so the first request on a new network is exactly the one at risk. Before the first deploy
to this host, the `kronstadtsoft.ro` zone needs **Always Use HTTPS** on and an **HSTS** header
enabled under Edge Certificates. This is a prerequisite of the move, not a follow-up: without it
the migration trades a TLD-level guarantee for nothing.

**The apex TXT record is now infrastructure.** It sits on `kronstadtsoft.ro`, a zone that also
carries company mail, so whoever edits that zone has to know the record is load-bearing and not
stray verification debris. On rotation the previous record must be **removed**, not left beside
the new one — a stale MCPv1 record at the apex is tried first and fails verification. The private
key lives outside the repository.

**We accept a cost we could have avoided.** `app.patrimoniu/patrimoniu` served from the existing
`mcp.patrimoniu.app` would have satisfied the registry with zero code change and zero broken
grants. We are paying a host migration for the company-credit and longevity argument above. If
that argument is judged wrong, this is the ADR to supersede, and the cheaper option is the one to
supersede it with.

**No legal or data-protection consequence.** Publishing to the registry lists a public endpoint
and its tool surface; it exposes no ledger data and changes no processing. The Art. 30 record in
`docs/legal-copy.md` is unaffected. Row 6 of that record — the KV namespace holding OAuth grants —
already covers the store the host change invalidates.
