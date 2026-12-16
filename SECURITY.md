# Security policy

Portofoliu holds people's financial records, so we take reports seriously and answer them
quickly.

## Reporting a vulnerability

Please **do not open a public issue** for a security problem.

Email **contact@kronstadtsoft.ro** with the subject line `SECURITY: portofoliu`, or use
GitHub's private vulnerability reporting on this repository (the *Security* tab, then *Report a
vulnerability*). Include:

- what you found and where (a URL, a file, an endpoint),
- the steps to reproduce it, and
- the impact you believe it has.

We will acknowledge your report within **3 working days**, keep you informed while we work on
it, and tell you when the fix is deployed. We are happy to credit you once it is fixed, unless
you prefer to stay anonymous.

Please test only against your own account or your own self-hosted instance. Do not access,
change or delete anyone else's data, do not degrade the service for others (no load or
denial-of-service testing), and give us reasonable time to fix a problem before you disclose it.

## Supported versions

| Version | Supported |
| ------- | --------- |
| `main` and the hosted service at `portofoliu.app` | Yes |
| The latest tagged release | Yes |
| Older releases | No. Upgrade to the latest release |

Production deploys from `main` on every merge, so a fix reaches the hosted service as soon as
it is merged.

## Security model in brief

- **Sessions.** The session cookie is `__Host-` prefixed: `Secure`, no `Domain`, path `/`,
  bound to the one host that issued it. Each worker answers on exactly one host, and the
  `workers.dev` entrances of the public workers are switched off.
- **Service bindings, not URLs.** The web, MCP and price workers reach the CMS over Cloudflare
  service bindings, which never cross the public internet. Only the CMS holds database and
  storage bindings.
- **Tenancy in the data layer.** Every row is owned by one tenant, and the CMS enforces the
  owner filter on every read and write, whatever surface the request came from.
- **OAuth 2.1 for MCP.** The MCP server is its own OAuth provider: PKCE with `S256` only,
  short-lived single-use consent grants signed with an Ed25519 key that only the web worker
  holds, and a pinned RFC 8707 audience. The assistant never sees the member's password, and
  revoking access or deleting the account removes its grants.
- **Personal API keys** are scoped (`read` or `write`), rate limited per key and metered per
  day.
- **Rate limits** on every anonymous authentication endpoint, and Cloudflare Turnstile on
  signup and password recovery.
- **No third-party analytics**, trackers or advertising. The app sets two cookies, both its
  own.
- **EU data residency** for the database, uploads and backups. The one exception is the
  OAuth grant store (Workers KV), which Cloudflare cannot pin to a region. It holds no ledger
  data.

The known limits of these controls are written down rather than hidden: see
[`docs/architecture.md`](docs/architecture.md#what-this-does-not-close).

## Scope

In scope: this repository and the hosted service at `portofoliu.app`, `cms.portofoliu.app` and
`mcp.portofoliu.app`.

Out of scope: reports from automated scanners without a demonstrated impact, missing headers
that have no exploit, social engineering, and vulnerabilities in Cloudflare or in third-party
market-data sources (report those to their owners).
