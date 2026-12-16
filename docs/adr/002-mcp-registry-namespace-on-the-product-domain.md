# ADR-002 — Publish the MCP server as `app.patrimoniu/patrimoniu`, served from `mcp.patrimoniu.app`

**Status:** Superseded by [ADR-005](005-rename-to-portofoliu.md) (3 Dec 2026)
**Context owners:** Alexandru Adam

## Context

[ADR-001](001-mcp-registry-namespace-and-serving-domain.md) chose `ro.kronstadtsoft/patrimoniu`
served from `mcp.kronstadtsoft.ro`, and the change landed in the repository the same day. Nothing
has been deployed since: `mcp.patrimoniu.app` is still the host answering in production, no Custom
Domain was created on `kronstadtsoft.ro`, no OAuth grant was invalidated, and the apex TXT record
was never published. The migration ADR-001 authorised exists only as text in `main`.

That is the whole of what is new. The registry facts ADR-001 established are unchanged and are not
restated here — read them there:

- Domain authentication grants the reverse-DNS form of the proven domain, **and** its subdomain
  patterns, because the handler passes `allowSubdomains = true`.
- The proof record goes at the **apex**, SPF-style. `_mcp-auth` and `_mcp-registry` are probed only
  so the registry can return a better error; a record under a selector is not seen.
- The registry authenticates the **namespace**, not the `remotes` URL. Host alignment is a choice
  we make, not a rule imposed on us — a namespace and an endpoint that disagree are the shape of a
  hijacked listing.

What has changed is the operator's weighting of the one argument ADR-001 turned on. ADR-001 rejected
the product-domain option because "the registry identity should hang off the company that will still
exist if the product is renamed". Reviewing that in the days after, the operator judges the opposite:
the thing a member is connecting their assistant to is Patrimoniu, the domain they typed to sign up
is `patrimoniu.app`, and a listing whose namespace names a company they have never heard of is a
worse identity signal than one that names the product in front of them. Company credit belongs in the
listing's metadata, not in the namespace.

`patrimoniu.app` is an owned, renewed, in-use domain on the same Cloudflare account, so the
reverse-DNS form `app.patrimoniu` is available for proof today — this is the `app.patrimoniu` variant
ADR-001 itself named as the closest already-owned alternative, not the `ro.patrimoniu` one that would
have needed a new domain acquired and kept renewed forever.

## Decision

The MCP server is published to the official MCP Registry as **`app.patrimoniu/patrimoniu`**, and
continues to be served from **`https://mcp.patrimoniu.app`**.

Ownership of the namespace is proven by DNS authentication against `patrimoniu.app`, with this TXT
record at the **apex** of that zone:

```
patrimoniu.app.  IN  TXT  "v=MCPv1; k=ed25519; p=<base64 Ed25519 public key>"
```

The name is `patrimoniu.app` itself — no `_mcp-auth`, no `_mcp-registry`, no other selector, for the
reason ADR-001 documented. `p=` carries the base64 of the raw 32-byte Ed25519 public key (the tail of
the DER encoding), and the private half never enters the repository. ECDSA P-384 is an accepted
alternative with `k=ecdsap384`; we use Ed25519. Generating the key on macOS needs OpenSSL 3
explicitly, because the system LibreSSL has no Ed25519 in `genpkey`.

ADR-001 is superseded. `MCP_ORIGIN`, the `apps/mcp` route and every line of prose that named
`mcp.kronstadtsoft.ro` return to `mcp.patrimoniu.app`, and the decommissioning runbook ADR-001 added
to `docs/operations.md` is deleted rather than reversed — there is no host to decommission on either
side.

`server.json` is still KFI-67 and still does not exist here. When it is written, its `remotes` entry
is `https://mcp.patrimoniu.app/mcp`.

## Why

**For `app.patrimoniu/patrimoniu`.** It is the identity the member already recognises. The proof is a
DNS record on the domain the product is *named after* and reachable at, which is the same strength of
ownership signal ADR-001 valued — a registry namespace proven by DNS is proven by DNS whichever zone
it is — with the reader-facing advantage that the namespace, the endpoint and the sign-up address are
one string. Serving from `mcp.patrimoniu.app` puts the endpoint inside the namespace it claims, the
property ADR-001 wanted and the reason it moved the host in the first place; here it is satisfied by
the host that was already there. The subdomain grant applies unchanged: this one apex record also
covers any future server published under `app.patrimoniu.*`, so a second product costs no new proof.

