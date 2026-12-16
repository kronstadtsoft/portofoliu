# mcp (`portfolio-mcp`)

The MCP server, and the OAuth provider in front of it. A member points an AI assistant at
`https://mcp.portofoliu.app/mcp`, approves the connection once in their own signed-in
session on the web app, and the assistant gets a handful of tools that read — and, if they
approved that, write — **their** ledger and nobody else's.

Public entrance: <https://mcp.portofoliu.app>

> The `.ts` files in this repo carry no comments — a repo-wide hook strips them. This file
> and `wrangler.jsonc` are where the reasoning lives.

## The registry listing

This server will be published to the official MCP Registry as **`app.portofoliu/portofoliu`**
— the name is decided, the publishing itself is KFI-67 and there is no `server.json` here yet.
The namespace is the reverse-DNS form of `portofoliu.app` and is authenticated by an apex TXT
record on that zone, which is also why the host below is a decision and not merely where this
worker happened to land. The endpoint sits inside the namespace it claims, so the two can be
checked against each other at a glance; when `server.json` is written its `remotes` entry will
be `https://mcp.portofoliu.app/mcp`.

The record's exact form, the reason the apex matters, and the options rejected on the way are
in [ADR-002](../../docs/adr/002-mcp-registry-namespace-on-the-product-domain.md), and
[ADR-005](../../docs/adr/005-rename-to-portofoliu.md) carried the namespace to this zone with the rename.
The don't-delete-this note for whoever edits the zone lives in [docs/operations.md](../../docs/operations.md).

Changing this host is therefore not a routing change — it moves the namespace with it, and the
issuer and RFC 8707 audience below change too. Supersede the ADR rather than editing the route;
`test/provider.test.ts` fails if the route and `MCP_ORIGIN` stop agreeing.

## What this worker is, and what it deliberately is not

It is a **translator with a credential**. It holds no database binding, no session cookie,
no cache of anything it has read, and not one line of tenancy, scope or quota enforcement.
Every tool call becomes an ordinary HTTP request to `apps/cms` over the `CMS` service
binding, carrying `Authorization: Bearer pat_…` — the personal API key that the member's
consent minted. So every rule already written in #40 and #41 applies to this surface with
no new code: the owner filter in `access/owner.ts`, the `read`-scope write refusal, the
per-key burst limiter, the daily operation meter, the per-tenant quotas, the immediate
effect of revocation.

That is the whole design. If you find yourself adding a `d1_databases` binding here, or
re-implementing an access check "so the tools can be faster", stop — the point of the
worker is that it is not trusted, and the way it stays not-trusted is by holding nothing
but a member's own key.

Four things it is not:

- **Not a Durable Object.** `createMcpHandler` is stateless per request. There is no
  session id, no SSE resumability, no event store, no hibernating agent. A `tools/call`
  builds a server, answers, and is thrown away.
- **Not `McpAgent`.** That class is feature-frozen; the deprecation note in
  `agents/dist/agent-tool-types-BC-WFlsz.d.ts` says so in as many words: *"McpAgent is
  feature-frozen. Migrate to an SDK v2 factory with createMcpHandler from
  agents/mcp/server."* Do not reintroduce it to get sessions back.
- **Not on `@modelcontextprotocol/sdk`.** That package (1.30.0) is the legacy v1 line, kept
  alive only for `McpAgent` and `createLegacyMcpHandler`. The v2 split is
  `@modelcontextprotocol/server` + `@modelcontextprotocol/client`.
- **Not a place where money moves.** No tool places a trade, transfers anything, or reaches
  a broker. The server's own `instructions` string says so to the model, and `/` says so to
  a human who lands on the origin in a browser.

## The stack, and why

| Package | Version | Why |
| --- | --- | --- |
| `agents` | 0.20.1 | `createMcpHandler` and `getMcpAuthContext` from `agents/mcp/server` |
| `@modelcontextprotocol/server` | 2.0.0 | `McpServer`, `registerTool`, `CallToolResult`. A **peer** dep of `agents`, pinned to exactly `2.0.0` — install it explicitly or nothing resolves |
| `@cloudflare/workers-oauth-provider` | 0.10.1 | `OAuthProvider`, and the `OAuthHelpers` it injects as `env.OAUTH_PROVIDER` |
| `zod` | ^4 | tool input schemas; the SDK reads them through `zod/v4` |

`agents/mcp/server`'s `createMcpHandler` is not a re-export — it is a thin wrapper
(`createStatelessMcpHandler`) around the SDK's own `createMcpHandler`, and the wrapper is
what earns the dependency. It does three things this worker needs and the bare SDK does
not: it lifts the OAuth grant's `props` off `ctx` into an `AsyncLocalStorage` that
`getMcpAuthContext()` reads, it enforces the exact route, and it adds the CORS and
host/origin validation that a browser-hosted client needs.

The `AsyncLocalStorage` is why `nodejs_compat` is on the compatibility flags, and it is the
same mechanism `apps/cms/src/auth/personalApiKey.ts` uses to memoise a resolved key for the
life of a request — same trick, same reason: a value that belongs to *this request* and
would otherwise have to be threaded through every function that might want it.

## Bindings and secrets

| Binding | Kind | Notes |
| --- | --- | --- |
| `CMS` | Service → `portfolio-cms` | Every read and every write, over HTTP, with the member's key |
| `OAUTH_KV` | KV namespace | The provider's own store. The **name is fixed**: the library reads `env.OAUTH_KV` directly |
| `PUBLIC_REGISTER_LIMITER` | Rate limit | 5 per 60s per IP on `POST /register` |
| `PUBLIC_AUTHORIZE_LIMITER` | Rate limit | 20 per 60s per IP on `GET /authorize` |
| `OAUTH_PROVIDER` | injected, not configured | `OAuthHelpers` the provider assigns onto `env` before it calls the default handler |
| `SIGNUP_SECRET` | Worker secret | The front-door header. Sent on **exactly one** call — see below |
| `MCP_CONSENT_REQUEST_SECRET` | Worker secret | Symmetric HMAC. Seals the consent *request* token; `portfolio-web` opens it |
| `MCP_GRANT_PUBLIC_KEY` | Worker secret | The **public** half of the consent-*grant* keypair. Verifies only |

