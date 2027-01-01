# mcp (`portfolio-mcp`)

The MCP server and the OAuth provider in front of it. A member points an AI assistant at
`https://mcp.portofoliu.app/mcp`, approves the connection in their own signed-in session on the
web app, and the assistant gets tools that read their ledger and, if they approved it, write
to it. No other member's ledger is reachable.

## What this worker is, and what it is not

It is a **translator with a credential**. It holds no database binding, no session cookie, no
cache of what it has read, and no tenancy, scope or quota enforcement of its own. Every tool
call becomes an HTTP request to `apps/cms` over the `CMS` service binding, carrying
`Authorization: Bearer pat_…`: the personal API key that the member's consent minted. Every rule
the CMS applies to a personal key therefore applies here with no new code: the owner filter, the
refusal of writes to a `read` key, the per-key burst limit, the daily operation meter, the
per-tenant quotas and immediate revocation.

Do not add a `d1_databases` binding here, and do not re-implement an access check to make a
tool faster. The worker stays untrusted by holding nothing but a member's own key.

It is also not:

- **A Durable Object or an `McpAgent`.** `createMcpHandler` is stateless: each request builds a
  server, answers and throws it away. There is no session id, no SSE resumability and no event
  store. `McpAgent` is feature-frozen upstream; do not reintroduce it to get sessions.
- **Built on `@modelcontextprotocol/sdk`.** That is the legacy v1 line. This worker uses the v2
  split, `@modelcontextprotocol/server`.
- **A place where money moves.** No tool places a trade, transfers money or reaches a broker.
  The server's `instructions` tell the model so, and `GET /` tells a person who opens the
  origin in a browser.

## Stack

| Package | Why |
| --- | --- |
| `agents` | `createMcpHandler` and `getMcpAuthContext` from `agents/mcp/server` |
| `@modelcontextprotocol/server` | `McpServer` and `registerTool`. A **peer** dependency of `agents`: it must be installed explicitly |
| `@cloudflare/workers-oauth-provider` | `OAuthProvider`, and the `OAuthHelpers` it injects as `env.OAUTH_PROVIDER` |
| `zod` | Tool input and output schemas |

`agents/mcp/server`'s `createMcpHandler` wraps the SDK's own handler and adds three things this
worker needs: it moves the OAuth grant's `props` into an `AsyncLocalStorage` that
`getMcpAuthContext()` reads (which is why `nodejs_compat` is on), it enforces the exact route,
and it validates the host and origin for browser-hosted clients.

## Bindings and secrets

| Name | Kind | Notes |
| --- | --- | --- |
| `CMS` | Service → `portfolio-cms` | Every read and write, over HTTP, with the member's key |
| `OAUTH_KV` | KV namespace | The provider's store. The **name is fixed**: the library reads `env.OAUTH_KV` |
| `PUBLIC_REGISTER_LIMITER` | Rate limit | 5 per 60 s on `POST /register` |
| `PUBLIC_AUTHORIZE_LIMITER` | Rate limit | 20 per 60 s, shared by `GET /authorize` and `GET /callback` |
| `PUBLIC_TOKEN_LIMITER` | Rate limit | 120 per 60 s on `POST /token` |
| `OAUTH_PROVIDER` | Injected | `OAuthHelpers` the provider assigns to `env` before it calls the default handler |
| `MCP_FRONT_DOOR_SECRET` | Secret | Same value as on `portfolio-cms`. Sent on two calls only: minting a connection's key and retiring it |
| `MCP_CONSENT_REQUEST_SECRET` | Secret | Same value as on `portfolio-web`. HMAC key for the consent request and the decline |
| `MCP_GRANT_PUBLIC_KEY` | Secret | The **public** half of the Ed25519 consent-grant keypair. Verifies only |