**Against keeping ADR-001.** Its case rested on company credit and on `kronstadtsoft.ro` being the
longer-held asset. Neither is worth a host migration to the operator now. The renewal-lapse risk it
worried about applies to a domain we would have to acquire, not to the one the product runs on: if
`patrimoniu.app` lapses, the namespace is the least of what is lost. And ADR-001 explicitly wrote
down the exit — "if that argument is judged wrong, this is the ADR to supersede, and the cheaper
option is the one to supersede it with". This is that.

**Against `io.github.kronstadtsoft/patrimoniu`.** Rejected in ADR-001 and rejected again for the same
reasons: it reads as a side project, and org-namespace publishing needs Owner rights and a `read:org`
token, degrading silently to the personal namespace without them.

**Timing is most of the argument's strength.** ADR-001 chose to spend a migration budget — broken
grants, a reconnect for every member, a Custom Domain to delete by hand — on the grounds that
pre-launch is when that is cheap. It was never actually spent: nothing deployed between #88 and this
decision. Reversing now costs the diff and nothing else, which is a materially different trade from
the one it would be a week after the first deploy to the new host. Deciding late enough to have
changed our minds and early enough that it is free is the good case, not an embarrassment.

## Consequences

**Production does not move, because it never moved.** `MCP_ORIGIN` returns to
`https://mcp.patrimoniu.app`, the route in `apps/mcp/wrangler.jsonc` returns to
`mcp.patrimoniu.app`, and the OAuth issuer and RFC 8707 audience go back to the values the live
worker is already serving. No grant, registered client or refresh token in `OAUTH_KV` is invalidated,
and nobody reconnects a client. The migration ADR-001 budgeted for is cancelled, not performed and
undone.

**Nothing is decommissioned.** `mcp.kronstadtsoft.ro` was never created as a Custom Domain, so the
runbook ADR-001 added to `docs/operations.md` is removed outright. The hazard it described — two live
issuers minting against one `OAUTH_KV` — is real and worth remembering if a host ever does move; it
stays readable in ADR-001, which is the record of a decision, not a set of pending instructions.

**The `.app` HSTS reasoning holds for all three hosts again.** `patrimoniu.app`, `cms.patrimoniu.app`
and `mcp.patrimoniu.app` are all on the preload list, so browsers refuse plaintext before a request
leaves the machine. The root README's sentence that no HSTS header is configured *because the TLD
provides it* is true again, and the `.ro` zone prerequisite ADR-001 created — Always Use HTTPS plus
an HSTS header on `kronstadtsoft.ro` before first deploy — is dropped with the host it guarded. This
is a real saving: a TLD-level guarantee needs nobody to remember it, and a zone setting does.

**One zone, one worry.** The apex TXT record is load-bearing infrastructure on `patrimoniu.app`, the
zone that already carries the app, the CMS and outbound mail. Whoever edits it has to know the MCPv1
record is not stray verification debris. On rotation the previous record must be **removed**, not
left beside the new one — a stale MCPv1 record at the apex is tried first and fails verification. The
private key lives outside the repository. This is the same care ADR-001 asked for, now on one zone
instead of two.

**The company is credited in metadata, not in the namespace.** Whoever writes `server.json` under
KFI-67 should carry Kronstadtsoft in the listing's description and repository fields. That was the
one thing ADR-001's namespace bought, and it should not simply be dropped.

**No legal or data-protection consequence.** Publishing to the registry lists a public endpoint and
its tool surface; it exposes no ledger data and changes no processing. The Art. 30 record in
`docs/legal-copy.md` is unaffected — and unlike under ADR-001, the KV store of OAuth grants in row 6
is not even invalidated.

**The trigger to revisit.** If the product is renamed or moved off `patrimoniu.app`, the namespace
travels with the domain and this ADR is the one to supersede. That is a rename-sized event, not a
routine one, and the registry allows a listing to be republished under a new name.