One binding points the other way: `portfolio-cms` binds **this** worker's `GrantErasure`
entrypoint — see [Erasure reaches `OAUTH_KV`](#erasure-reaches-oauth_kv).

`SIGNUP_SECRET` must hold the same value it holds on `portfolio-cms`, and
`MCP_CONSENT_REQUEST_SECRET` the same value it holds on `portfolio-web`.
`MCP_GRANT_PUBLIC_KEY` is not a shared secret in the same sense at all: it is the public
half of an Ed25519 keypair whose **private half exists only on `portfolio-web`**, and this
worker never sees that half. [`docs/architecture.md`](../../docs/architecture.md#secrets) has the one procedure that sets every worker;
installing them here alone is:

```bash
wrangler secret put SIGNUP_SECRET               --name portfolio-mcp
wrangler secret put MCP_CONSENT_REQUEST_SECRET  --name portfolio-mcp
wrangler secret put MCP_GRANT_PUBLIC_KEY        --name portfolio-mcp
```

There is deliberately no line here for `MCP_GRANT_SIGNING_KEY`, and installing it on this
worker would undo the property the next section describes.

**What makes that property hold is key possession, not the absence of code.** Be honest
about the boundary: this worker's bundle already contains the shared token-format module,
so the raw material for signing — `bodyOf`, the algorithm name, `crypto.subtle` — is right
there. What is not there is a private key. `MCP_GRANT_PUBLIC_KEY` is an SPKI public key; it
cannot be imported as PKCS#8, and no amount of code in this worker turns it into something
that signs. A `portfolio-mcp` compromised down to arbitrary code execution still cannot mint
a grant, because the secret it would need was never installed here.

The lint rule is hygiene on top of that, not the guarantee.
`@portfolio/shared/consent-signing` — the only module that exports `sealConsentGrant`, and
one the package barrel deliberately does not re-export — is a restricted import under
`apps/mcp/src/**`, so a future edit that reaches for it fails `pnpm check` and has to argue
for itself in review rather than sliding in.

`requireSecret` in `src/secrets.ts` throws naming the missing secret and the `wrangler` line
that installs it, rather than failing with a signature mismatch three steps later. That name
goes to **Workers Logs, not to the caller**: the consent handler catches everything, logs it
structured, and answers with one fixed sentence. A public endpoint that names its own
missing configuration is telling an attacker how the worker is wired.
`test/authorize.test.ts` pins the refusal from the outside — an empty
`MCP_CONSENT_REQUEST_SECRET` answers `500` whose body names none of the three.

`wrangler types` is pointed at the empty, committed `typegen.env` rather than being left to
discover `.dev.vars`, for the same reason as `apps/cms` and `apps/prices`: otherwise the
generated `worker-configuration.d.ts` embeds the local secret names and a hash of their
values, differs on every machine, and CI's `git diff --exit-code` gate can never pass. The
two secrets and `OAUTH_PROVIDER` are declared by hand in `env.d.ts`.

## HTTP surface

| Route | Method | Handled by | Purpose |
| --- | --- | --- | --- |
| `/mcp` | POST | `apiHandler` | The tools. Requires a bearer the provider minted |
| `/authorize` | GET | `defaultHandler` | Stash the auth request, redirect to the web app |
| `/callback` | GET | `defaultHandler` | Verify the approval, mint the key, complete the grant |
| `/token` | POST | the provider | Code → access + refresh token, and revocation |
| `/register` | POST | the provider | Dynamic client registration |
| `/.well-known/oauth-authorization-server` | GET | the provider | Issuer metadata, `S256` only |
| `/.well-known/oauth-protected-resource` | GET | the provider | RFC 9728, names the two scopes |
| `/` | GET | `defaultHandler` | Plain text: what this is, for a human who wandered in |
| `/version` | GET | `defaultHandler` | JSON `{ commit }`: the commit this deploy was built from, or `null` |
| anything else | — | `defaultHandler` | `404`, in plain text |

`authorizeEndpoint` is *not* intercepted by the provider — it falls through to the default
handler, which is exactly the hook the consent dance needs. `env.OAUTH_PROVIDER` is
assigned on that same path, immediately before the default handler is called, which is why
`handleAuthorize` can call `parseAuthRequest` and `lookupClient` on it.

Access tokens live an hour, refresh tokens ninety days, dynamically registered clients
ninety days, `allowPlainPKCE` is `false` (so `S256` or nothing), and
`clientIdMetadataDocumentEnabled` is on — which is what `global_fetch_strictly_public` in
`wrangler.jsonc` is for: the provider fetches a client's `client_id` URL to learn its name
and redirect URIs, and that fetch must leave the Worker as ordinary public traffic rather
than being routed back into this zone.

`clientRegistrationTTL` is set explicitly rather than left to the library, and it is set to
the *same* number as `refreshTokenTTL`. A grant's ninety days is absolute — the provider
does not extend `expiresAt` when a refresh token is exchanged — so no connection outlives
that window anyway, and a `client:<id>` entry that outlived it would be storing metadata for
a grant that can no longer authenticate anything. The value is also what row 6 of the Art. 30
record in `docs/legal-copy.md` already publishes as the retention period for client
registrations, so the two must move together. The consequence to know: a client that
registered near the start of its own ninety days and reconnects near the end can find its
registration gone before its newest grant expires. That costs one automatic re-registration
— every DCR client re-registers on `invalid_client` — and then a fresh consent, which the
member was going to give within the window regardless.

## Rate limiting the unauthenticated doors

`POST /register` and `GET /authorize` are the only two routes that write to `OAUTH_KV`
before any credential exists, and both are reachable by anyone. Neither leaks anything and
neither reaches a ledger: this is a storage-and-cost ceiling, not a tenancy control.

`src/throttle.ts` runs in front of the provider — the worker's `default` export is a wrapper
whose `fetch` consults the limiter and then delegates — and keys both buckets on
`CF-Connecting-IP`, exactly as `apps/cms/src/middleware.ts` and `apps/web`'s
`guardPublicForm` key theirs. The refusal is `429` with `Retry-After: 60`, as JSON for
`/register` because a DCR client parses it and as prose for `/authorize` because a browser
displays it.

- **5 per minute on `/register`, 20 per minute on `/authorize`.** One member connecting one
  client registers once and authorizes once. The tighter number is on registration because
  its KV entry lives ninety days where a transaction is gone in ten minutes.
- **The window is 60 seconds because the platform offers 10 or 60 and nothing else.** These
  are per-minute ceilings and are never an hourly cap; what they stop is a loop, not a
  patient adversary. The same caveat is written out in [`docs/architecture.md`](../../docs/architecture.md#what-this-does-not-close).
- **A request with no `CF-Connecting-IP` is not counted.** The edge sets that header on
  everything arriving at `mcp.portofoliu.app`, so its absence means the caller is not the
  public internet.
- **Both limiters fail open.** If the binding is missing or throws, the request proceeds —
  the same availability-over-security choice `apps/cms` made, written down rather than
  discovered. The request that went unmetered leaves an error-severity line naming the
  binding, so a limiter that is gone reads differently from one that allowed the traffic.
  This worker sets no `head_sampling_rate`, so unlike `web` and `cms` those lines are all
  ingested into Workers Logs and a query there is complete.

## The consent dance

**`__Host-payload-token` is host-locked to `portofoliu.app`.** That is not an inconvenience
to route around; it is the whole reason this dance exists. The `__Host-` prefix binds a
cookie to one host with no `Domain` attribute, so `mcp.portofoliu.app` — a different host —
can never see the member's session, whatever it does. It cannot ask "who are you?" and it
cannot be given a way to.

So consent happens where the session is, on the web app, and the two workers pass a
tamper-proof baton: `packages/shared/src/mcpGrant.ts`, a compact JSON claim set,
base64url-encoded, with an explicit `kind` field so a *request* token can never be replayed
as a *grant* token. Both tokens carry an `exp`, and both are verified **before** the body
is parsed — a signature that does not hold means the claims are never read at all.

The two legs are signed differently, and the asymmetry is the point:

- The **request** (`mcp` → `web`) is an HMAC-SHA256 under `MCP_CONSENT_REQUEST_SECRET`,
  which both workers hold. The digest is compared with `hexDigestsMatch`, in constant time,
  not `!==`.
- The **grant** (`web` → `mcp` → `cms`) is an **Ed25519 signature**. `portfolio-web` holds
  the private key, `MCP_GRANT_SIGNING_KEY`; this worker and the CMS hold only
  `MCP_GRANT_PUBLIC_KEY` and can verify but not sign. `crypto.subtle.verify` answers
  yes/no without a digest comparison to leak, so no constant-time compare is involved on
  this leg.

```
client ──▶ GET mcp.portofoliu.app/authorize?…
             parseAuthRequest + lookupClient          (unregistered client → 400)
             stash the AuthRequest in OAUTH_KV under a random 24-byte txn, 600s TTL
             seal {clientName, scope, txn}            (mcp-consent-request, 600s)
             302 ─▶ portofoliu.app/connect?ask=<sealed>

web /connect  — inside routes/authed.tsx, so requireActiveUser has already run
             openConsentRequest verifies the HMAC
             shows the client's claimed name, the scope, and the member's own address
             Approve ─▶ SIGN {scope, txn, userId}     (mcp-consent-grant, 120s, Ed25519)
             302 ─▶ mcp.portofoliu.app/callback?grant=<signed>

mcp /callback
             openConsentGrant verifies the SIGNATURE  (bad or expired → 403)
             delete the txn from OAUTH_KV             (miss → 403, "works exactly once")
             POST cms /api/api-keys/grant {grant, label} + X-Signup-Secret
                cms verifies the same signature itself and mints a pat_ key owned by userId
                ─▶ the plaintext key comes back in the service-binding response body
             completeAuthorization({ props: { key, keyId, scope } })
             302 ─▶ the client's redirect_uri
```

Three properties are worth stating on their own, because each of them is a decision that
looks arbitrary until you know what it is defending.

### The transaction entry is the replay guard, not the expiry

`/callback` deletes the `mcp-txn:` entry **before** it spends anything — before the CMS
call, before `completeAuthorization` — and treats a miss as a refusal. A sealed grant that
leaks from a browser history, a proxy log or a `Referer` header therefore buys nothing: the
second presentation finds no transaction and is turned away with *"an approval works
exactly once"*. The grant's own 120-second expiry is the second line, not the first.
`test/authorize.test.ts` pins both halves — the second call is `403`, and the CMS was called
exactly once.

### The plaintext key never enters a URL

It would have been simpler to mint the key on the web side, where the session already is,
and carry it back to `mcp.portofoliu.app` in the redirect. That puts a long-lived
credential in a query string: in the browser's history, in any intermediary's access log,
and in a `Referer` if the landing page ever loads a third-party resource. Instead the key
is minted **on the CMS side**, in response to a service-binding POST, and travels exactly
once, in a response body, between two workers on a private binding. The only thing that
crosses the browser is the sealed grant, which is single-use and 120 seconds old.

After that the key lives in the grant's `props`, which the OAuth provider stores
**encrypted** in `OAUTH_KV`, under a key wrapped with the access token itself — so reading
the namespace does not yield the key.

### The CMS re-verifies the signature rather than trusting the front door

`POST /api/api-keys/grant` checks `carriesFrontDoorSecret` first, and then opens the signed
grant with `openConsentGrant` and its own `MCP_GRANT_PUBLIC_KEY`. That looks redundant. It
is not, because the two answer different questions:

- The front-door header proves *a first-party worker is calling*.
- The sealed grant proves *a real, active member approved this connection, in a real
  session, within the last two minutes* — and names which member.

Take the second one away and a **leaked `SIGNUP_SECRET` alone** mints keys for arbitrary
accounts by posting any `userId` it likes. It costs one function call. `activeHolder` then
refuses anything that is not `status: 'active'`, and refuses the `agent` role outright.

And this worker cannot make up for it by minting its own grant, which is the claim the
asymmetry exists to make true. `portfolio-mcp` holds `MCP_GRANT_PUBLIC_KEY` and nothing
else on that leg. A public key verifies; it does not sign. So a fully compromised
`portfolio-mcp` — one that has both `SIGNUP_SECRET` and `MCP_CONSENT_REQUEST_SECRET` — can
send a member to a consent screen, and can relay whatever grant that member actually
approved, and can do nothing else: it cannot produce a grant naming a `userId` no member
approved, because it has no way to sign one. `test/noSigningCapability.test.ts` pins that
from three directions — the package barrel exports no sealing function, the environment
carries no signing key, and a grant signed with any other private key is refused at
`/callback` before KV or the CMS is touched.

Be precise about the residual, because there is one. A compromised `portfolio-mcp` still
sees every grant a member *does* approve, and still receives the `pat_` key the CMS mints
in response, for the connections that flow through it while it is compromised. What it
cannot do is reach accounts that never approved anything. It also cannot help itself to the
web app's key, because that key is never sent anywhere: it lives in one worker's secret
store and leaves it only as a 64-byte signature over a body anyone may read.

The consent *request* leg stays symmetric on purpose. Forging one produces a URL that lands
a member on `/connect`, in their own session, looking at a consent screen naming a client
and a destination host — which they must then approve by hand. It buys an attacker a
phishing page they could have built anyway, not a key; making it asymmetric would add a
second keypair to rotate and close nothing.

The label is decided twice, deliberately loosely: this worker sends `"<client name> via
MCP"`, and `connectionLabel` on the CMS side prefixes it with `MCP · ` unless it already
starts with that. That prefix is what makes `/settings` render the row as a *connection*
rather than as a hand-minted key. Neither side trusts the other's formatting.

## Tool calls deliberately withhold the front-door secret

Only `/api/api-keys/grant` carries `X-Signup-Secret`. Every tool call goes to the CMS with
the bearer key and `X-App-Surface: member`, and nothing else. `test/tools.test.ts` pins it:
*"presents the grant key and the member surface, and never the front-door secret."*

That is not squeamishness, it is a real guard staying armed. `apps/cms/src/middleware.ts`
begins:

```ts
if (await carriesFrontDoorSecret(request.headers)) {
  return NextResponse.next()
}
```

— the whole classifier is skipped the instant the header matches. Skipped with it is
`KEY_BLIND_SEGMENTS` in `src/auth/publicApi.ts`, the guard that refuses `logout` and
`refresh-token` to a `pat_` bearer. Those two endpoints consult **no** collection access
rule at all: Payload's `logout` checks that a user is attached and then writes
`sessions = []` straight through `payload.db.updateOne`. A `read` key posting
`/api/users/logout?allSessions=true` would end every browser session on the account,
including the one needed to reach the revoke screen. The middleware is the only thing that
stops it, and the front-door header turns the middleware off.

And withholding the secret costs nothing, which is the other half of the argument. The only
thing the header buys a service-binding caller is exemption from the per-IP limiter — and
`rateLimitKeyFor` already returns `null` when there is no `CF-Connecting-IP`, which a
service-binding request never has, so the limiter is a no-op for this worker either way.
Zero cost, one guard kept live. `apps/prices` withholds it for a related reason: the secret
also unlocks `users.create` and the account-recovery endpoints, and neither a cron nor an
MCP tool call has any business holding that.

## The tools

The server is built per request, and what is on it depends on the grant. `serverWithGrant`
registers the read tools when there is a grant at all, the write tools only when
`grant.scope === 'read-write'`, and **nothing** when `currentGrant()` returns `null`. So a
`read` connection does not merely get refused on a write — it never sees a write tool in
`tools/list`. The CMS refuses it anyway; this is the second layer, and it is the one that
stops a model wasting an operation discovering the first.

| Tool | Scope | CMS requests | What it answers |
| --- | --- | --- | --- |
| `portfolio_summary` | `read` | **3–5** | `grossAssets`, `totalLiabilities` and `netWorth` in the base currency, the split by holding kind, valued/unvalued counts, the `issues` present, and the move against the last valuation stored on an **earlier** day |
| `net_worth_history` | `read` | 3 | The stored daily series behind that move: one point per UTC day over a window, with `observedAt` and the count of holdings that could not be valued that day. The third request is the count that makes `excludedForCurrencyChange` window-wide rather than page-local |
| `list_accounts` | `read` | 1 | Banks, brokerages and other containers. Archived ones are excluded unless asked for |
| `list_holdings` | `read` | **2–4** | Every position with its value, native price and currency, `pricedAt`, `priceCheckedAt`, `priceSource`, `fxRate`, the `fxBasis` that factor came from, and its valuation `issues` |
| `list_fx_rates` | `read` | **2 or 4** | The stored rates behind every converted figure: the rate itself, `fetchedAt`, `checkedAt`, `ageHours` and `stale` against the account's own threshold. The default spends the `list_holdings` fan-out; `inPlayOnly: false` spends two and can come back `truncated` |
| `list_price_log` | `read` | 1 | The price refresh's own record of fetch **attempts**: `symbol`, `source`, `ok`, `message`, `at`, newest first. `ok: false` is the diagnostic case behind a `missing-price`; `symbol` follows one feed. Deployment-wide, not this account's |
| `list_research` | `read` | 1 | The research ledger: effective valuation and its basis, the buy zone and whether it has gone stale. The long prose fields are deliberately not returned |
| `list_alerts` | `read` | 2 | The price rules, plus recent alert events as a separately paged set. `eventLimit: 0` spends 1 |
| `upsert_holding` | `read-write` | 1 | Create (no `id`) or update (with one). An update touches only the fields present, `valuation` switches a position between a price feed and a hand-kept figure in that one request, and `lifecycle` marks a security suspended or delisted |
| `upsert_account` | `read-write` | 1 | Same shape. Archiving is how an account is closed, and it closes the open holdings in it — the answer says how many as `closedHoldings`. Deleting is not offered |
| `record_research_note` | `read-write` | 1 | Same shape, including scenarios and the buy zone |
| `manage_alert` | `read-write` | 1 | One rule, one subject: `researchId` **or** `holdingId`, never both |
| `delete_alert` | `read-write` | 1 | The one irreversible act on this surface. Needs `confirm: true`; the events the rule fired are kept |

**The request counts are the point of that column.** `portfolio_summary` at its widest is
five HTTP requests — settings, holdings, one batched query for the latest price of every
held symbol, one for the latest FX rate of every quote currency **in play**, and thirty days
of snapshots — and the meter counts every one of them. Two of the five are conditional and
cost nothing when there is nothing to ask: `latestPrices` short-circuits on an empty symbol
list, so an account holding nothing on a price feed does not pay for it, and `latestFxRates`
short-circuits the same way, so a portfolio already entirely in its base currency pays for
no FX read at all. `list_holdings` is the same fan-out minus the snapshots. A member on
`free` has 1,000 operations a day, and an assistant that opens every conversation with a
summary spends up to five of them before it has said anything.

**"In play" is doing real work in that sentence, and it is the reason the FX read is not a
fixed 13.** `fx-rates` rows only ever exist for currencies something is actually priced in:
`apps/prices` asks its FX provider for `currenciesInPlay` — the currencies of the held
symbols' prices, plus the currencies of the manual values, minus the base — and writes
nothing for the rest. So asking for all of `CURRENCY_CODES` names roughly eleven currencies
that have never had a row and never will, every one of which is then permanently "missing
from the page" and permanently worth a metered follow-up. That is why `readPortfolio`
sequences the price read *before* the FX read rather than running them together: the price
currencies are not known until the prices are in hand, and one extra round-trip of latency
is worth about eleven requests a call. `currenciesInPlay` lives in `packages/shared` for
exactly this reason — the prices worker and the MCP must agree on the key set, or one of
them asks for rows the other never writes.

The batched reads themselves are the shape `apps/prices/README.md` § Idempotency describes:
`where[symbol][in]` sorted `-fetchedAt` over a page of `10 × |symbols|` rows, taking the
first row per symbol. A member can hold up to 300 holdings, so `latestWithFallback` sends one such
read per 50 symbols (see
[Every `[in]` list is split at 50](../prices/README.md#every-in-list-is-split-at-50)), then
one fallback round for every symbol the pages did not answer. That page is the globally newest N rows, so a symbol's first
appearance in it is its global maximum — but a symbol that does not appear in the page **at
all** is not answered by it. That is not a dead feed; it is any symbol whose market has
closed while others keep writing rows every run, which is every US name for seventeen hours
of a weekday and every European name overnight. Left unhandled the position loses its stored
price entirely and reports `missing-price` — net worth silently shrinks and the hole
surfaces as a market movement. So `market.ts` does what `lookup.ts` does: the symbols and
quote currencies the page did not answer are queried one at a time and merged in.
`missing-price` therefore means one of two things — no stored price exists, or the follow-up
that would have found one was refused — and `lookupNote` says which. A stored row that is
merely old comes back valued with its real `pricedAt`; whether it is `stale-price` follows
`priceCheckedAt` (see [Staleness thresholds](../../docs/operations.md#staleness-thresholds)).

Neither of those says *why* no price exists, and that is the question a member actually asks.
[`list_price_log`](#list_price_log-is-the-attempt-log-not-a-price-history) is where the answer
is: the fetch that failed, and what each source said when it did.

**Two guards keep that fallback from becoming the cost model.** The first is
`totalDocs`: if the page returned every row that matched, a key absent from it provably has
no stored row, and the fan-out is skipped entirely rather than sending N requests to
discover N nothings. That is the case that would otherwise hurt most — a new account, or a
prices outage, with `list_holdings` at its ceiling of 300 — and it costs one comparison. The
second is a per-key `catch`: a follow-up that is refused degrades that one key to
`missing-price` instead of failing the whole tool call through `Promise.all`. So the common
case is one request, the truncated case is at most N+1, the empty case is one, and none of
them can lose a fallback price or turn one 429 into a dead answer.

**A refused follow-up is not a missing row, and the read path now says so.** The per-key
`catch` above is a real degradation: the key is dropped, the position values at nothing, and
`missing-price` is exactly the issue code an empty ledger produces. Left there, a `429` in
the middle of a summary is indistinguishable from a symbol nobody has ever priced — and the
advice a model should give differs completely between the two ("the price feed has never
answered for this symbol" versus "ask again in a moment"). So `latestWithFallback` returns
the keys it was refused alongside the rows it recovered, `readPortfolio` turns them into one
sentence, and `portfolio_summary` and `list_holdings` both carry it as `lookupNote`: **null**
when nothing was refused, and otherwise naming the symbols or the quote currencies whose
stored row could not be read at all. The issue code stays `missing-price`; the note is what
tells the model not to report the price as gone.

`lookupNote` was chosen over a distinct per-holding issue code deliberately. `ValuationIssue`
lives in `packages/shared` and is produced by `computeNetWorth`, which is also what
`apps/prices` and `apps/web` run — and neither of them can ever be in this state, because
they value from quotes they have just fetched. Threading a "this key was refused" set through
`NetWorthInput` to mint a code only one of three callers can emit would put an MCP transport
failure into the shared valuation model. The note is MCP-local because the condition is.

`limitArg` gives every list tool a `limit` with a stated default and a hard ceiling of 300,
and `paged()` tells the model when it did not reach the end of the ledger, in a sentence,
rather than silently truncating: *"Only the first N of M rows are here, because limit was
…"*. Nothing here pages automatically; a model asking for more is a decision the model
makes, and it costs another operation.

Every tool body goes through `answering()`, which turns a thrown `CmsError` into a
`CallToolResult` with `isError: true` and prose the model can act on: a `401` says the key
was revoked and to stop, a `403` says the connection is read-only or the row belongs
elsewhere, a `404` says check the id, a quota refusal is passed through **in the CMS's own
words**. The error is never returned as data the model might read as a result. One tool reworks
one branch of that mapping — see [A refused deletion is a
`403`](#a-refused-deletion-is-a-403-and-it-cannot-tell-you-whether-the-row-is-still-there).

That mapping reads a status, which is all the worker has, and the CMS's refusals are
deliberately uniform — so a revoked key does not always land on the `401` branch.
`GET /api/user-settings/mine` is a custom endpoint that answers `401` to an anonymous
caller, and it is the first read behind `portfolio_summary`, `list_holdings` and
`list_fx_rates`, so those three say "revoked". The plain collection routes answer `403` like
every other refusal, so
`list_accounts`, `list_research`, `list_alerts` and the writes say "read-only, or another
account's row" for the same underlying cause. Both stop the model; only the sentence is
wrong, and making it right would mean the CMS distinguishing "revoked" from "not allowed" on
the wire, which is exactly what it refuses to do for a prober.

### `delete_alert` is the only tool here that removes a row, and only alerts have earned one

Every other exit on this surface is soft, and deliberately so: a holding takes a `closedAt` and
stays for history, a research note moves to `status: passed`, an account is archived — which
takes the same door, closing every open holding in it with the archive instant and reopening
none of them on the way back. Alerts had only `active: false`, which is not the same thing — it
silences the rule and leaves it on the account, counting against the alert quota
`apps/cms/src/hooks/quota.ts` enforces. A model drives this surface, so a rule written against
the wrong holding, or with the threshold in the wrong currency, is the ordinary failure mode
rather than a rare one, and a member who asked for one alert and got three had no way to get
back to one.

An alert is also the only row here whose deletion loses nothing. It carries no history of its own:
what happened is in `alert-events`, and an event is a **snapshot sentence** written at the moment
the rule fired, not a template rendered from the rule. So the record survives the rule that made
it, which is the property the CMS already built on purpose —
`alert_events.alert_id` is `ON DELETE SET NULL` in `20260805_120000_alerts_buy_zones`, and the
`alert` field on `AlertEvents` says so in its own admin description. `cascadeAlerts` in
`apps/cms/src/hooks/cascade.ts` deletes *alerts* when their subject goes and never touches
`alert-events`; the only thing that erases events is a whole-tenant erasure through
`ERASURE_ORDER`. Deleting a holding or a research note is a different question — both are
referenced by rows that would be left describing nothing — and none of it is offered here.

Two things follow, and both are in the tool description rather than left to be inferred:

- **`confirm: true` is required, and it is checked before the CMS is called.** An unconfirmed call
  is a `BadInput` from `src/shape.ts`, so it costs no operation and writes nothing. The wording
  points at `manage_alert` with `active: false`, because "stop this firing" is what a member
  usually means and it is the reversible answer.
- **The description says the row is *gone*, not hidden.** Every other write tool here promises the
  opposite, the server `instructions` used to promise it for the whole surface, and a model
  carrying that assumption into an irreversible call is exactly the failure worth spending prose
  on. The same description says the events are kept, because that is the half a member would not
  assume: *delete the rule, keep the record that it fired.*

It sits in `src/tools/delete.ts` rather than beside the upserts in `src/tools/write.ts`, which is
partly the file-length rule and mostly that "this one is not like the others" is worth being able
to see from the module list.

The number in that description is interpolated, not typed: `MEMBER_ALERT_QUOTA` moved to
`packages/shared/src/alerts.ts` and `quota.ts` reads it for the `alerts` entry, so the sentence a
model is shown cannot drift from the ceiling the CMS enforces. It is worded as the **member**
quota because an `owner`-role account gets `OWNER_CEILING_FACTOR` times it, and a flat "the
50-alert limit" would be false for exactly the account most likely to be reading it.

No access rule changed for this. `alerts` uses `machineTenantAccess`, whose `delete` is
`writable(writeOwnRowsOrMachine)` — `writable` refuses a `read`-scope key, and a `pat_` bearer does
not reach across tenants. The tool is registered only for a `read-write` grant, so a read
connection never sees it in `tools/list` either.

#### A refused deletion is a `403`, and it cannot tell you whether the row is still there

This tool is the one place the `404` branch of `src/shape.ts` never fires, and reasoning it does is
how a model ends up deleting twice or reporting a rule as gone when it is not. Payload's
`deleteByID` looks the row up under the access result and then splits on `hasWhereAccess`: a miss
is `NotFound` only when access came back a plain boolean, and `Forbidden` whenever it came back a
`where` clause. For a `pat_` key it is always a `where` clause — `{ owner: { equals: id } }` — so
**every** miss is a `403`: an id from another tenant, an id that never existed, and an id that was
deleted a moment ago by a call whose response never arrived. `docs/api.md` already says writes
answer `403` where reads answer `404`; this is that rule reaching the one tool where the difference
changes what a caller should do next.

The generic 403 sentence in `shape.ts` ends *"Do not retry"*, which is right for an `upsert` — the
write did not happen — and wrong here, because a retry after a timeout is exactly the case that
cannot be told from a refusal. So `answering` takes an optional per-tool rewording of the `403`
branch, and `delete_alert` passes one that names all four causes, says outright that the answer is
not evidence either way, and sends the model to `list_alerts` to find out. It is the only rewording
in the file, and the CMS's own `detail` is still appended exactly as before.

### `upsert_holding` switches a position between the two valuations in one call

A holding is valued either from a price feed or from a figure the member keeps by hand, and
`valuation` says which. Moving one to the other used to be impossible from here: the schema
would not accept `manualValue: null`, so the obsolete field could not be cleared — and sending
`valuation: 'price-feed'` with a symbol was refused by the CMS *because* the manual value was
still there. Members did the only thing left and created a duplicate holding, closing the
original, which loses the account's history of the position and double-counts it for as long
as both are open. The mirror image failed the same way.

The contract is now the one the CMS enforces: **`valuation` is the discriminator, and passing
it is the switch.** `{"id": 12, "valuation": "price-feed", "symbol": "VOD.L"}` moves a
hand-valued holding onto the feed and the stale manual figure is cleared as part of that
write; `{"id": 12, "valuation": "manual", "manualValue": {"amount": 140000, "currency":
"EUR"}}` moves it back and the symbol goes with it. Nothing else about the row moves — the id,
the account, the quantity, the multiplier, the cost basis, the notes and every stored version
survive, which is the whole point of not replacing the row. An omitted field is left alone, an
explicit `null` clears one, and only a genuine contradiction is refused: a `manualValue` amount
that differs from the stored one sent with `valuation: price-feed`, or a `symbol` that differs
from the stored one sent with `valuation: manual`. A refusal happens before anything is
written, so a rejected switch — including one rejected because the new symbol is a typo no
price source recognises — leaves the holding as it was.

The clearing is done by the CMS, not here, for the reason every other rule on this collection
is: `apps/web` writes through the same API and a rule enforced in the tool layer is a rule an
agent can drive around by using the other surface. `apps/cms/README.md` § *The valuation mode
is a switch* has the mechanism, including why an omission cannot simply be read as an
intention. What this worker owns is saying so in the tool description, with one worked example
of each direction, because a model that cannot see the rule writes the duplicate instead.

### A liability is a holding, and the sign lives in `kind` rather than in the amount

`kind: 'liability'` is the one value in the enum that is not something owned. The wire
convention is one sentence and the tool description states it as such: **an agent recording a
mortgage sends a positive 60000.**

```json
{"name": "Mortgage", "kind": "liability", "valuation": "manual",
 "manualValue": {"amount": 60000, "currency": "EUR"}}
```

`portfolio_summary` then reports three figures rather than one — `grossAssets`,
`totalLiabilities` (positive), and `netWorth`, the difference — and `netWorth` is the figure
`net_worth_history` stores, so the series and the summary still agree. In `byKind`, a
liability row carries its positive balance with **`sharePct: null`**. Null and not zero:
`sharePct` on the asset rows is a share of gross assets, they sum to 100 however much is
owed, and there is no honest percentage to give a debt. A model reading `null` there has one
thing to conclude and it is the right one.

Two refusals back this up, both from the CMS and both surfaced in the tool description
rather than left to be discovered: any negative `manualValue` or `costBasis` amount is
rejected with prose naming the liability kind, and `valuation: 'price-feed'` on a liability
is rejected because nothing prices a mortgage. The reason the negative is refused rather than
tolerated is in `apps/cms/README.md` § *What is owed is a holding* — a debt entered as a
negative asset used to make one member's real estate report 122.45% of the portfolio.

### `lifecycle` is how a dead quote leaves net worth, and only the member sets it

`upsert_holding` also takes `lifecycle`: `active` (default), `suspended` or `delisted`. It
answers the question `valuation` cannot — not *where does the number come from* but *is this
security still trading*.

The shape of the problem in agent terms: XLM.L's row carried a `stale-price` issue for the
fifteen months a dead Yahoo quote from 13 May 2025 kept €2,288.64 in net worth, and that
issue was useless, because stale means *this may have moved* and the truth was that it never
would again. Nothing on this surface let an agent tell a quote that is late from a quote that
is finished.

The worked flow the tool description carries:

1. `{"id": 12, "lifecycle": "delisted"}` — the position stops contributing. It reports
   `value: null` with a `delisted-unvalued` issue, and `unitPrice` and `pricedAt` still show
   the May 2025 quote it *used* to be valued from, as evidence rather than as a number. The
   symbol stays on the row: it is the position's identity, not just a fetch key, and the CMS
   deliberately does not revalidate it against the price sources, because a delisted ticker
   is exactly the kind no source recognises any more.
2. `{"id": 12, "valuation": "manual", "manualValue": {"amount": 0, "currency": "EUR"}}` —
   optional, and the way to record what it actually ended up worth. Zero is a real answer.
   A manual holding is valued by its amount whatever its lifecycle says, so this clears the
   issue, and KFI-104's switch means it lands on the same row: quantity, cost basis, notes and
   version history all survive.

`suspended` is the opposite case and exists so the two are not conflated: those positions are
still valued from their last quote, still refreshed, and carry a `suspended` issue so a
summary can name them without dropping them out of the total.

**The instructions and both descriptions say not to infer it.** A provider outage and a
delisting are indistinguishable from inside a failed fetch, so an agent that reasoned
"nothing has priced this in months, it must be delisted" would empty a live position out of
net worth on the strength of a bad afternoon at Yahoo. Nothing in the system writes
`lifecycle` except an explicit call — `apps/prices` gained no authority here — and this
worker's job is to make sure a model does not volunteer to be the missing inference. Not
knowing is `active` plus a stale price, which the ledger already says perfectly well.

`portfolio_summary` counts a delisted position in `unvaluedCount` under `delisted-unvalued`
and never in `staleCount`; `list_holdings` puts `lifecycle` and `lifecycleChangedAt` on every
row. The reasoning behind the field, including why there is no fourth `unknown` state, is in
`apps/cms/README.md` § *A delisted security stops contributing its last quote*.

### A refusal names the parameter the caller passed, not the field the CMS stores

Payload's `ValidationError` builds its top-level message out of **admin labels** — `The
following field is invalid: Account`, `… Buy Zone`, `… manualValue.amount`. Those are the
names of the CMS's own fields as rendered in its admin UI, and an agent that passed
`accountId: 99999` cannot map `Account` back to what it sent. Worse, the label is often the
wrong thing to point at: sending a `price-feed` holding with a `manualValue` amount of its own
reports `manualValue.amount` as invalid, so the obvious repair is to change the amount — which fails
again, for the same reason, forever. The violated constraint is not *this amount is wrong*,
it is *this holding must not carry an amount at all*.

`src/refusals.ts` is the layer that fixes both, and it works because the good message is
already on the wire and being thrown away. `formatErrors` puts the field-level errors under
`errors[0].data.errors` as `{ path, message, label }`, and the CMS's own hooks write real
sentences there — `settleValuationMode` in `hooks/valuationMode.ts`,
`requireOneSubject` in `collections/Alerts.ts`, the `validate` on `fields/buyZone.ts`.
`detailOf` now reads those in preference to the label-built summary and does two things
to them:

- **Renames the path to the MCP parameter.** `account` → `accountId`, `research` →
  `researchId`, `holding` → `holdingId` — exactly the three the write tools remap on the way
  out in `tools/write.ts`. Everything else (`symbol`, `threshold`, `currency`, `buyZone`) is
  already the parameter's own name and passes through unchanged.
- **Restates a cross-field rule instead of naming a field.** Four pairs of (path, message
  fragment) map to a sentence that says what the rule is and which parameter to change:
  the price-feed/`manualValue` pair and its `manual`/`symbol` mirror, and both alert-subject
  cases. The restatement says outright that changing the named field will fail the same way,
  because that is the loop the label-built message sends a model into.

Anything not in either table **passes through verbatim**, which is the important half. Quota
refusals are `APIError`, not `ValidationError`, so they carry no `data.errors` at all and
reach the model in the CMS's own words as before; a field error with an unmapped path is
prefixed with that path and otherwise untouched; a field error carrying a message but **no**
path is surfaced bare rather than dropped. The layer adds names, and never swallows a refusal
it does not recognise.

**`refusals.ts` is the only thing here that reads `data.errors`, and that is deliberate.** The
symbol-validation work landed first and solved the same problem a different way: `messagesIn`
folded the nested messages in *beside* the outer one, so the caller got both. That reached the
agent, which was the point — but it also kept the label-built sentence, and `The following
field is invalid: Account This relationship field has an invalid relationship.` is two useless
halves rather than one useful one. The two mechanisms are reconciled into this one:
`messagesIn` is back to reading only the top-level messages, where it is the fallback for
bodies that have no field errors at all, and `detailOf` asks `restatedRefusals` first. Nothing
the fold surfaced is lost — the symbol refusal still reaches `upsert_holding` with its ticker
and its spelling hint, now prefixed `symbol:` instead of by Payload's label, and
`test/writes.test.ts` pins it.

### `movement` is a since-yesterday figure, and it says when yesterday ended

The daily snapshot row is a **rolling** row: `apps/prices` rewrites the row for the current
UTC day on every successful run, so it holds the portfolio as the last run valued it, not
the portfolio as it stood at midnight. Comparing against that row is therefore comparing
against roughly the last fifteen minutes, and anything recorded during the day — a holding
added at noon — lands in *both* sides of the subtraction and cancels out. Worse, it changes
a number labelled "since midnight" hours after midnight has passed.

So `portfolio_summary` never compares against the day in progress. `previousDayClose` in
`packages/shared` drops every row whose `date` is today or later and takes the most recent
of what is left; `dailyMovement` subtracts that row's `totalValue` from the current
valuation. The baseline is yesterday's last stored valuation — yesterday's close in
everything but name — and it is fixed for the whole of today by construction. A holding
added at noon moves `netWorth` and leaves `previousValue` alone, which is what a day move
should do; tomorrow that holding is in the baseline, because by then it really was there
yesterday.

Both sides of that subtraction come out of `computeNetWorth` in `packages/shared`: the
prices worker computes the number it stores with it, and `readPortfolio` computes the
current valuation with it. So the delta cannot absorb a difference between two
implementations of "what is this portfolio worth". What is *not* guaranteed structurally is
the **inputs** — the worker values from the quotes it has just fetched and stored, the MCP
from the latest stored rows — and #51 was exactly that gap: one path reached a stored price
the other dropped, and the hole surfaced as a permanent `-2709.58` in `change` rather than
as an error. Both read paths now batch with the same per-key fallback (above), so there
is no third valuation implementation left to drift; a future divergence would have to be
introduced deliberately.

`movement.since` is the row's `updatedAt` — when the prices worker actually wrote that
valuation — and never its `date`, which is a midnight-truncated key and not an instant
anything happened at. The two differ by most of a day, and reporting the key as the
observation time is what made a fifteen-minute delta read as a full session's move.

`movement` is `null`, with `movementNote` saying why, when there is nothing honest to compare
against. The three cases are told apart rather than lumped together, because they call for
different things from the reader:

| `movementNote` | Cause | What the caller should do |
| --- | --- | --- |
| `no stored valuation from an earlier day…` | A first-day account. Nothing earlier exists. | Wait a day |
| `…recorded in a different base currency…` | Earlier days exist, but the base currency changed since. Comparing across it would report the currency change as a gain. | Wait a day; the old series is not lost, only incomparable |
| `…carries no write time…` | An earlier row exists but has no `updatedAt` to date the move by. | Investigate — this should not happen |

The middle one is the reason `movementFor` asks `previousDayClose` twice: once over the rows
that match the current base currency, and, only when that finds nothing, once over all of
them. If the unfiltered pass finds an earlier day the filtered pass did not, the series is
incomparable rather than absent, and saying "no stored valuation from an earlier day" would
be false — the account may have a year of history. The dashboard says the same thing in its
own words, in the "Base currency changed" notice.

A gap in the series is **not** one of those cases: the comparison reaches back to the most
recent earlier row it can find and dates the move by that row, so a Monday morning reads
"since Friday evening" rather than pretending Saturday existed.

### `net_worth_history` is that same series, exposed

`portfolio_summary` answers *where does the account stand, and what did it do since
yesterday*. It cannot answer *how has this moved this year*, which is the most natural
question a net-worth product answers, and until now nothing on the surface could — the
snapshots existed, were named in the summary's own `movement.since`, and were unreachable.
`src/history.ts` exposes them, over the same `listSnapshots` the movement baseline reads, so
there is no second idea of what a stored day is.

Three properties are inherited from the snapshot row rather than invented here, and the tool
description says each of them because a caller cannot see them:

- **`date` is a key, not an observation time.** It is truncated to midnight UTC on save, and
  that truncation is what makes the `(owner, date)` unique index mean "one per day". The
  instant the valuation was actually taken is `observedAt`, which is the row's `updatedAt` —
  the same field `movement.since` reports, for the same reason.
- **The newest point is the day in progress.** The prices worker rewrites the current day's
  row on every run, so the last point moves under a caller who asks twice in an afternoon. It
  is included rather than dropped, because "what is it worth now" is part of the series a
  member wants — but a model reading it as a close would be wrong, so the description says so.
- **A base-currency change breaks the series, and the break is reported.** Days recorded
  under an older base currency are filtered out and counted in `excludedForCurrencyChange`,
  with `excludedNote` saying why. This is the same honesty `movementFor` applies to the
  single-day comparison, extended to a window: converting them at today's rate would draw a
  step in the chart where only the unit changed.

The window is `from`/`to`, both truncated to midnight UTC, defaulting to **365 inclusive
days** ending today — `to` minus 364 days, so the count matches the name of the constant
rather than being a day over it. `limit` is the ordinary `limitArg` with its ceiling of 300,
so a year of daily rows on a mature account is capped — and `paged()` says so with the tool's
own narrowing advice ("ask for a shorter window") rather than the row-tool default ("narrow
by account"), which is what the `Cap` argument on `paged` is for. Rows come back newest first,
matching `-date`, so a capped year is the *most recent* 300 days rather than the oldest.

#### The exclusion filter is server-side, because a page-local count is a biased one

The obvious implementation reads the window, filters the page in memory, and reports
`totalDocs − excluded`. It is wrong in exactly the case that matters, and wrong in the
direction that flatters the answer.

A base-currency change is an event in the past, so the incomparable rows are the **oldest**
ones in the window. The sort is `-date`. So on any account with more than `limit` stored days
— which is every account the default 365-day window is written for — the incomparable rows sit
in the tail, outside the page, and the in-page `excluded` count is **zero**. `totalDocs −
0` then reports every stored day in the window as a comparable one, and the caller is told the
series is longer than it is. The bias is not random: it is largest precisely where the tool
is most useful.

So the filter is pushed into the query. `inBaseCurrency` in `market.ts` emits the `or` form —
`where[or][0][baseCurrency][equals]=<base>` with `where[or][1][baseCurrency][exists]=false` —
which mirrors `comparableTo`'s two branches, and the two live side by side in that file
precisely because they must agree. `totalDocs` on that query is then the exact number of
comparable days in the window whether or not the page reached them, which is what `paged()`
gets, so `truncated` and the "Only the first N of M" note are arithmetic over one set instead
of a subtraction across two.

`excludedForCurrencyChange` comes from a second `totalDocs`: one `limit=1` count of the
window unfiltered, minus the filtered total. That costs a third request and buys a number that
is true across the whole window rather than across the page — the reason `excludedNote` can
say "counted across the whole window, not only the part returned here" and mean it. The
subtraction is floored at zero, because the two reads are not one transaction and a row written
between them should not produce a negative count.

One deliberate narrowing comes with it. `comparableTo` treats a `baseCurrency` of `null` as
comparable, and `null` arises client-side when `asCurrency` rejects a code it does not
recognise; `exists: false` matches only a genuinely absent value. `baseCurrency` is `required`
on the collection and constrained to `CURRENCY_CODES`, so both are theoretical — but the query
is the authority for this tool, and that is the sense in which it differs.

#### `requestedFrom`/`requestedTo` are not `coveredFrom`/`coveredTo`

Echoing the requested window back as `from`/`to` beside a capped page invites the one reading
that is false: that the series starts where the caller asked it to. On a capped call it starts
300 days later. So the echo is named `requestedFrom`/`requestedTo`, and the range the rows
actually span is reported beside it as `coveredFrom`/`coveredTo`, taken from the last and
first rows returned — `null` on an empty series, because a window that matched nothing covers
nothing. A model that wants "when does my history begin" reads `coveredFrom` and, seeing
`truncated`, knows to ask again further back.

The three requests are the unfiltered count, the settings, and the filtered page. The first
two go together — neither depends on the other — and the page waits on the settings, because
the base currency has to be known before the query that filters on it can be built.

### `list_fx_rates` explains the issue code the instructions already ask for

`stale-fx` is one of the codes the server's own `instructions` string tells a model to say
something about, and until `src/fx.ts` existed nothing on this surface let it. `list_holdings`
carried a bare `fxRate` per row: a number with no pair, no observation time and no way to ask
whether it was near the threshold or a week past it. All of it was already stored — `fx-rates`
carries `base`, `quote`, `rate`, `fetchedAt` and `checkedAt`, and `readPortfolio` was already
reading the rows in play and throwing them away after `computeNetWorth` had used them.

**The threshold is the member's, read where `computeNetWorth` reads it.** `stale` on a row is
`age > fxStaleAfterHours` from that account's `user-settings`, measured from the same
`checkedAt` instant `collectAgeIssues` uses in `packages/shared`. So a row here saying
`stale: true` and a holding carrying `stale-fx` cannot disagree. A constant in this worker
would be a second answer to a question the member has already answered in Settings, and it
would be the wrong one the first time they changed it.

**`fetchedAt` and `checkedAt` are not the same instant**, and both are on every row because a
caller that sees only one of them will draw the wrong conclusion from it. The rule between
them is in [Staleness thresholds](../../docs/operations.md#staleness-thresholds).

**`inPlayOnly` defaults to true, and that is deliberately the expensive branch.** Which
currencies are in play cannot be known from the holdings alone — a price-feed position says
nothing about the currency its symbol is quoted in until the price is in hand — so the default
is `readPortfolio` and the same 2–4 requests `list_holdings` spends. What it buys is that the
rows returned are exactly the rows the valuation used, so `fxRate` on a position and `rate`
here are two views of one number rather than two reads that might disagree. `inPlayOnly:
false` is the cheap one: settings, then a single page of the most recently fetched rate rows
against the base currency, newest first, one row per pair. It deliberately does **not** name
`CURRENCY_CODES` in a `where[quote][in]` — that is the fan-out trap the in-play section above
describes, eleven follow-up requests for eleven currencies that have never had a row.

**That page is a window on an append-only table, and the answer says so rather than implying
completeness.** `fx-rates` accumulates a row per pair per refresh and is never pruned, so the
newest `STORED_FX_PAGE` rows against a base currency are the pairs refreshed *most recently*,
not every pair ever stored: a currency the member sold out of months ago has its newest row
sitting far behind the window, and it drops out of the list silently. Left unsaid, that turns
the paragraph below into a false claim the moment the table is big enough. So `storedFxRates`
keeps the `whole` flag off the page it already reads — `totalDocs` against the rows returned,
no second request — and the answer carries `truncated` with a `note` that says what a gap in
the list can and cannot mean. Per-currency follow-ups would close it properly and cost eleven
metered requests to do it; the flag costs one comparison and is honest about the same thing.

**Absent, stale and refused are three different answers, and onboarding needs to tell them
apart.** On an untruncated list a pair missing from `rows` has never had a rate stored. A pair
present with `stale: true` has one that is merely too old. A pair that could not be read on
this call is named by `lookupNote`, which is the existing refused-read note reused rather than
a second vocabulary for the same condition. `truncated` is what says which of the three a gap
may be read as, and it is always `false` on the default call, where every currency in play is
asked for by name. `missingQuotes` is the first answer made explicit: the currencies this
account holds something in that have no stored rate at all — the set that produces
`missing-fx` — with anything `lookupNote` names deliberately excluded, because unknown is not
the same as absent. It is never affected by the window, because those currencies are named in
the query; it is empty on an `inPlayOnly: false` call, which never works out what is in play.

### `fxBasis` puts the answer where the question is asked

A crossed factor is dated by its **older** leg, so a position can be flagged `stale-fx` while
one rate behind it was confirmed moments ago. That is the one thing about FX a model cannot
work out from the numbers in front of it, and the natural place to ask it is the row that
carries the issue — not a second tool call that has to be correlated back by currency. So
`resolveConversion` in `packages/shared` now says how it arrived at a factor, and
`HoldingValuation` carries it as `fxBasis`: `none` where the position is already in the base
currency and no rate was involved, `direct` where one stored rate was used as it stands,
`inverse` where one was used the other way round, `cross` where two were multiplied through
`via`. `checkedAt` beside it is when a refresh last confirmed the rate behind the factor — the
older leg's on a cross — and it is the instant the threshold is applied to.

`inverse` earns its place in that list rather than being folded into `direct`. Rates are
stored base-to-quote and a position is converted *into* the base, so the inverted branch is
the ordinary case, not an edge one — and its `fxRate` is the reciprocal of the `rate`
`list_fx_rates` reports for that pair. Collapsing the two would leave a caller comparing 0.867
against 1.153 with nothing on the wire to say why they differ.

### `list_price_log` is the attempt log, not a price history

A holding reporting `missing-price` was the end of the conversation on this surface. The
position said the price was absent; nothing said why, and an agent had no move left except to
tell the member their ticker "isn't working". The answer was already stored —
`price-fetch-log` has carried `symbol`, `source`, `ok`, `message` and `at` since the first
cron run, written by `apps/prices` on every refresh and by `apps/cms`'s symbol check when a
holding is saved with a ticker no source can reach — and none of it was reachable from here.
`src/tools/priceLog.ts` exposes it: one CMS request, `-at`, the ordinary `limitArg` ceiling
and `paged()`.

Three things about the collection are in the tool description rather than left to be
inferred, because every one of them is a wrong conclusion a model would otherwise reach
confidently.

**It is a log of attempts, not of prices.** That is the sentence the description leads with,
and it is the distinction the whole tool turns on: a symbol with no rows here has *never been
attempted*, which is a different fact from a symbol that was attempted and failed. Read as a
price history, an empty result means "the feed is broken"; read as what it is, it means
"nothing has tried yet" — a symbol on a holding created five minutes before the next refresh,
say. The failure it exists to explain is the second case, which is why `ok: false` is the
narrowing a model reaching for it usually wants.

**Its rows are deployment-wide, and the description says so in the same terms
`list_fx_rates` uses for the rates.** `price-fetch-log` carries no `owner` — it is market-data
plumbing, keyed by symbol, and duplicating it per tenant would multiply the fastest-growing
table in the schema by the user count for no information. So a row here is an attempt this
deployment made on a symbol *somebody* holds or researches, and a symbol appearing in the list
is no evidence this account holds it. That is the same caveat `inPlayOnly: false` carries on
`list_fx_rates`, phrased the same way on purpose: a shared table read through a single-tenant
surface has to say it is shared, or a model will report another member's failing ticker as
this member's problem.

**A log that goes quiet is not a log of failures.** Rows are written only when something
happened worth recording, never once per symbol per run, so a stretch with no rows is an
ordinary quiet market. KFI-105 added a second way for a feed to fall silent and it is the one
an agent will meet: `apps/prices/src/mapping.ts` skips a `lifecycle: delisted` holding when it
collects the symbols to fetch, so a symbol delisted on every holding that carries it drops out
of the holdings side of the refresh. One caveat keeps the claim honest: `tenantRun.ts` also
unions in every research note's `quoteSymbol` regardless of status, so a delisted symbol still
watched by a research note keeps being attempted — and keeps writing real failure rows — until
that note moves on. Either way the log is telling the truth: an old last row with nothing after
it is a delisting fully retired from the refresh, and continuing failure rows are the research
watch still asking. The description says so where the agent is looking.

Opening the collection to a member is a real change and it belongs to this tool. `read` moved
from `machineOnlyAccess` to `marketDataAccess` — the same rule `prices` and `fx-rates` already
use, `status === 'active'` and nothing more — while `create`, `update` and `delete` stay
behind `crossTenantReach`, so the cron still owns every write. `machineOnlyAccess` had no
other collection and is gone. What that discloses beyond what `prices` already does is the
symbols that *failed*: a ticker somebody typed wrong is now visible to every active account,
where before only the operator saw it. That is the cost, it is bounded to a symbol string and
a provider's error sentence, and it buys the member the ability to answer their own
`missing-price` — which was otherwise an email to the operator.

The refresh trigger the ticket also asks for is deliberately **not** here. Reading the log is
worth shipping on its own; a tool that makes a member's assistant spend the cron's provider
budget has design questions — who pays for it, how it is throttled, what it does to the
per-key meter — that are still open on KFI-40.

## The two 429s, and why `RateLimit-Remaining` is the discriminator

This section is about the `429`s the **CMS** sends back through a tool call. The limiter in
`src/throttle.ts` is a third one and never appears here: it guards `/register` and
`/authorize` only, so no tool call can ever meet it.

The CMS answers `429` for two entirely different reasons, and the right advice for one is
the wrong advice for the other. The burst limit clears in a minute; the daily budget does
not clear until midnight UTC, and retrying before then only burns tokens. `src/limits.ts`
decides which it is on one line:

```ts
const kindOf = (rateLimit: RateLimitState): RefusalKind =>
  rateLimit.remaining === 0 ? 'budget' : 'burst'
```

**Not `Retry-After`, which is the obvious choice and the wrong one.** Both refusals carry
it: `apps/cms/src/auth/metered.ts` passes `BURST_WINDOW_SECONDS` (60) for the burst and
`secondsUntilNextUtcDay(now)` for the budget. Those are almost always far apart — and
"almost always" is the problem. `secondsUntilNextUtcDay` returns exactly `60` for one second
of every day, the second beginning at `23:59:00Z`. A discriminator that inverts its advice
once a day, in the last minute before the counter resets, is a bug waiting for the one
night somebody is watching.

`RateLimit-Remaining` has no such window. `meterHeaders` builds a refusal's headers from the
*pre-increment* budget, so a burst refusal reports whatever is genuinely left of the day —
non-zero unless the day is genuinely spent — and a budget refusal reports `0` because
`overBudget` is exactly `used >= limit`.

There is one honest overlap. `judge` checks the burst **before** the budget, so an account
that is both out of budget and hammering gets the burst *message* with `remaining: 0`, and
`kindOf` reads it as a budget refusal. The advice given — stop, the budget is gone until
midnight — is still the correct advice for that account, so the misread costs nothing.

`waitOf` prefers `Retry-After`, falls back to `RateLimit-Reset`, and only then to a
constant chosen by kind. `spellWait` turns the number into English (*"12 hours"*) and the
raw seconds are printed beside it, because a model reasons about the sentence and a human
debugging reasons about the number.

## `OAUTH_KV`, and where it is

This namespace is the one store in the system that is **not** in the EU, and it cannot be
made so. Cloudflare's data-localization table records that jurisdictional restrictions for
Workers KV are not supported today, and KV replicates globally by design — there is no
`--jurisdiction eu` for a KV namespace the way there is for D1 and R2.

What it therefore had to be kept clear of is ledger data, and it is. It holds registered
clients, grants, authorization codes, hashed tokens, and — for the length of one consent
round trip — a pending `AuthRequest` under a random transaction id. Every holding,
valuation, research note and document is read from D1 per request and **never** persisted
here. The personal key inside a grant's `props` is stored encrypted. `docs/legal-copy.md`
records this as row 6 of the Art. 30 register, and `/privacy` says it in the member's own
words.

## Erasure reaches `OAUTH_KV`

Deleting an account empties every D1 collection through `ERASURE_ORDER` in
`apps/cms/src/hooks/cascade.ts`. That cascade cannot reach this namespace: `portfolio-cms`
holds no KV binding, and it is not getting one — binding another worker's store into the CMS
would make the provider's `grant:<userId>:<grantId>` key format a contract between two
workers, and the CMS would then be free to write it. So the CMS **asks** instead.

`src/erasure.ts` exports `GrantErasure`, a `WorkerEntrypoint` re-exported by `src/index.ts`
beside the provider. Its one method, `revokeUserGrants(userId)`, builds the provider's own
`OAuthHelpers` with `getOAuthApi(providerOptions, env)` — the same options object the
provider itself is constructed from, which is why `src/provider.ts` exists — and then lists
and revokes until nothing is left. `revokeGrant` deletes the tokens minted under each grant
as well as the grant itself, so a revoked connection cannot be resumed with a refresh token.
The argument is refused unless it matches `/^\d+$/`: a user id is a D1 row id everywhere else
in this system, and `listUserGrants` turns whatever it is handed into a KV **prefix**, so the
one caller's contract is stated here rather than assumed.

Two details are deliberate:

- **It re-lists from the start each sweep rather than following the cursor.** A KV cursor is
  taken over a keyspace this loop is deleting from, and paging forward through a shrinking
  list is how entries get skipped. Each sweep asks for the first `GRANT_PAGE` keys again;
  an empty page ends it, and `GRANT_SWEEPS` sweeps without one throws rather than looping —
  the CMS logs that throw and the erasure still stands. `GRANT_SWEEPS` is **5**, not a
  comfortable-looking larger number: 5 × 100 grants is already far past anything a real
  account holds, and a higher ceiling would spend the invocation's 1000-subrequest budget
  before the loop ever gave up, so the failure would surface as *"Too many subrequests"*
  instead of the sentence this code writes. The count returned and logged is of **distinct**
  grant ids, because a sweep can re-list a key KV has not finished deleting.
- **There is no HTTP surface for this, on purpose.** A named entrypoint is reachable only
  over a service binding: public traffic on `mcp.portofoliu.app` is dispatched to the default
  export and cannot name a second entrypoint, whatever path or header it carries. The class
  declares no `fetch` either. That is why this needs no internal path to keep secret and no
  shared secret to install — the isolation is the module's shape, not a check that a later
  refactor could drop. `test/erasure.test.ts` pins both halves.

`portfolio-cms` declares the binding as `{"binding": "MCP", "service": "portfolio-mcp",
"entrypoint": "GrantErasure"}`, and the name is `GRANT_ERASURE_ENTRYPOINT` in
`packages/shared`, asserted from both sides. **Deploy this worker before `portfolio-cms`**
whenever that entrypoint is new or renamed: an upload naming an entrypoint the target worker
does not export is rejected.

## Four things found the hard way

Each of these cost an hour and none of them is findable by reading a changelog. They are
written down because the next person will otherwise find them the same way.

**1. The raw-shape `inputSchema` overload is deprecated.** `registerTool` in server 2.0.0
still accepts `inputSchema: { q: z.string() }` and auto-wraps it, but that overload carries
`@deprecated Wrap with 'z.object({...})' instead.` — and it binds a different callback type
(`LegacyToolCallback`). The live form is `inputSchema: z.object({ q: z.string() })`, which
is what every tool here uses. Under `--error-on-warnings` the deprecated overload is not a
style question.

**2. `createMcpHandler`'s callable discards `env`.** The handler it returns looks like an
ordinary Worker fetch handler, and it is not:

```js
const callable = (request, _env, ctx) => serve(request, void 0, ctx);
```

The `env` argument is thrown away — the SDK's model is that the factory closes over
whatever it needs. That is why `src/server.ts` builds the handler *inside* `fetch`, in a
closure over the `env` it was handed:

```ts
const mcpHandler = {
  fetch: (request, env, ctx) =>
    createMcpHandler(() => buildServer(env), { route: MCP_ROUTE })(request, env, ctx),
}
```

Hoisting that `createMcpHandler(...)` call to module scope to "avoid rebuilding it per
request" is the obvious cleanup and it is wrong: there is no `env` at module scope, and the
`CMS` binding would be `undefined` at the first tool call.

**3. `apiRoute` is a prefix match; the agents handler wants an exact path.** The provider's
`matchApiRoute` ends in `url.pathname.startsWith(route)`, so `/mcp/anything` is classified
as an API request, has its bearer checked, and is handed to the MCP handler — whose `serve`
opens with `if (requestUrl.pathname !== route) return 404`. The result is that a client
using a subpath gets an authenticated `404` rather than a `401` or a helpful redirect. That
is the intended behaviour and `test/mcp.test.ts` pins it, but it is a confusing thing to
debug from the client side. Point clients at `/mcp` exactly.

**4. An MCP 2026-07-28 request needs an envelope *and* a header.** Protocol revision
`2026-07-28` is the first "modern" one, and it is stricter than what the older revisions
accepted. A request must carry a `_meta` envelope inside `params`:

```json
{ "jsonrpc": "2.0", "id": 1, "method": "tools/list",
  "params": { "_meta": {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientCapabilities": {}
  } } }
```

— missing it is answered with *"Request is missing the required `_meta` envelope for
protocol revision 2026-07-28"* — **and** an `Mcp-Method` header whose value matches the
body's `method`. An absent header is `method-header-missing`; a disagreeing one is
`method-header-mismatch`. Both are checked before dispatch, so a hand-rolled `curl` probe
that gets either wrong fails in a way that looks like a broken server rather than a broken
request. `test/mcp.test.ts` sends all three (`MCP-Protocol-Version` header, the envelope,
and `Mcp-Method`) and is the copy-paste source for a manual probe.

**`tools/call` needs a fourth thing: an `Mcp-Name` header naming the tool.** This one is
not in any of the package's own tests and was found by running the e2e suite against the
deployed worker, which answered:

> `Bad Request: the request headers and body disagree: the body carries
> params.name="list_accounts" but the required Mcp-Name header is absent`

So the header/body cross-check covers the tool name as well as the method, and it is a
`400` at the transport rather than a JSON-RPC error from the tool — which reads exactly
like a broken server if you are not expecting it. `e2e/support/mcp.ts` sets it whenever
`params.name` is a string, which is the rule a client wants: methods that name a target
carry that name in a header too. A real MCP client library does this for you; a
hand-rolled probe does not.

## Local development

```bash
pnpm --filter mcp dev        # wrangler dev
pnpm --filter mcp test       # vitest, the practical loop
pnpm --filter mcp types      # wrangler types, against the empty typegen.env
pnpm --filter mcp typecheck
```

`.dev.vars` needs `SIGNUP_SECRET` (as on `apps/cms`), `MCP_CONSENT_REQUEST_SECRET` (as on
`apps/web`) and `MCP_GRANT_PUBLIC_KEY` (as on `apps/cms`, the public half only — the
private half belongs in `apps/web/.dev.vars` and nowhere else). Copy `.dev.vars.example`
and fill it in; `bun scripts/mcp-grant-keypair.ts` generates the keypair and prints which
value goes where. The rest of the procedure lives in
[`apps/cms/README.md`](../cms/README.md#local-development) and [`docs/architecture.md`](../../docs/architecture.md#secrets), and is not
repeated here.

**A full consent dance does not run locally, and it is worth knowing why before you spend
an afternoon on it.** Two things stand in the way, both deliberate:

- `WEB_ORIGIN` and `MCP_ORIGIN` are compile-time constants naming the production hosts, so
  `/authorize` redirects a local browser to `https://portofoliu.app/connect` and `/connect`
  redirects back to `https://mcp.portofoliu.app/callback`.
- The `CMS` service binding needs a `portfolio-cms` dev session in wrangler's dev registry,
  and `apps/cms` runs `next dev` instead. `apps/web` works around that with `CMS_DEV_URL`;
  there is no equivalent here, because a service binding is not a URL.

So the unit suite is the development loop, and it is built to be: `test/fakes/cms.ts`
records every call the worker makes (path, method, body, whether the front-door header was
present) and replies with whatever the test wants; `test/fakes/bindings.ts` fakes `OAUTH_KV`
and the `OAuthHelpers`; `test/fakes/server.ts` is a recording `McpServer` that captures each
registered tool and calls it through its own zod schema, so a test exercises the same
parsing a real client would. `test/provider.test.ts` drives the real `OAuthProvider` and
pins the metadata documents, the `401` and its `WWW-Authenticate` header.

## Deploying

```bash
pnpm --filter mcp deploy
```

The root `pnpm deploy` runs `cms`, then `web`, then `mcp`, then `prices`, and the order is
not cosmetic: this worker calls an endpoint (`/api/api-keys/grant`) and redirects to a route
(`/connect`) that must both already exist. Deploying it against a CMS that has not been
migrated, or a web app without `/connect`, breaks connecting rather than degrading it —
existing connections keep working, because they are just `pat_` keys.

Rotating a secret needs no deploy — `wrangler secret put` takes effect on the next request
— but it does need the workers to agree, so the order matters. Rotating
`MCP_CONSENT_REQUEST_SECRET` means setting it on `portfolio-web` and `portfolio-mcp`.
Between the two, `/connect` cannot verify a request sealed by `mcp` and the member sees
*"This request cannot be read"* — the right message for a genuinely unverifiable request,
and also what a half-rotated secret looks like.

Rotating the grant keypair means generating a new pair, putting the public half on
`portfolio-cms` and `portfolio-mcp` **first**, and the private half on `portfolio-web`
last. Either order has a window — there is no dual-verify fallback and none is wanted —
and public-first makes it the shorter one, a single step rather than two: while it lasts,
`web` is still signing with the old private key against a `cms` that already trusts only
the new public one, so every approval is refused and the member sees *"That approval could
not be verified"* at the final step of a connection. A consent grant lives 120 seconds, so
the only in-flight work a rotation can spoil is a connection somebody is completing at
that exact moment.

## Related documentation

- [System reference](../../docs/architecture.md) — architecture, the four workers, the shared secrets
- [`docs/api.md`](../../docs/api.md#the-mcp-server) — the OAuth endpoints, the scopes, and
  what an operation costs
- [`apps/cms/README.md`](../cms/README.md#personal-api-keys) — the key this worker carries,
  and every rule that applies to it
- [`docs/legal-copy.md`](../../docs/legal-copy.md) — row 6 of the Art. 30 record, on
  `OAUTH_KV`