`portfolio-cms` binds this worker's `GrantErasure` entrypoint in the other direction; see
[Ending a connection](#ending-a-connection). Installing secrets on every worker is one procedure:
[`docs/architecture.md`](../../docs/architecture.md#secrets).

**`MCP_GRANT_SIGNING_KEY` must never be installed here.** The private half of the grant keypair
lives only on `portfolio-web`. What stops this worker from minting a grant is key possession,
not missing code: its bundle contains the shared token format and `crypto.subtle`, but an SPKI
public key cannot be imported as a signing key. A `portfolio-mcp` compromised to arbitrary code
execution still cannot sign a grant. On top of that, `@portfolio/shared/consent-signing` (the
only module that exports `sealConsentGrant`, and one the package barrel does not re-export) is
a restricted import under `apps/mcp/src/**`, so `pnpm check` fails an edit that reaches for it.
`test/noSigningCapability.test.ts` pins the property.

`requireSecret` in `src/secrets.ts` throws an error naming the missing secret. That message goes
to Workers Logs, never to the caller: the consent handler logs every failure and answers with
one fixed sentence, because a public endpoint should not describe its own configuration.

`wrangler types` reads the empty, committed `typegen.env` instead of `.dev.vars`. Otherwise the
generated `worker-configuration.d.ts` would embed local secret names, differ per machine and
fail CI's drift check. The secrets and `OAUTH_PROVIDER` are declared by hand in `env.d.ts`.

## HTTP surface

| Route | Method | Handled by | Purpose |
| --- | --- | --- | --- |
| `/mcp` | POST | `apiHandler` | The tools. Requires a bearer the provider minted |
| `/authorize` | GET | `defaultHandler` | Store the auth request and redirect to the web app's `/connect` |
| `/callback` | GET | `defaultHandler` | `?grant=`: verify the approval, mint the key, complete the grant. `?declined=`: send the client `access_denied` |
| `/token` | POST | the provider | Code and refresh exchange, and revocation (RFC 7009), which also retires the connection's key |
| `/register` | POST | the provider | Dynamic client registration |
| `/.well-known/oauth-authorization-server` | GET | the provider | Issuer metadata, `S256` only |
| `/.well-known/oauth-protected-resource` | GET | the provider | RFC 9728; names the two scopes |
| `/.well-known/openai-apps-challenge` | GET | `defaultHandler` | The `OPENAI_APPS_CHALLENGE` value when set, otherwise `404` |
| `/` | GET | `defaultHandler` | Plain text for a person who opens the origin |
| `/version` | GET | `defaultHandler` | `{ commit }` of this deploy |

The provider does not intercept `authorizeEndpoint`; it falls through to the default handler,
which is where the consent flow hooks in.

Access tokens live one hour and refresh tokens ninety days. PKCE is `S256` only. Client ID
metadata documents are enabled, so the provider fetches a client's `client_id` URL;
`global_fetch_strictly_public` makes that fetch leave as public traffic instead of being routed
back into this zone. `/register` accepts only a fixed set of fields, caps the body at 16 KiB and
validates every redirect URI (`src/registerGuard.ts`, `src/provider.ts`).

`clientRegistrationTTL` equals `refreshTokenTTL`. The provider does not extend a grant's expiry
when a refresh token is exchanged, so no connection outlives ninety days, and a registration
kept longer would describe a client that can no longer authenticate. A client that registered
near the start of its window can find its registration gone before its newest grant expires;
it re-registers on `invalid_client` and the member approves again.

## Rate limiting the unauthenticated doors

`/register`, `/authorize`, `/callback` and `/token` are reachable by anyone, and the first two
write to `OAUTH_KV` before any credential exists. `src/throttle.ts` runs in front of the
provider and refuses with `429` and `Retry-After: 60`: JSON with CORS headers for `/register`
and `/token`, because a client parses it, and plain text for the browser routes. This is a
storage and cost ceiling, not a tenancy control.

- **The key is the client's network, not its address.** `clientBucketOf` in
  `packages/shared/src/clientAddress.ts` reads `CF-Connecting-IP` and counts an IPv4 client by
  its address and an IPv6 client by its **/64**, because one subscriber routinely holds a whole
  /64 and could rotate through it. An IPv4-mapped IPv6 address counts as its IPv4 address, and
  every unparseable address shares one bucket.
- **The window is 60 seconds** because the Workers binding accepts only 10 or 60. These limits
  stop a loop, not a patient adversary; they are never an hourly cap.
- **A request with no `CF-Connecting-IP` is not counted.** The edge sets that header on all
  public traffic, so its absence means a service-binding caller.
- **The limiters fail open.** A missing or failing binding lets the request through and logs an
  error naming the binding, so a broken limiter is visible in Workers Logs.

## The consent flow

The session cookie `__Host-payload-token` is bound to `portofoliu.app` with no `Domain`
attribute, so `mcp.portofoliu.app` can never see the member's session. Consent therefore happens
on the web app, and the two workers pass signed tokens (`packages/shared/src/mcpGrant.ts`). Each
token has a `kind`, so one kind cannot be replayed as another, and an `exp`. The signature is
checked before the body is parsed.

The two directions are signed differently, on purpose:

- The **request** (`mcp` → `web`) and the **decline** (`web` → `mcp`) are HMAC-SHA256 under
  `MCP_CONSENT_REQUEST_SECRET`, which both workers hold, compared in constant time.
- The **grant** (`web` → `mcp` → `cms`) is an **Ed25519 signature**. Only `portfolio-web` holds
  the private key; `mcp` and `cms` can verify but not sign.

```
client ──▶ GET mcp/authorize
             parseAuthRequest + lookupClient          (unregistered → 400; PKCE S256 required)
             store the AuthRequest in OAUTH_KV under a random txn, 600 s TTL
             seal {clientId, clientName, redirectHost, scope, txn}   (600 s)
             302 ─▶ web/connect?ask=<sealed>

web /connect (inside the signed-in layout)
             verify the request
             ask cms whether a password is needed and whether a connection is replaced
             show the client's claimed name, its redirect host, the scope, the member's address
             Allow read and write | Allow read only | Decline   (nothing preselected)
             Allow ─▶ cms seals an approval to {member, sign-in, txn}
                      web signs the grant {scope, txn, userId, clientId, approval}   (120 s)
                      page shows the result, then ─▶ mcp/callback?grant=<signed>
             Decline ─▶ web seals {clientId, txn}
                      page shows the result, then ─▶ mcp/callback?declined=<sealed>

mcp /callback?grant=
             verify the signature                     (bad or expired → 403)
             take and delete the txn from OAUTH_KV    (missing, other client, or
                                                       read-write over a read request → 403)
             POST cms /api/api-keys/grant {grant, label} with the MCP front-door header
                cms verifies the grant again, opens the approval, checks the sign-in still
                exists, and mints a pat_ key owned by userId
             completeAuthorization({ props: { key, keyId, scope } })
             302 ─▶ the client's redirect_uri

mcp /callback?declined=
             verify the seal, take and delete the txn
             302 ─▶ redirect_uri?error=access_denied&state=…&iss=…
```

**An approval is bound to the sign-in that gave it.** The CMS seals the approval with the
member, the session id and the `txn`, and asks for the password first when the session is more
than an hour old. Minting refuses an approval whose session has ended, and a password change
ends every session. A browser left signed in for a day cannot hand over the ledger with one
click.

**Approving can replace an earlier connection.** With client ID metadata documents, every
install of an assistant presents the same `client_id`, so the CMS cannot tell installs apart.
Approving replaces the member's earlier connection of that client, and `/connect` says so first.

**The connection label is set on both sides.** This worker sends the client's name; the CMS
adds its MCP prefix unless it is already there. The prefix is what makes Settings show the key
as a connection rather than a hand-made key.

### The transaction entry is the replay guard

`/callback` deletes the `mcp-txn:` entry **before** it calls the CMS or completes the
authorization, and treats a miss as a refusal. A grant that leaks from browser history, a proxy
log or a `Referer` header is useless the second time. The grant's 120-second expiry is the
second line of defence. `test/authorizeReplay.test.ts` and `test/authorize.test.ts` pin this.

### The plaintext key never enters a URL

Minting the key on the web side and redirecting with it would put a long-lived credential in a
query string, browser history and access logs. Instead the CMS mints it in answer to a
service-binding POST, and it travels once, in a response body, between two workers. Only the
single-use, short-lived grant crosses the browser. The key then lives in the grant's `props`,
which the provider stores in `OAUTH_KV` encrypted under a key derived from the access token.

### The CMS verifies the grant even though the front-door header is present

The header proves that a first-party worker is calling. The signed grant proves that an active
member approved this connection, in a live session, within the last two minutes, and names the
member. Without the second check, a leaked `MCP_FRONT_DOOR_SECRET` alone could mint keys for any
account. The CMS also refuses any holder that is not active, and the `agent` role.

The residual risk is stated plainly: a compromised `portfolio-mcp` sees the grants members do
approve while it is compromised, and the keys minted for them. It cannot produce a grant for a
member who approved nothing, because it cannot sign.

The request leg stays symmetric because forging one only lands a member on their own consent
screen, which they must approve by hand. A second keypair would add rotation work and close
nothing.

## Tool calls never carry the front-door secret

Only `/api/api-keys/grant` and `/api/api-keys/retire` carry `x-mcp-front-door`. Every tool call
carries the bearer key and `X-App-Surface: member`, nothing else; `test/tools.test.ts` pins it.

The reason: `apps/cms/src/middleware.ts` skips its whole request classifier when the front-door
header matches. Among what it skips is the guard that refuses `logout` and `refresh-token` to a
`pat_` bearer. Payload's logout consults no collection access rule, so a `read` key posting
`/api/users/logout?allSessions=true` with that header would end every browser session on the
account. Withholding the header costs nothing, because a service-binding request carries no
`CF-Connecting-IP` and is never counted by the CMS's per-IP limiter anyway.

## The tools

The server is built per request and its tools depend on the grant. `serverFor` in
`src/server.ts` registers the read tools for any grant, the write and delete tools only for a
`read-write` grant, and nothing when there is no grant. A `read` connection never sees a write
tool in `tools/list`; the CMS would refuse the write anyway, and hiding it saves the model an
operation discovering that.

| Tool | Scope | Notes |
| --- | --- | --- |
| `portfolio_summary` | `read` | Gross assets, liabilities, net worth, the distance from the member's targets, and the move since the last earlier day |
| `net_worth_history` | `read` | The stored daily series over a window |
| `net_worth_change` | `read` | What prices, trades and values entered by hand did to net worth over a week or a month, and the holdings that moved most |
| `list_accounts` | `read` | Paged with `cursor` |
| `list_holdings` | `read` | Paged; `query`, `kind` and `accountId` narrow it. `gain` is value less recorded cost |
| `list_transactions` | `read` | Paged; recorded trades, income and fees, narrowed by holding, type and days |
| `holding_return` | `read` | What one holding earned, or why its records cannot say |
| `portfolio_return` | `read` | What all holdings earned together, what each added, which could not be counted, and the time-weighted return over periods beside the indexes; `accountId` narrows it to one account |
| `portfolio_exposure` | `read` | Which sectors and countries the stocks and funds are in, how much nobody described, and which companies the money is in directly and through funds |
| `dividends_to_record` | `read` | Dividends that holdings have probably paid and nobody recorded, with an estimate before tax |
| `expected_income` | `read` | What the holdings would bring in a year if each pays as in its last one, by holding and month, about when each dividend comes, and the yield on value and on cost |
| `list_fx_rates` | `read` | The stored rates behind converted figures, with the member's staleness threshold |
| `list_price_log` | `read` | Fetch attempts for the member's symbols |
| `list_research` | `read` | Paged |
| `get_research_note` | `read` | One note whole, prose as Markdown under `memberText` |
| `get_methodology` | `read` | The methodology marked current, as Markdown under `memberText` |
| `list_calendar` | `read` | Dated markers from today onwards |
| `list_alerts` | `read` | Rules, and recent alert events paged separately |
| `upsert_holding` | `read-write` | Create or update; also switches valuation mode and sets `lifecycle` |
| `import_holdings` | `read-write` | Up to 200 rows for one account. A first call previews; the `planKey` it returns saves the same rows |
| `record_transaction` | `read-write` | Create or correct. A new trade says whether it changes its holding |
| `import_transactions` | `read-write` | Up to 200 past transactions that the holdings already include. A first call previews; the `planKey` it returns saves the same rows |
| `upsert_account` | `read-write` | Create or update; archiving closes the account's open holdings |
| `record_research_note` | `read-write` | Create or update |
| `log_research_update` | `read-write` | Appends one dated entry to a note's log |
| `answer_checklist` | `read-write` | Ticks or clears items by key; the rest keep their answers |
| `upsert_calendar_event` | `read-write` | Create or update |
| `set_allocation_targets` | `read-write` | Replaces the whole set of targets, or removes it with `null` |
| `manage_alert` | `read-write` | One rule, one subject: `researchId` or `holdingId` |
| `delete_alert` | `read-write` | The only tool that deletes. Needs `confirm: true` |

`test/readme.test.ts` checks this table against the registered tools and their scopes, so keep
its first two columns in this format.

**Every CMS request a tool makes is metered.** `portfolio_summary` makes four (settings, open
holdings, one market read, thirty days of snapshots), so an assistant that opens every
conversation with a summary spends four operations before it says anything. Lists never page
automatically: `paged()` tells the model in a sentence when it did not reach the end, and asking
for more is the model's decision. Row limits stop at 300.

**Creates are safe to retry.** A create takes a `requestId`; the CMS stores it on the row, unique
per owner, so a retry after a timeout returns the first row instead of a duplicate. A relative
quantity change can pass `expectedQuantity` and is refused if the holding changed meanwhile.
A log entry carries no request id: it is matched on day and text, so repeating one adds nothing. A note's log
and checklist are written back whole, so those saves name the version they were read from and are
refused if the note changed in between.

**Errors are prose the model can act on.** `answering()` in `src/shape.ts` turns a CMS error into
`isError: true` with advice: `401` means the key is gone, `403` means read-only or another
tenant's row, `404` means check the id, and a quota refusal passes through in the CMS's words.

### Rules the CMS enforces, and the tool descriptions state

These rules live in the CMS because `apps/web` writes through the same API; a rule enforced only
in the tool layer is one an agent could bypass. This worker's job is to state them in the tool
descriptions, because a model that cannot see a rule works around it badly. The mechanisms are in
[`apps/cms/README.md`](../cms/README.md).

- **`valuation` is a switch.** Passing it moves a holding between a price feed and a hand-kept
  figure in one write and clears the obsolete field. The row keeps its id, history and cost
  basis, so a model never needs to create a duplicate and close the original.
- **A liability is a holding with a positive balance.** `kind: 'liability'` carries the sign; a
  negative amount is refused, and so is `price-feed` on a liability. In `byKind`, a liability's
  `sharePct` is `null`, not zero: asset shares are of gross assets and there is no honest
  percentage for a debt.
- **`lifecycle` is set only by an explicit call.** `delisted` takes a position out of net worth;
  `suspended` keeps it valued from its last quote and flags it. A provider outage and a
  delisting look identical from inside a failed fetch, so the instructions tell the model never
  to infer either. Not knowing is `active` with a stale price.

### `delete_alert` is the only deleting tool

Every other exit here is soft: a holding is closed, a research note is passed, an account is
archived. Alerts earn a hard delete because a model writing rules makes mistakes as an ordinary
case, a disabled rule still counts against the alert quota, and deleting an alert loses nothing:
each alert event is a snapshot sentence written when the rule fired, and the CMS keeps events
when their rule goes. Deleting a holding or note would orphan the rows that refer to it, so it
is not offered.

- `confirm: true` is checked before the CMS is called, so an unconfirmed call costs no
  operation. The refusal points to `manage_alert` with `active: false`, the reversible answer.
- The description says the rule is gone and its events stay.
- **A refused delete is always `403`, and it cannot say whether the row still exists.** Payload
  answers `Forbidden`, not `NotFound`, whenever access returns a `where` clause, which it always
  does for a personal key. Another tenant's id, an id that never existed and an id deleted by a
  call whose response was lost all look the same. `delete_alert` replaces the generic "do not
  retry" sentence with one that says so and sends the model to `list_alerts`.

### A refusal names the parameter the caller passed

Payload's `ValidationError` builds its message from admin labels (`The following field is
invalid: Account`), which an agent that sent `accountId` cannot map back. The field-level errors
under `errors[0].data.errors` carry the CMS hooks' real sentences. `src/refusals.ts` reads those
first, renames `account`, `research` and `holding` to `accountId`, `researchId` and `holdingId`,
and restates the cross-field rules (price feed with a manual value, manual with a symbol, and the
alert subject cases) so the model changes the right parameter instead of retrying the named one
forever. Anything not recognised passes through verbatim.

### `movement` compares against yesterday, never today

The current day's snapshot is rewritten on every price run, so comparing against it would
measure roughly the last fifteen minutes and cancel out anything added today. `previousDayClose`
in `packages/shared` drops today's row and takes the most recent earlier one. Both sides of the
subtraction come from `computeNetWorth` in `packages/shared`, the same function the prices worker
stores with.

`movement.since` is that row's `updatedAt`, not its `date`: `date` is a midnight key, not an
instant. A gap reaches back to the latest earlier row, so a Monday reads "since Friday evening".
`movement` is `null` with a `movementNote` in three cases that need different responses: no
earlier day, a base-currency change since (comparing across it would report the currency change
as a gain), and an earlier row with no write time.

### `net_worth_history`

It reads the same snapshots. Three things the description states because a caller cannot see
them: `date` is a key and `observedAt` is the instant; the newest point is the day in progress
and still moves; days under an older base currency are excluded and counted.

The exclusion filter runs in the query (`inBaseCurrency` in `src/market.ts`), not on the page.
Currency changes are in the past, so excluded rows are the oldest, and a page-local count would
report zero exactly when a long window is capped. A second, unfiltered count gives
`excludedForCurrencyChange` for the whole window. The response names the asked window
`requestedFrom`/`requestedTo` and the rows' actual span `coveredFrom`/`coveredTo`, because a
capped page does not start where the caller asked.

### FX: `list_fx_rates` and `fxBasis`

`stale` on a rate uses the member's own `fxStaleAfterHours`, measured from the same `checkedAt`
as the holding issue `stale-fx`, so the two cannot disagree. `fetchedAt` and `checkedAt` are
different instants; the rule between them is in
[`docs/operations.md`](../../docs/operations.md). `inPlayOnly` defaults to true and reads the
portfolio, because which currencies are in play is known only once prices are in hand; it returns
exactly the rates the valuation used. `missingQuotes` lists currencies with no stored rate at all,
which is different from a stale one.

Each holding carries `fxBasis` (`none`, `direct`, `inverse` or `cross`), because a crossed factor
is dated by its older leg and a position can be `stale-fx` while one of its rates is fresh.
`inverse` is kept separate from `direct`: rates are stored base-to-quote and positions convert
into the base, so a holding's `fxRate` is often the reciprocal of the pair's `rate`.

### `list_price_log` is a log of attempts, not of prices

It answers why a holding has `missing-price`. A symbol with no rows has never been attempted,
which is different from one that failed. Rows are written only when something happens, so a
quiet stretch is not a failure. A symbol delisted on every holding drops out of the refresh,
but a research note that still watches it keeps it being attempted.

Members see only rows for symbols their own holdings or research notes carry
(`readOwnSymbolLog` in `apps/cms/src/access/priceFetchLog.ts`), and upstream error text is
redacted to safe categories (`redactForMembers`) so neither other members' symbols nor raw
untrusted provider text reach a member or their assistant.

## The CMS's two 429s

The CMS answers `429` for a burst (clears in a minute) and for the daily budget (clears at
midnight UTC), and the right advice differs. `src/limits.ts` tells them apart by
`RateLimit-Remaining === 0`, **not** by `Retry-After`: the budget's `Retry-After` is exactly 60
during the last minute of every UTC day, which would invert the advice then. The CMS reports
`RateLimit-Remaining` from the pre-increment budget, so a burst refusal shows what is left of the
day. An account that is both out of budget and bursting gets the budget advice, which is correct
for it. The limiter in `src/throttle.ts` guards the OAuth routes only and never meets a tool call.

## `OAUTH_KV` and where it is

`OAUTH_KV` is the one store in the system outside the EU. Workers KV replicates globally and
cannot be restricted to a jurisdiction the way D1 and R2 can. So it holds no ledger data:
registered clients, grants, authorization codes, hashed tokens, and for the length of one consent
round trip a pending `AuthRequest`. The key inside a grant is stored encrypted. Registrations and
grants expire within ninety days. The published privacy notice
([`/privacy`](../web/app/routes/privacy.tsx)) states this for members.

## Ending a connection

A connection is one key and one grant, and ending either ends both.

- **Account erasure.** The CMS cascade cannot reach `OAUTH_KV`, and the CMS gets no KV binding:
  that would make the provider's key format a contract between two workers. Instead
  `src/erasure.ts` exports `GrantErasure`, a `WorkerEntrypoint` that `portfolio-cms` binds as
  `MCP`. `revokeUserGrants(userId)` builds the provider's own helpers from the same
  `providerOptions` (which is why `src/provider.ts` exists) and revokes grants and their tokens.
  It re-lists from the start each sweep instead of following a cursor over a keyspace it is
  deleting from, and gives up with an error after 5 sweeps of 100, well inside the invocation's
  subrequest limit. The user id must match `/^\d+$/`, because it becomes a KV prefix.
- **Removing a connection's key in Settings.** The CMS calls `revokeKeyGrants(userId, keyId)`,
  which revokes each grant whose metadata names that key, following the cursor to the end.
- **The client revokes its token** at `/token`. `src/revocation.ts` then posts the key to the
  CMS's `/api/api-keys/retire`, but only if the grant existed before and is gone after, because
  the provider answers 200 to a token it did not revoke. It reads the grant with a KV `get`, not
  the paged, eventually consistent `listUserGrants`.
- **A tool call finds its key gone.** The CMS answers `401` to an unknown key. The worker revokes
  the grant and answers `401` with `WWW-Authenticate: Bearer error="invalid_token"`, so the
  client starts a new authorization instead of retrying.

`GrantErasure` has no HTTP surface and no `fetch`. A named entrypoint is reachable only over a
service binding, so public traffic cannot call it whatever it sends; the isolation is the
module's shape, not a check. `test/erasure.test.ts` pins both halves. The entrypoint name is
`GRANT_ERASURE_ENTRYPOINT` in `packages/shared`. When it is new or renamed, deploy this worker
before `portfolio-cms`: an upload that binds an entrypoint the target does not export is
rejected, and the root deploy script runs `cms` first.

## Constraints of the SDK and the protocol

**Use `inputSchema: z.object({...})`.** The raw-shape overload of `registerTool` is deprecated
and binds a different callback type.

**`createMcpHandler`'s callable discards `env`.** It calls `serve(request, undefined, ctx)`. So
`src/server.ts` builds the handler inside `fetch`, in a closure over `env`. Hoisting it to module
scope leaves the `CMS` binding undefined at the first tool call.

**Point clients at `/mcp` exactly.** The provider matches `apiRoute` as a prefix, so
`/mcp/anything` passes the bearer check, and the MCP handler then answers `404` because it wants
the exact path. `test/mcp.test.ts` pins that.

**Protocol revision `2026-07-28` needs envelope and headers to agree with the body.** A request
carries a `_meta` envelope in `params`:

```json
{ "jsonrpc": "2.0", "id": 1, "method": "tools/list",
  "params": { "_meta": {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientCapabilities": {}
  } } }
```

It also carries an `Mcp-Method` header equal to the body's `method`, and on `tools/call` an
`Mcp-Name` header equal to `params.name`. A missing or disagreeing header is a `400` at the
transport, which looks like a broken server to a hand-rolled probe. MCP client libraries set
them; `test/mcp.test.ts` and `e2e/support/mcp.ts` show a working request.

## Local development

```bash
pnpm --filter mcp test        # vitest
pnpm --filter mcp types       # wrangler types, against the empty typegen.env
pnpm --filter mcp typecheck
# the worker beside a local CMS, from apps/mcp:
./node_modules/.bin/wrangler dev -c dev/wrangler.jsonc -c dev/cms-proxy/wrangler.jsonc
```

The worker runs locally from `dev/wrangler.jsonc`. `next dev` serves the CMS on a port, not as a
worker, and wrangler resolves a service binding by worker name only. So the dev config binds
`CMS` to `portfolio-cms-dev-proxy` (`dev/cms-proxy/`), which forwards each call to the port in
`CMS_DEV_URL` in `dev/cms-proxy/.dev.vars`. The proxy's name matches no deployed worker. The dev
config keeps the name `portfolio-mcp` because the local CMS reaches `GrantErasure` by it; it has
no route and a fake KV id, so never deploy it. It presents requests at
`https://mcp.portofoliu.app` because the provider checks a token's audience against that URL.
`test/devConfig.test.ts` holds the dev config to `wrangler.jsonc`.

`dev/.dev.vars` takes the three secrets; copy `dev/.dev.vars.example`.
`bun scripts/mcp-grant-keypair.ts` generates the grant keypair and prints where each half goes.
The rest of the setup is in [the root README](../../README.md#run-it-locally).

CI's `e2e` job starts the worker this way on port 8787 and writes that address as `MCP_DEV_URL`
into `apps/web/.dev.vars`, where `e2e/mcp.spec.ts` reads it. That spec covers registration,
consent with each answer, the code and token exchange, tool calls, both kinds of revocation and
replay. The unit tests use fakes in `test/fakes/` for the CMS, `OAUTH_KV` and `McpServer`;
`test/provider.test.ts` drives the real `OAuthProvider`.

## Deploying

CI deploys every merge to `main`; see [`CONTRIBUTING.md`](../../CONTRIBUTING.md). The root deploy
script ships this worker after `cms` and `web`, because it calls `/api/api-keys/grant` and
redirects to `/connect`, which must exist first. Existing connections keep working through a
mismatch, because they are only `pat_` keys.

Rotating a secret takes effect on the next request, but the workers must agree:

- **`MCP_CONSENT_REQUEST_SECRET`** is set on `portfolio-web` and `portfolio-mcp`. Between the
  two, `/connect` shows "This request cannot be read".
- **The grant keypair**: put the new public half on `portfolio-cms` and `portfolio-mcp` first,
  then the private half on `portfolio-web`. There is no dual-verify window. Until the last step,
  approvals are refused with "That approval could not be verified"; a grant lives 120 seconds, so
  only a connection completed at that moment is affected.

## The registry listing

[`server.json`](server.json) describes this server for the MCP Registry as
`app.portofoliu/portofoliu`, the reverse-DNS form of `portofoliu.app`. Its single remote is
`https://mcp.portofoliu.app/mcp` over streamable HTTP. Its `title`, `websiteUrl` and `icons` match
the `serverInfo` this worker sends in `initialize`, and its `version` is the release that the
`serverInfo` version starts with (`1.1.0+<commit>`); `test/serverJson.test.ts` holds them
together.

The host is therefore a decision, not just a route: moving it moves the namespace, the OAuth
issuer and the RFC 8707 audience with it. `test/provider.test.ts` fails if the route and
`MCP_ORIGIN` disagree. The current record is
[ADR-008](../../docs/adr/008-five-hosts-and-the-registry-listing.md); ADR-002 and ADR-005 hold
the earlier history.

## Related documentation

- [`docs/architecture.md`](../../docs/architecture.md): the workers, bindings and secrets
- [`docs/api.md`](../../docs/api.md#the-mcp-server): the OAuth endpoints, the scopes, and what an
  operation costs
- [`apps/cms/README.md`](../cms/README.md): personal API keys and every rule that applies to them
