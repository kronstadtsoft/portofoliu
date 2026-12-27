# Security policy

Portofoliu holds people's financial records. Please report a security problem privately, and
give us the chance to fix it before anyone else hears of it.

## Reporting a vulnerability

Do **not** open a public issue, discussion or pull request for a security problem.

Use GitHub's private vulnerability reporting on this repository: the **Security** tab, then
**Report a vulnerability**
([direct link](https://github.com/kronstadtsoft/portofoliu/security/advisories/new)). If you
cannot use GitHub, email **contact@kronstadtsoft.ro** with the subject line
`SECURITY: portofoliu`.

Include:

- what you found and where (a URL, a file, an endpoint),
- the steps to reproduce it, and
- the impact you believe it has.

We will acknowledge your report within **3 working days**, keep you informed while we work on
it, and tell you when the fix is deployed. We are happy to credit you once it is fixed, unless
you prefer to stay anonymous.

## Testing

The best place to test is your own instance. [Run it locally](README.md#run-it-locally) in a
few minutes, with as many memberships as you like, and probe it as hard as you want.

On the hosted service at `portofoliu.app`:

- Use only your own memberships and your own data. Never access, change or delete anyone
  else's data.
- Test tenant isolation only between memberships you hold yourself, as the
  [Terms](https://portofoliu.app/terms) say. Your own instance is still the better place for it.
- No load testing, denial of service, spam or social engineering.
- Give us reasonable time to fix a problem before you disclose it.

## Supported versions

Only the current `main` branch and the hosted service are supported. Every merge to `main`
deploys to production, so a fix reaches the hosted service once it is merged. There are no
maintained release branches; a self-hosted copy gets fixes by updating to `main`.

## Security model in brief

- **Sessions.** The session cookie is `__Host-` prefixed: `Secure`, `HttpOnly`, no `Domain`,
  path `/`, bound to the one host that issued it. Each worker answers on exactly one host, and
  every worker has its `workers.dev` entrance switched off.
- **Service bindings, not URLs.** The web, MCP and price workers reach the CMS over Cloudflare
  service bindings, which never cross the public internet. Only the CMS binds the ledger
  database and the uploads bucket.
- **Tenancy in the data layer.** Every row is owned by one member, and the CMS enforces the
  owner filter on every read and write, whichever surface the request came from.
- **OAuth 2.1 for MCP.** The MCP server is its own OAuth provider: PKCE with `S256` only,
  short-lived single-use consent grants signed with an Ed25519 key that only the web worker
  holds, and a pinned RFC 8707 audience. The assistant never sees the member's password, and
  revoking access or deleting the membership removes its grants.
- **Personal API keys** are scoped (`read` or `read-write`), rate limited per key and metered per
  day.
- **Rate limits** on every anonymous authentication endpoint, and Cloudflare Turnstile on
  signup, password recovery, and on sign-in after repeated attempts for one address.
- **No third-party analytics**, trackers or advertising. The app sets three cookies, all its
  own and all essential. Others appear only when you use what they serve: Apple or Google sign-in,
  two-step sign-in, hiding amounts, and the sample portfolio.
- **EU data residency** for the database, uploads and backups. The one exception is the OAuth
  grant store (Workers KV), which Cloudflare cannot pin to a region. It holds no ledger data.

The known limits of these controls are written down:
[`docs/architecture.md`](docs/architecture.md#what-this-does-not-close).

## Scope

In scope: this repository, and the hosted service at `portofoliu.app`, `cms.portofoliu.app`,
`mcp.portofoliu.app`, `prices.portofoliu.app` and `backup.portofoliu.app`.

Out of scope: reports from automated scanners without a demonstrated impact, missing headers
with no exploit, social engineering, and vulnerabilities in Cloudflare or in third-party
market-data sources (report those to their owners).
