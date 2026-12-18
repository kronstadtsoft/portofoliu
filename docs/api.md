# The CMS API

Everything in this system is reachable over HTTP with an API key: the portfolio, the price
series, the research notes, the uploaded documents, the settings. Everything below is
scoped to the account whose credential you present — see
[Roles and statuses](#roles-and-statuses). This document is written
so that a person — or an AI agent acting for one — can drive the CMS without opening the
admin panel.

**There are two key schemes, and they are different credentials.** Payload's built-in key
(`Authorization: users API-Key <uuid>`) is one per user, owner-minted, unscoped, and stored
encrypted; it is what the `agent` identity uses and what every example below is written
against. A **personal API key** (`Authorization: Bearer pat_…`) is minted by a member for
themselves from `/settings`, comes in a `read` or a `read-write` flavour, is stored only as
a SHA-256 hash, and reaches exactly one account — its owner's — whoever minted it. See
[Personal API keys](#personal-api-keys).

Base URL: `https://cms.portofoliu.app`

The API is Payload v3's REST API, mounted at `/api`. GraphQL is disabled. Every route,
uploads included, requires an authenticated identity whose account status is `active` —
with four deliberate exceptions, `POST /api/users/register`,
`POST /api/users/complete-signup`, `POST /api/users/link-address` and
`POST /api/users/resend-verification`, which are
unauthenticated but require the `X-Signup-Secret` header that only `apps/web` sets.
Registration produces an account that cannot sign in until its address is confirmed and a
password is set from the link. See
[Roles and statuses](#roles-and-statuses).

Every example below was executed against the live CMS while this file was written. Set the
key once per shell and paste the examples verbatim:

```bash
export PORTFOLIO_API_KEY=$(grep '^AGENT_API_KEY=' apps/cms/.admin-credentials.local | cut -d= -f2-)
export CMS=https://cms.portofoliu.app
```

Reading the key out of the file rather than typing it keeps it out of your shell history.
Never paste a key into a file that is not `*.local`.

- [Getting an agent key](#getting-an-agent-key)
- [Roles and statuses](#roles-and-statuses)
- [Authenticating](#authenticating)
- [Personal API keys](#personal-api-keys)
- [The MCP server](#the-mcp-server)
- [Query syntax](#query-syntax)
- [Responses and errors](#responses-and-errors)
- [Collection reference](#collection-reference)
- [Worked example: add a holding and give it a price](#worked-example-add-a-holding-and-give-it-a-price)
- [Triggering a price refresh](#triggering-a-price-refresh)

## Getting an agent key

Decide which key you want first. An **agent key** — the built-in one this section covers —
is the operator's and the machine's credential: it is issued by the owner, it carries that
account's full role, and a direct call with it keeps cross-tenant reach. A **personal key**
is your own ledger and nothing else, minted by you, revocable by you, and refused every
write if you gave it the `read` scope; if that is what you want, skip to
[Personal API keys](#personal-api-keys).

`users` has `auth.useAPIKey` enabled, so every user document can carry one built-in key.

1. Log in at <https://cms.portofoliu.app/admin>.
2. **Users** in the sidebar (nav group *System*), then open your user.
3. Tick **Enable API Key**. An **API Key** field appears with a **Generate** button.
4. Click **Generate**, then **Save**. The key is a UUID.
5. Copy it now and store it in `apps/cms/.admin-credentials.local` (gitignored). You can
   re-read your own key from the admin later, but not anyone else's.

Rotating is the same flow: click **Generate** again and **Save**. The old key stops working
immediately. Untick **Enable API Key** to revoke without issuing a replacement.

Two things to know before you rotate:

- **`apps/prices` holds the agent's key as a Worker secret.** Re-issuing it means
  re-installing it, or the cron stops writing:
  ```bash
  grep '^AGENT_API_KEY=' apps/cms/.admin-credentials.local | cut -d= -f2- \
    | wrangler secret put AGENT_API_KEY --name portfolio-prices
  ```
- **Rotating `PAYLOAD_SECRET` invalidates every key at once.** Stored keys are encrypted
  with it, so changing the worker secret makes all of them undecryptable, not just
  unrecognised. Every key has to be regenerated afterwards.

The same thing can be done over the API, if you are the owner:

```bash
curl -sS -X PATCH "$CMS/api/users/2" \
  -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"enableAPIKey": true, "apiKey": "'"$(uuidgen | tr 'A-Z' 'a-z')"'"}'
```

## Roles and statuses

Two fields on `users` decide what a credential can do, and they are independent.

`role` is `owner` | `agent` | `member`. `status` is `active` | `suspended`. `suspendedAt` is
set when an account is suspended and cleared when it is active again.

**Nothing works unless `active`.** Every collection's access rule is one comparison —
`req.user.status === 'active'` — so a suspended identity gets `403` on every operation of
every collection, whether it authenticated with a session cookie or an API key. The
readable "This account is suspended." message only exists on the login endpoint; the API
just refuses.

That now includes `users` itself, which it did not before: the owner/agent predicates
compared `role` alone, so a suspended owner kept the admin panel and a leaked agent key
kept reading the user table. The **one** thing status does not gate is an identity's access
to *its own row*, so `/api/users/me` keeps working for a suspended account — and a
`beforeChange` hook drops `role` and `status` from any self-update, owner included, so
nobody can lift their own suspension.

Suspending an account or changing its password also **empties its `sessions`
array**, which invalidates every token it has issued on the spot. There is no window in
which a revoked account can keep working by refreshing.

**Where a request arrives from matters as much as the role it carries.** The owner is two
people. Signed in at `/admin`, or driving this API with a key or a cookie, they are the
operator: they administer accounts and read across tenants. Signed in at `portofoliu.app`
they are a member like anybody else, looking at their own portfolio — so `apps/web` marks
every call it makes with `X-App-Surface: member`, and the CMS pins those requests to
`owner = <the signed-in id>` on all fourteen tenant collections, `readVersions` included. The
table below is the operator's reach: it describes the owner **at `/admin` or over this
API**, which is the only place cross-tenant reach exists. The same owner inside the web app
has the `member` column's reach over every row of tenant data, and cannot write `prices`,
`fx-rates` or `price-fetch-log` at all.

The header is not a credential and is not compared against a secret — it only ever narrows
what a request may see, so presenting it gains nobody anything and the front-door secret
answers a different question entirely. Identity administration is deliberately **not**
surface-split: `users` is still keyed on the role and the status alone, because the web app
never creates or promotes an account — the admin panel is where that happens. The one thing
the app does do to a `users` row is delete the caller's own, from `/settings`; `access.delete`
is `ownerOrHumanSelf`, which grants an active member exactly one row, so there is nothing a
forged or missing `X-App-Surface` header could widen.

| Capability                          | `owner` | `agent` | active `member` |
| ----------------------------------- | ------- | ------- | ----------------- |
| CRUD on accounts, holdings, tags, research, artifacts, events, policies | every row | **read only**, every row | **its own rows only** |
| CRUD on snapshots                   | every row | every row (it writes them) | **read only**, its own rows only |
| Read prices and fx-rates            | yes     | yes     | `fx-rates` shared; `prices` scoped to its own held and watched symbols (at most 40 symbols per query) |
| Write prices and fx-rates           | yes     | yes     | **no** (403)      |
| Read price-fetch-log                | yes     | yes     | scoped to its own held and watched symbols (at most 40 symbols per query); `message` redacted to fixed failure categories |
| Write price-fetch-log               | yes     | yes     | **no** (403)      |
| Read and update `user-settings`     | every row | every row | **its own row only** |
| Read `/api/users`                   | every row | every row, with `apiKey`/`enableAPIKey` stripped from all but its own | **its own row only** |
| Create a user                       | yes     | **no** (403) | **no** (403) — registration is `POST /api/users/register`, see below |
| Update another user                 | yes     | **no** (403) | **no** (403)  |
| Delete a user                       | yes, any user | **no** (403) | **its own row only** — another id answers `404` |
| Unlock a locked account             | yes     | **no** (403) | **no** (403)  |
| Update itself                       | yes     | yes     | yes               |
| Set `users.role` or `users.status`  | yes, on **another** account — never on its own | **no** — the field is silently dropped | **no** — same |
| Set `_verified`                     | yes     | **no** — silently dropped | **no** — same |
| Set `enableAPIKey` / `apiKey`       | yes     | **no** — silently dropped | **no** — same |
| Reach `/admin`                      | yes     | no      | no                |

**A personal key is none of those columns.** Whoever it was minted by, it reads the
active `member` column and writes it only if its scope is `read-write`: one tenant's
rows, its own `users` row read-only, no `users` write of any kind, no `/admin`, no
cross-tenant reach even for the owner. Where a row in the table above says "every row" for
the owner, a personal key of the owner's still says "its own rows only". Two of those
endpoints — `logout` and `refresh-token` — are refused to a key by the middleware rather
than by an access rule, because Payload's auth operations consult no access rule at all; see
[Personal API keys](#personal-api-keys).

Two boundaries are defended. **Identity and credentials:** no role below `owner` can mint
an identity, read another account's key or promote itself, so a compromised automation key
costs a restore from backup rather than an account takeover. **Tenancy:** every row in
`accounts`, `holdings`, `snapshots`, `tags`, `research`, `artifacts`, `events`, `policies`
and `user-settings` carries an `owner`, and the access functions return
`{ owner: { equals: <their id> } }` for a member — and for the owner whenever the request
came from the web app — so list, read-by-id, update, delete, `where` filters, relationship
population and the artifact file route are all scoped in one place. Reading a stranger's id
answers `404`; writing to one answers `403`.

The `/versions` endpoints are the one place that needs a second guard. Payload resolves
`GET /api/<collection>/versions` against `access.readVersions`, never against `access.read`,
and it has **no default** — leave it undefined and the endpoint answers every authenticated
requester with every tenant's rows. `tenantAccess` therefore also sets `readVersions`, which
returns `{ 'version.owner': { equals: <their id> } }`: the version table nests the document
under `version`, so the plain `owner` path used everywhere else would be a `400` here. Every
versioned tenant collection (`holdings`, `research`, `policies`) is swept by
`apps/web/e2e/tenancy.spec.ts` and pinned structurally by `apps/cms/test/versions.test.ts`,
which also pins the surface split — a `/versions` read the web app makes for the owner is
scoped exactly like a member's, and only the admin or a direct API call sees every tenant's
history.

The agent lost its write access to tenant content in the tenancy refactor. Under
multi-tenancy a machine that edits a thesis would need a tenant of its own, and the prices
worker does not edit content — it reads holdings across every tenant and writes `prices`,
`fx-rates`, `snapshots` and `price-fetch-log`. A future research agent runs as a member
inside a tenant, or as the owner.

### Attaching a document to another account's row

You cannot. Every relationship that crosses tenants — `holdings.account`, `research.tags`,
`artifacts.research`, `events.holding`, `events.research` and `owner` itself — carries a
`filterOptions` filter that Payload re-queries during validation, so a body naming a
stranger's id is refused with `400` and a `ValidationError` naming the field. An `owner`
supplied by hand is not refused, it is **overwritten** with the caller's own id by a
server-side hook, on create and on update alike.

### Registration and the auth endpoints

Registration is two custom endpoints, `POST /api/users/register` and
`POST /api/users/complete-signup`. Both are **front door only**: the request must carry an
`X-Signup-Secret` header matching the CMS worker's `SIGNUP_SECRET`, and only `apps/web`'s
service-binding call sets it. Without the header the answer is `403`. Registration is
therefore something the web app can do and nothing else can, which is what keeps a loop of
`curl` calls from mailing arbitrary addresses and burning the sending domain's reputation.

`register` takes an address only. It creates an `active` member with a random unusable
password and `_verified: false`, stamps `verificationRequestedAt` and mails the link. An
address that already exists gets a fresh link if it is unconfirmed and the last link is older
than 10 minutes, and nothing otherwise; the answer is the same either way. At `MEMBER_CAP`
confirmed active members (a wrangler var, 150) it answers `409` with `data.code: "registration-full"`
and creates nothing. `complete-signup` takes the token from the link and the password, sets
both and `_verified` in one update, and the web app signs the member in. Settings, the
methodology policy and the starter checklists are provisioned at that moment.

`POST /api/users`, Payload's own create, is **owner-only**. An active owner may create users
directly (with a key, or from the admin). Whatever `role` or `status` a non-owner create
carries is **discarded** — the field access denies the write, Payload applies the field's
`defaultValue`, and a `beforeChange` hook re-stamps `member`/`active` on top.

| Endpoint                        | Method | Notes                                             |
| ------------------------------- | ------ | ------------------------------------------------- |
| `/api/users/register`           | POST   | **Front door only.** `{email}`. Answers `{"message":"Success"}` for a new and an existing address alike. Malformed address → `400`. Register full → `409`, `data.code: "registration-full"`. |
| `/api/users/complete-signup`    | POST   | **Front door only.** `{token, password, name?}`. Answers `{email}`. Link older than 24 hours → `410`, `data.code: "link-expired"`. Unknown or used token → `400`, `data.code: "link-invalid"`. Password shorter than 12 → `400`. |
| `/api/users/link-address`       | POST   | **Front door only.** `{purpose, token}`, where `purpose` is `signup` or `reset`. Answers `{email}` for a link that still works, and changes nothing. The web app shows the address on the password page so a password manager saves the new password under it. Signup link older than 24 hours → `410`, `data.code: "link-expired"`. Used, unknown or expired otherwise → `400`, `data.code: "link-invalid"`. Any other `purpose` → `400` with no code. |
| `/api/users`                    | POST   | Owner-only create. Everybody else → `403`. |
| `/api/users/verify/:token`      | POST   | **Front door only.** Payload's own route; the token is the path segment. `apps/web` does not call it. |
| `/api/users/login`              | POST   | `{email, password}`. Public, but 8 per minute per IP. |
| `/api/users/logout`             | POST   | Sessions only. A `pat_` bearer gets `403` — see [Personal API keys](#personal-api-keys). |
| `/api/users/me`                 | GET    |                                                    |
| `/api/users/refresh-token`      | POST   | Sessions only, on the same grounds.                |
| `/api/users/forgot-password`    | POST   | **Front door only.** `{email}`. Answers `{"message":"Success"}` for unknown addresses too — deliberate enumeration protection. |
| `/api/users/reset-password`     | POST   | **Front door only.** `{token, password}`. Reset tokens last 1 hour. Password shorter than 12 → `400`, on this path too. Every other session on the account is evicted. |
| `/api/users/unlock`             | POST   | Owner-only. Public, but shares the 8/minute ceiling. |
| `/api/users/resend-verification`| POST   | **Front door only.** `{email}`. Mints a fresh confirmation token and mails it, at most once per address in 10 minutes. Answers `{"message":"Success"}` for an unknown or already-confirmed address too. |

**"Front door only" is enforced before Payload sees the request.** `apps/cms/src/middleware.ts`
answers `403 This endpoint is not reachable from the public API…` to any caller that does
not present `X-Signup-Secret`, whatever else it carries — a valid API key does not help,
because these endpoints are for anonymous humans arriving through `apps/web` and nothing
else legitimately calls them. A credential is not a substitute for the header. See
[The public CMS origin](architecture.md#the-public-cms-origin).

Everything else under `/api` is rate limited per IP on the public hostname: 8 per minute
for `login`/`unlock`, 600 per minute for the rest. Both fail open, and log an error naming
the binding, if the limiter is missing or errors. Calls arriving over a service binding are exempt — `apps/web` because it presents
the front-door header, the `apps/prices` cron because a service-binding request carries no
`CF-Connecting-IP` and a per-IP ceiling has nothing to count. Only traffic that reached the
custom domain through the edge, which is the only traffic that has an address, is metered.

The per-IP ceiling is a flood stop, not a quota. A caller holding a personal key is bound
first by that key's own plan — see [Plans, limits and the meter](#plans-limits-and-the-meter).

Login failures, in the order a caller can hit them:

| Response | Meaning                                                                 |
| -------- | ----------------------------------------------------------------------- |
| `401 The email or password provided is incorrect.` | Wrong credentials **or** no such account — deliberately the same answer. |
| `401 This user is locked due to having too many failed login attempts.` | 5 failures; 10-minute lock. |
| `403 Please verify your email before logging in.` | The address was never confirmed. |
| `403 This account is suspended.` | The account is suspended. No token is issued. |

The last row is thrown by a `beforeLogin` hook, which runs before `jwtSign` — so a refused
login leaves no token and no cookie behind, and the session row created moments earlier is
revoked. It **does** carry a machine-readable code: `APIError`'s third argument is serialised
by `formatErrors`, so the body is

```json
{"errors":[{"name":"APIError","data":{"code":"account-suspended"},
            "message":"This account is suspended."}]}
```

Read `errors[0].data.code`, not the prose. `ACCOUNT_SUSPENDED_CODE` and
`SUSPENDED_LOGIN_MESSAGE` both live in `@portfolio/shared`; `apps/web` prefers the code and
keeps the string comparison only as a fallback, so a reworded message cannot silently
downgrade "suspended" to "wrong password" while one of the two workers is behind.

**`reset-password` has one wrinkle.** Payload writes the new password *before* running
`beforeLogin`, and D1 gives no transaction to unwind that. A suspended user who completes a
reset gets the password changed and *then* a `403`. That is the intended outcome — password
updated, still no access — and the web screen says exactly that rather than reporting a
failure.

Verified against the live CMS with the agent key:

```bash
# Reading users: the agent's own row carries apiKey; the owner's row does not.
curl -sS -H "Authorization: users API-Key $PORTFOLIO_API_KEY" "$CMS/api/users?depth=0"

# Creating a user  -> HTTP 403 {"errors":[{"message":"You are not allowed to perform this action."}]}
# Patching user 1  -> HTTP 403 (same body)
# Deleting user 1  -> HTTP 403 (same body)
```

**The role field fails closed but quietly.** An agent PATCHing itself with
`{"role": "owner"}` gets `HTTP 200` and a document that still says `"role": "agent"` —
Payload strips a field the caller may not write rather than rejecting the request. Do not
read a 200 as proof that every field in your body was applied; read the returned document.

## Authenticating

Payload's API-key scheme puts the collection slug in the scheme name:

```
Authorization: users API-Key <key>
```

The first request to make:

```bash
curl -sS -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  "$CMS/api/accounts?limit=2&depth=0"
```

```json
{
  "docs": [
    { "id": 6, "name": "Home Safe", "type": "commodity", "institution": null,
      "currency": "RON", "archived": false, "notes": null,
      "updatedAt": "2026-07-31T23:47:56.186Z", "createdAt": "2026-07-31T23:47:56.186Z" }
  ],
  "hasNextPage": true, "hasPrevPage": false, "limit": 2, "nextPage": 2,
  "page": 1, "pagingCounter": 1, "prevPage": null, "totalDocs": 6, "totalPages": 3
}
```

No header, a malformed key, or a key that has been rotated all give the same
`HTTP 403 {"errors":[{"message":"You are not allowed to perform this action."}]}`. The API
does not distinguish "no credential" from "bad credential", by design.

Sessions work too — `POST /api/users/login` returns a `payload-token` cookie — but a key is
what a script or an agent should use. `apps/web` is the exception: it replays the browser's
own session cookie so that Payload's access rules apply to the signed-in user, not to a
shared key.

One catch if you do use a cookie from a script. The config sets `serverURL`, which puts a
value in Payload's `csrf` allowlist, which in turn switches on an Origin check: a
cookie-bearing request that carries neither an allowlisted `Origin` nor a browser
`Sec-Fetch-Site` is treated as anonymous — `{"user":null}`, or a 403 on a write. Send the
CMS's own origin and it behaves:

```bash
curl -sS -H "Cookie: payload-token=$TOKEN" -H "Origin: $CMS" "$CMS/api/users/me"
```

API keys are unaffected — neither scheme goes near that code path.

A cookie or an **agent** key used from a script is a **direct** API call, and direct calls
keep the operator's cross-tenant reach: nothing but `apps/web` sends `X-App-Surface`, and
the CMS does not infer the surface from the credential. That is what lets the owner
administer another account's rows from a shell — and what the e2e suite relies on when it
tears its scratch tenants down.

**A personal `pat_` key is the exception, and it is deliberate.** It is a direct call by
every other measure and it still has no cross-tenant reach: the identity predicates in
`src/access/owner.ts` ask whether the request was authenticated by a personal key before
they answer "owner" or "privileged". The surface header is about *where a request came
from*; this is about *what credential it presented*. Both narrow, neither widens.

## Personal API keys

An agent key is one per user, minted by the owner, unscoped, and encrypted under
`PAYLOAD_SECRET` — rotating that secret makes every one of them undecryptable at once, and
none of them has a label, a last-used stamp or a revocation trail. That is the right shape
for the one machine identity this system runs and the wrong shape for a member automating
their own ledger. Personal keys are a separate credential, and the built-in one is
untouched.

### Minting one

From the product: **Settings → API keys**, give it a name and a scope, press *Create a key*.
Over the API, from a **session** — a personal key cannot mint another one, and neither can
the `agent`:

```bash
curl -sS -X POST "$CMS/api/api-keys/mint" \
  -H "Cookie: payload-token=$TOKEN" -H "Origin: $CMS" \
  -H 'Content-Type: application/json' \
  -d '{"label":"Laptop scripts","scope":"read-write"}'
```

```json
{"doc":{"createdAt":"2026-08-06T10:12:41.883Z","id":4,"keyPrefix":"pat_9Fq2xRt7",
        "label":"Laptop scripts","lastUsedAt":null,"scope":"read-write"},
 "key":"pat_9Fq2xRt7…"}
```

`key` is the plaintext and this response is **the only place it ever exists**. The database
stores a SHA-256 hash and a 12-character `keyPrefix`; nobody can read the key back, the
owner and the admin panel included, because there is nothing to read. Lose it and mint
another one — there is no rotation-in-place.

`POST /api/api-keys` (the ordinary create) answers `403` by design. `/mint` is the only
door, because it is the only code path that generates the secret server-side and
hand-projects a response guaranteed not to carry the hash. The endpoint refuses with `401`
when there is no session, `403` when the caller is a key or is not an active non-agent,
and `400` for a missing or overlong label or a scope that is neither of the two.

### Using one

```bash
export PAT=pat_9Fq2xRt7…
curl -sS -H "Authorization: Bearer $PAT" "$CMS/api/holdings?depth=0&limit=5"
```

The scheme name is case-insensitive; everything after it must match
`pat_[A-Za-z0-9_-]{43}` exactly, or the strategy returns before it touches the database.
There is no `Origin` requirement and no CSRF check — a key never goes near the cookie code
path.

| Scope        | Reads                    | Writes                                   |
| ------------ | ------------------------ | ---------------------------------------- |
| `read`       | its own tenant's rows, and the shared market data — `prices`, `fx-rates` and `price-fetch-log`, none of which is scoped to a tenant | none — every create, update and delete is `403` |
| `read-write` | the same                 | create, update and delete on its own tenant's rows |

Neither scope writes `users`, `prices`, `fx-rates` or `price-fetch-log`, and neither can
list, mint or revoke keys: the `api-keys` collection is invisible to a key in every
operation, so a leaked key cannot enumerate its siblings or revoke the evidence.

**Two of those refusals are the middleware's, not an access rule's.** `POST
/api/users/logout` and `POST /api/users/refresh-token` answer `403 … not reachable from the
public API` to any caller presenting a `pat_` bearer, because Payload's auth operations
consult **no** collection access entry — `logout` checks only that a user is attached and
then empties the `sessions` array directly, so nothing a collection declares can stop it.
Left reachable, a `read` key could have ended every browser session on its own account with
`?allSessions=true`, and the only revoke screen needs one of those sessions. If either
endpoint is ever put back within reach of a key, nothing else in the system will catch it.
`GET /api/users/me` and `/api/users/access` stay reachable: they are reads.

The one write a key does cause in the database is `api-keys.lastUsedAt` on its own row,
which the server stamps after the response. It is not a write the caller can direct.

**The cross-tenant rule, stated flatly: a personal key never reaches another account.** The
owner's key is not an exception. Operator power — reading across tenants, promoting an
account, unlocking one, changing a password, reaching `/admin` — stays with the session and
the admin panel. The worst a leaked personal key costs is one tenant, read-only if the
scope says so.

Refusals are uniform with one exception. No credential, a bearer that is not shaped like a
key, and a `read` key attempting a write all answer the same
`403 {"errors":[{"message":"You are not allowed to perform this action."}]}`. A bearer shaped
like a key that matches no key, because it was revoked or never existed, answers
`401 {"errors":[{"message":"This API key does not exist, or it has been removed."}]}` with
`WWW-Authenticate: Bearer error="invalid_token"`. A client can then tell a key it must
replace from a request it may not make. A prober learns nothing it could use: a random
43-character key never matches, so this 401 is the answer every guess gets.

`GET /api/users/me` answers with the owning user and `"_strategy": "personal-api-key"`,
which is how a client can tell it is on a key rather than a session. It does **not** report
the scope — the marker Payload copies onto `/me` carries the strategy name and nothing
else. Find out what a key may do by reading the row in `/settings`, or by trying the write.

### Last used and revocation

`lastUsedAt` is written **after** the response, at most once every five minutes, on
`ctx.waitUntil` — so a key used seconds ago can still read `null`, and the write never
delays the request it belongs to. It is a "was this key used this week" signal, not an
audit log.

Revocation is `DELETE /api/api-keys/:id` from a session, or *Remove* on the row in
`/settings`. It takes effect on the next request. There is no expiry date, no
rotation-in-place and no tombstone: revoke and mint again.

### Plans, limits and the meter

Every account carries a **plan**, and the plan is what its keys may spend. There are two.
The operator assigns them by hand: there is nothing to buy, and no endpoint that changes one.

| Plan   | Requests a minute, per key | Operations a day, per account |
| ------ | -------------------------- | ----------------------------- |
| `free` | 60                         | 1,000                         |
| `plus` | 300                        | 20,000                        |

**An operation is one request a `pat_` key authenticates.** Not one document and not one row
— one HTTP request, whatever it read or wrote. `OPTIONS` preflights are not metered and never
count. A request refused for being over the daily budget is not counted either: being told no
is free, so the number on screen never exceeds the budget it is measured against. Sessions,
the agent key and the service bindings pay nothing; the meter only ever sees a `pat_` bearer.

The minute is **per key** — two keys on one account each get the plan's burst. The day is
**per account**, shared by every key it holds, including keys revoked earlier the same day:
those operations happened. **The day is UTC**, starting at `00:00:00Z`, whatever the caller's
own clock says.

Every answer to a keyed request carries the meter, refusal or not, so a client can pace itself
without provoking a `429`:

| Header                | What it says                                                         |
| --------------------- | -------------------------------------------------------------------- |
| `RateLimit-Limit`     | The plan's operations a day.                                          |
| `RateLimit-Remaining` | What is left of the day after this request. `0` means the next one is refused. |
| `RateLimit-Reset`     | Seconds until the count resets — the distance to the next UTC midnight, never `0`. |

There are two `429`s, and `Retry-After` is what tells them apart:

```json
{"errors":[{"message":"This key is sending requests faster than the free plan allows
                       (60 a minute). Wait a moment and try again."}]}
```

`Retry-After: 60`. The per-key burst. Slow the loop down and carry on.

```json
{"errors":[{"message":"This account has used all 1,000 API operations its free plan allows
                       today. The count resets at midnight UTC."}]}
```

`Retry-After` is the number of seconds to the next UTC midnight. The daily budget is spent,
and nothing done before then will help.

The day's count per key is on **Settings → API keys**, beside each key and as a total for the
account. It is stored in the `api-key-usage` collection: one row per key per day it was used,
readable from a session and by nobody else, written by the server and never by a caller.
Deleting the account takes those rows with it. Nothing prunes them otherwise — an active key
costs one row a day.

Underneath all of it the per-IP ceiling still applies: **600 a minute** from one address on the
public hostname, shared with every other caller behind that address. It is a flood stop, and
for anyone holding a key the plan binds first. `src/middleware.ts` puts a `pat_` bearer in the
same per-IP bucket as ordinary traffic rather than one of its own, because it runs before
Payload authenticates anybody and all it can read is the header's shape: a bucket selected by
an unvalidated header is a bucket chosen by the caller, and a separate one would have been a
second allowance any anonymous prober could claim by inventing a `Bearer pat_…`. The per-key
limiters sit past authentication, in the REST route handler, where the key has been resolved
to a row and an account. Every limiter here fails open if its binding is missing or errors — a
broken meter must not take the API down — and every request it let through unmetered leaves an
error-severity line naming the binding. Read them in Workers Logs, or live with
`wrangler tail --status error`.

## The MCP server

`https://mcp.portofoliu.app/mcp` is the same API, offered to an AI assistant as tools
instead of as URLs. It is a separate Worker (`apps/mcp`) with no database of its own: it
holds a member's personal key and makes exactly the calls documented above, so everything in
[Personal API keys](#personal-api-keys) applies to it unchanged — one tenant, the scope's
writes or none, the plan's limits, the meter, immediate revocation. Nothing there is
loosened for MCP and nothing new is enforced for it.

The rationale — the consent handshake, the SDK's sharp edges, why the tools deliberately do
not present the front-door header — is in [`apps/mcp/README.md`](../apps/mcp/README.md).
This section is what a caller needs.

### One tool call is not one operation

**The meter counts HTTP requests the key authenticates, and a tool can be several.** This is
the number that surprises people, so it is stated first and with the actual figures:

| Tool | HTTP requests it spends |
| --- | --- |
| `portfolio_summary` | **4** — settings, the open holdings, one `GET /api/market/latest` for the newest price of every held or watched symbol and the newest rate of every stored pair, and thirty days of snapshots. The holdings read is one more request per 1,000 open positions |
| `list_holdings` | **3** — settings, the page of holdings asked for, and the market read |
| `list_fx_rates` | **3** with `inPlayOnly` (the default) — settings, the open holdings and the market read, because which currencies are in play is not known until the held symbols' prices are. **2** with `inPlayOnly: false` — settings and one market read that names no symbol, which answers the newest rate of every stored pair |
| `net_worth_history` | **3** — settings and a count of the window, then the stored snapshots matching the base currency. The count is what makes the excluded-days figure window-wide rather than page-local |
| `list_alerts` | **2** — the rules and the recent events. **1** with `eventLimit: 0` |
| `list_price_log` | **3+** — the holdings and the research, to learn the member's symbols, then one page of `price-fetch-log` per 25 of them, `-at`, narrowed by `symbol` and `ok` in the query rather than after the fact. Reading it is the same shared-market-data read as `prices`: the rows are the deployment's fetch attempts and are not scoped to the key's tenant |
| `list_accounts`, `list_research`, `list_calendar`, `get_research_note` | 1 |
| `upsert_holding`, `upsert_account`, `record_research_note`, `manage_alert` | **1** for the write. **+1** when a create carries a `requestId` (the read for an earlier attempt), and **+1** more if that create then fails. **+1** when `upsert_holding` carries `expectedQuantity` (the read it checks against). **+1** when the write names a symbol (the price-fetch-log read behind the unverified-symbol warning) |
| `delete_alert` | 1 |

A member on `free` has 1,000 operations a day. An assistant that opens every conversation
with `portfolio_summary` has spent four before it says a word, and a session that idly
re-reads the portfolio between questions can spend a hundred without doing anything a person
would call work. There is no batching endpoint and no caching layer in the MCP worker — a
cache would answer from a snapshot of a private ledger, which is the one thing this system
is careful never to keep outside D1.

`RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` come back on every one of
those requests, refusal or not, exactly as they do for a hand-driven key. The MCP worker
reads them and, on a `429`, tells the model which of the two limits it hit and whether
waiting will help — it decides that on `RateLimit-Remaining === 0` rather than on
`Retry-After`, because both refusals carry `Retry-After` and the budget's value happens to
equal the burst's `60` for one second of every day.

### Connecting

The client drives an ordinary OAuth 2.1 authorization-code flow with PKCE. Everything is
discoverable; there is nothing to configure by hand and no client id to request.

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/.well-known/oauth-protected-resource` | GET | RFC 9728 metadata. Names the resource and its two scopes |
| `/.well-known/oauth-authorization-server` | GET | Issuer metadata. `code_challenge_methods_supported` is `["S256"]` and nothing else |
| `/register` | POST | Dynamic client registration (the registration expires after 90 days). Client-ID metadata documents are accepted too. **5 per minute per IP** |
| `/authorize` | GET | Redirects the member to `https://portofoliu.app/connect` to approve. **20 per minute per IP** |
| `/token` | POST | Code → access token (1 hour) + refresh token (90 days). Also handles revocation (RFC 7009), which removes the connection's key too |
| `/callback` | GET | Where `/connect` hands the member's answer back: a sealed grant, or `declined`. Not for clients |
| `/mcp` | POST | The tools. `Authorization: Bearer <access token>` |

`/mcp` is an **exact** path. `/mcp/anything` answers `404` — the OAuth provider matches its
API route by prefix, so the request is authenticated first and then refused by the MCP
handler, which means a subpath typo presents as a `404` on an authenticated call rather than
as a `401`.

An unauthenticated `POST /mcp` answers `401` with a `WWW-Authenticate: Bearer` header
pointing at the protected-resource metadata, which is how a compliant client discovers where
to start.

`/register` and `/authorize` are the only unauthenticated endpoints on this host, and both
are limited per IP at the numbers in the table above. A refusal is `429` with
`Retry-After: 60` — JSON on `/register`, because a registration client parses it, and a
plain sentence on `/authorize`, because a browser displays it. Connecting one client costs
one of each, so ordinary use never approaches either ceiling. A dynamic registration itself
expires ninety days after it is issued, the same window a refresh token lives; a client
whose registration has lapsed re-registers on its own and asks the member to approve again.

The member's part is one screen. `/connect` is inside the web app's authenticated layout, so
they sign in if they are not already, and are shown the client's **claimed** name (it is
self-reported and the screen says so), the address the answer goes to, their own address,
what the scope permits, and how to undo it. They answer with one of three buttons: allow what
was asked, allow reading only (when writing was asked), or decline. A sign-in more than an
hour old has to give the password again to approve. Approving mints a personal key owned by
them. When they already hold a connection of the same client, the screen says so, because
approving replaces it and an install still using the old one stops working. Declining mints
nothing and sends the client `error=access_denied` with its `state`. The approval works
exactly once, lapses after two minutes, and is refused if the sign-in that gave it has ended
since, for example because the password changed.

### Scopes

The two OAuth scopes are the two personal-key scopes, with no translation layer between
them — `read` and `read-write`, the same strings the `api-keys` collection stores.

| Asked | Approved as | What the connection can do |
| --- | --- | --- |
| `read` | `read` | Everything in the `read` row of [Personal API keys](#personal-api-keys) |
| `read-write` | `read-write` | The same, plus create and update on its own tenant's rows |
| anything else | `read` | An unrecognised scope is not an error; it falls back to the narrower one |

A `read` connection is not merely refused on a write — the write tools are never registered
on its server, so they do not appear in `tools/list` at all. The CMS would refuse them
regardless; this saves the model an operation discovering that.

**The member approves the scope, the client only asks for it.** The scope that ends up on
the key is the one carried in the sealed approval from `/connect`, not the one in the
client's `/authorize` request.

### The plan is the holder's, not the key's

`users.plan` is `free` or `plus` and it lives on the **user**. There is no plan field on
`api-keys` and none in the OAuth grant. A connection therefore inherits whatever plan the
member holds at the moment of each request — including a change made after the connection
was approved, which takes effect on the next call with no reconnection.

Two consequences follow from where the field sits, and both are the intended behaviour:

- **The daily budget is shared.** It is per account, across every key the account holds —
  hand-minted keys, MCP connections, and keys revoked earlier the same day. Two assistants
  connected at once do not get two budgets.
- **The burst is not.** 60 (or 300) requests a minute is per `api-keys` row, so a second
  connection genuinely does get its own burst allowance while sharing the day's.

Plans are assigned by the operator's hand. There is nothing to buy and no endpoint that
changes one.

### Revoking a connection

The key an approval mints appears in **Settings → API keys** labelled `MCP · <client name>`,
listed as a connection rather than as a hand-minted key. Either side can end it, and either
way both sides end:

- *Remove* in Settings deletes the key, and the CMS asks the MCP worker to revoke the OAuth
  grant that carried it. The assistant's next request answers HTTP `401` with
  `WWW-Authenticate: Bearer error="invalid_token"`, which a client reads as "connect again".
  If that grant revocation failed, the same `401` comes back on the first tool call, because
  the CMS answers `401` to a key it no longer knows, and the MCP worker revokes the grant then.
- A client that revokes its own token at `/token` also has its key removed, so Settings stops
  listing an assistant that can no longer reach the ledger.

Deleting the account takes the keys, their usage rows and the whole tenant with it.

## Query syntax

All of it goes in the query string. Anything with brackets must be URL-encoded; `curl -G
--data-urlencode` does that for you and is what the examples use where it helps.

### `where`

`?where[<field>][<operator>]=<value>`. Nested fields use a dot: `where[intrinsicValue.method]`.
Relationships filter on the related id: `where[account][equals]=1`.

| Operator       | Example                                        | Notes                                  |
| -------------- | ---------------------------------------------- | -------------------------------------- |
| `equals`       | `where[status][equals]=watchlist`               |                                        |
| `not_equals`   | `where[type][not_equals]=broker`                |                                        |
| `greater_than` | `where[unvaluedCount][greater_than]=0`          | also `greater_than_equal`              |
| `less_than`    | `where[date][less_than]=2027-01-01`             | also `less_than_equal`; works on dates |
| `in`           | `where[symbol][in][]=AAPL&where[symbol][in][]=GC=F` | repeat the `[]` per value          |
| `exists`       | `where[closedAt][exists]=false`                 | `true`/`false`; the open-positions filter |
| `like`         | `where[name][like]=cash`                        | case-insensitive substring             |

Combine with `where[and][0][…]` / `where[or][0][…]`:

```bash
# open, manually valued holdings
curl -sS -G -H "Authorization: users API-Key $PORTFOLIO_API_KEY" "$CMS/api/holdings" \
  --data-urlencode 'where[and][0][valuation][equals]=manual' \
  --data-urlencode 'where[and][1][closedAt][exists]=false' \
  --data-urlencode 'depth=0'
```

### `sort`, `depth`, `limit`, `page`, `select`

| Parameter | Effect                                                                            |
| --------- | --------------------------------------------------------------------------------- |
| `sort`    | Field name; `-` prefix descends. Comma-separate for tie-breaks: `sort=kind,-name`.  |
| `depth`   | How many relationship levels to expand. `0` returns ids, `1` returns the documents. |
| `limit`   | Page size, default 10. `limit=0` disables paging and returns everything.            |
| `page`    | 1-based page number.                                                                |
| `select`  | `select[name]=true&select[symbol]=true` — return only those fields (plus `id`).      |

`depth=0` is the right default for a script. `depth=1` is what you want when you are about
to display something, and it is what the collections with a `join` field need for the join
to be populated at all.

Collections that are written by machines carry a `defaultSort` so an unsorted query is
still newest-first: `prices` and `fx-rates` sort `-fetchedAt`, `price-fetch-log` sorts
`-at`, `snapshots` sorts `-date`, `events` sorts `date` ascending.

```bash
# newest price per symbol, two symbols, one request
curl -sS -G -H "Authorization: users API-Key $PORTFOLIO_API_KEY" "$CMS/api/prices" \
  --data-urlencode 'where[symbol][in][]=AAPL' \
  --data-urlencode 'where[symbol][in][]=GC=F' \
  --data-urlencode 'sort=-fetchedAt' \
  --data-urlencode 'limit=5' \
  --data-urlencode 'depth=0'
```

### Pagination envelope

Every list response carries `totalDocs`, `totalPages`, `page`, `limit`, `hasNextPage`,
`hasPrevPage`, `nextPage`, `prevPage`, `pagingCounter`. `?limit=0&depth=0` is the cheapest
way to count a collection.

## Responses and errors

| Operation | Method and path                | Success body                              |
| --------- | ------------------------------ | ----------------------------------------- |
| List      | `GET /api/<slug>`              | `{docs, totalDocs, …}`                     |
| Read one  | `GET /api/<slug>/<id>`         | the document itself, unwrapped             |
| Create    | `POST /api/<slug>`             | `{"doc": {…}, "message": "… successfully created."}` |
| Update    | `PATCH /api/<slug>/<id>`       | `{"doc": {…}, "message": "Updated successfully."}` |
| Delete    | `DELETE /api/<slug>/<id>`      | `{"doc": {…}, "message": "Deleted successfully."}` |

There are **no globals**. `settings` was one until multi-tenancy: a Payload global is a
single document by definition, so per-account thresholds moved to the ordinary
[`user-settings`](#user-settings) collection. `GET /api/globals/settings` now answers
`{"message": "Route not found \"/api/globals/settings\""}`.

`POST` and `PATCH` bodies are JSON and need `Content-Type: application/json`. The only
exception is `artifacts`, which is multipart — see [its section](#artifacts).

| Status | Meaning                                                                       |
| ------ | ----------------------------------------------------------------------------- |
| 400    | Validation failure. The body names the field and quotes the rule. A query string with more than 50 `[in]` and `[not_in]` values in total is refused the same way; split the values into several requests. |
| 403    | No credential, bad credential, or an operation this role may not perform.      |
| 404    | `{"errors":[{"message":"Not Found"}]}` — unknown id or unknown route.          |
| 429    | A rate limit. On a `pat_` key, the body names which one and `Retry-After` says how long — see [Plans, limits and the meter](#plans-limits-and-the-meter). Otherwise it is the per-IP ceiling: wait a minute. |
| **500** | **Usually a unique-index violation, not a server fault.** See below.          |

A `400` may also be a **quota** refusal. One member may hold 20 accounts, 300 holdings,
200 research notes, 100 tags, 500 events, 20 policy documents, 50 documents and 10 API
keys, and 200 MB of uploads in total
with no single file over 25 MB. The body says so in a sentence
(`You have reached the limit of 20 accounts on this account…`). Only creates are refused;
updates and deletes are never blocked. The **owner** has every one of these ceilings
multiplied by ten and is bound by them; only the `agent` identity is exempt.

One quota is not create-only: a member may keep a `quoteSymbol` on at most 100 research
notes, and the check runs on any write that sets the field from empty to non-empty,
create or update. Changing a symbol on a note that already has one is always allowed,
because it adds nothing to the price worker's per-run fetch count. Clearing the field
frees a slot.

A validation error looks like this (a price-feed holding posted without a symbol):

```json
{"errors":[{"name":"g3","data":{"collection":"holdings",
  "errors":[{"message":"A price-feed holding needs a symbol.","path":"symbol"}]},
  "message":"The following field is invalid: symbol"}]}
```

`"name": "g3"` is the minified class name of Payload's `ValidationError` in the production
bundle. Match on the status code and on `errors[].data.errors[]`, never on `name`.

**The 500 gotcha.** `prices` is unique on `[symbol, fetchedAt]`, `fx-rates` on
`[base, quote, fetchedAt]`, `snapshots` on `date`, `tags` on `name`. Payload surfaces a
violation from the D1 driver as a bare `HTTP 500 {"errors":[{"message":"Something went
wrong."}]}` — indistinguishable at the call site from a genuine fault. Write defensively:
read the latest row first and skip the write if your timestamp is not strictly newer. That
is exactly what `apps/prices` does, and why it can run 96 times a day without fighting its
own indexes.

## Collection reference

Eighteen collections and no globals. Fields marked **req** are required. Any field not listed
does not exist; `id`, `createdAt` and `updatedAt` are added to every document by Payload
and are not writable.

Currency fields everywhere take one of: `EUR` `USD` `GBP` `RON` `CHF` `JPY` `CAD` `AUD`
`SEK` `NOK` `DKK` `PLN` `HUF` `CZK`. Adding one means editing `CURRENCY_CODES` in
`packages/shared/src/types.ts` — a value outside the list is rejected.

**Money is always a group**, never a loose pair: `{amount, currency, asOf}`. A group-level
validation rejects an amount with no currency, because an amount that cannot be converted
or totalled is worse than no amount at all:

```
HTTP 400 … "A manually valued holding needs a currency." path: manualValue.currency
```

`asOf` matters: `manualValue.asOf` is what `user-settings.manualValueStaleAfterDays` is measured
against, and a manual value with no date is reported as `undated-manual-value` rather than
being guessed at.

**Every tenant collection carries an `owner`** — `accounts`, `holdings`, `snapshots`,
`tags`, `research`, `checklist-templates`, `artifacts`, `events`, `policies`, `alerts`,
`alert-events`, `user-settings` and `api-keys`. It is a required relationship to `users`, it is stamped
server-side from your own credential, and it is immutable after create. It is omitted from
the field tables below because you never send it and cannot change it. `prices`, `fx-rates`
and `price-fetch-log` have no `owner`: they are shared.

### accounts

Where things are custodied.

| Field         | Type     | Notes                                                        |
| ------------- | -------- | ------------------------------------------------------------ |
| `name`        | text     | **req**                                                      |
| `type`        | select   | **req**, default `broker`. `broker` `bank` `cash` `property` `commodity` `other` |
| `institution` | text     |                                                              |
| `currency`    | select   | **req**. The currency the account is denominated in.          |
| `archived`    | checkbox | default `false`. This is how an account is closed, and it closes the open holdings in it. |
| `notes`       | textarea |                                                              |

```bash
curl -sS -X POST "$CMS/api/accounts" \
  -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"name":"Interactive Brokers","type":"broker","currency":"EUR"}'
```

**Deleting an account releases its holdings.** The `holdings.account_id` foreign key is
`ON DELETE SET NULL`, so the positions survive the account and become held directly
(`account: null`) — nothing is orphaned and no history is lost. Set `archived: true`
instead when the account itself is worth keeping; archived accounts and their holdings stay
queryable.

**Archiving an account closes the holdings in it.** The save that sets `archived: true`
stamps every open holding the account owns with that instant as its `closedAt`, so those
positions leave the current totals and stay for history — money is never left counted inside
a container that has been closed. The answer's `doc` carries a `closedHoldings` count for
that one save; it is not a field and no later read returns it. Unarchiving reopens nothing:
clear `closedAt` on each holding that is genuinely open again. While an account is archived,
a write that would leave a holding open in it — creating one there, moving one in, or
clearing `closedAt` — is refused with a `400`.

### holdings

The positions. Versioned — every save keeps a revision.

| Field            | Type         | Notes                                                    |
| ---------------- | ------------ | -------------------------------------------------------- |
| `name`           | text         | **req**                                                  |
| `account`        | relationship | Optional, → `accounts` (send the numeric id). `null` means held directly. |
| `kind`           | select       | **req**, default `stock`. `stock` `etf` `fund` `bond` `crypto` `cash` `real-estate` `gold` `other` `liability`. Every value but the last is an asset. |
| `valuation`      | select       | **req**, default `manual`. `price-feed` or `manual`      |
| `lifecycle`      | select       | **req**, default `active`. `active` `suspended` `delisted` |
| `lifecycleChangedAt` | date     | Server-stamped on transition. Read-only — sending it does nothing. |
| `symbol`         | text         | `price-feed` only, and **required** there                |
| `unitMultiplier` | number       | `price-feed` only. Default `1`, min `0.000001`           |
| `quantity`       | number       | **req**, default `1`, min `0`                            |
| `costBasis`      | money group  | `{amount, currency, asOf}`. Total paid, not per unit. Never negative. |
| `manualValue`    | money group  | `manual` only, and **required** there. Never negative — on a `liability` it is the positive balance owed. |
| `closedAt`       | date         | Set to retire the position. Kept for history, excluded from totals. |
| `notes`          | textarea     |                                                          |

`valuation` is the single switch that decides how a holding is valued, and it is
**authoritative**: the `beforeValidate` hook that reads it clears whichever of `symbol` and
`manualValue` the chosen mode does not use, in the same write. Turning a manual holding into
a price-feed one is therefore one PATCH naming the symbol, and the reverse is one PATCH
naming the amount — the row keeps its id, account, quantity, multiplier, cost basis, notes
and version history either way. There is no state in which a holding must be replaced to
change how it is valued.

`kind: liability` is what is **owed** — a mortgage, a loan, a card balance. It is valued by
hand (`valuation: price-feed` on a liability is refused: nothing prices a mortgage), its
`manualValue.amount` is the **positive** balance outstanding, and net worth subtracts it. No
amount on a holding may be negative: a negative `manualValue.amount` or `costBasis.amount` is
refused with prose pointing here. A debt entered as a negative asset totals correctly and
poisons every share derived from the total.

| Body                                                     | Result                                              |
| --------------------------------------------------------- | --------------------------------------------------- |
| `valuation: price-feed`, no `symbol`                      | 400 "A price-feed holding needs a symbol."          |
| `valuation: price-feed` + `symbol`, stored `manualValue`  | 200, and the manual value is cleared                |
| `valuation: price-feed`, with a **new** `manualValue.amount` | 400 "must not carry a manual value"              |
| `valuation: manual`, no `manualValue.amount`              | 400 "needs an amount"                               |
| `valuation: manual`, no `manualValue.currency`            | 400 "needs a currency"                              |
| `valuation: manual` + `manualValue`, stored `symbol`      | 200, and the symbol is cleared                      |
| `valuation: manual`, with a **new** `symbol`              | 400 "must not carry a symbol"                       |

Only a genuine contradiction is refused, and "genuine" is measured against what is stored: a
request is contradicting the mode it declares when it sends a `manualValue.amount` that
differs from the stored one alongside `valuation: price-feed`, or a `symbol` that differs
from the stored one alongside `valuation: manual`. Restating what is already there is the
leftover the switch is there to clear, not a second opinion about the mode. Every refusal is
thrown in `beforeValidate`, before any row is touched: a rejected write — including one
rejected because the new symbol is one no price source recognises — leaves the holding
exactly as it was.

`lifecycle` is a separate axis: `valuation` says where the number comes from, `lifecycle`
says what the security is doing. `active` behaves as it always has. `suspended` keeps valuing
the position from its last quote and keeps refreshing it, adding a `suspended` issue.
`delisted` takes the stored quote out of net worth altogether — a price-feed holding then
reports `value: null` with a `delisted-unvalued` issue, distinct from both `stale-price` and
`missing-price`, and its symbol drops out of the refresh unless another holding still has it
active. The symbol stays on the row and is *not* revalidated against the price sources while
the holding is delisted. To record a terminal value, switch the same row to
`valuation: manual` with a `manualValue` — `0` included — and the issue clears, because a
manual holding is valued by its amount whatever its lifecycle says.

```bash
curl -X PATCH "$CMS/api/holdings/12" -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' -d '{"lifecycle":"delisted"}'

curl -X PATCH "$CMS/api/holdings/12" -H "Authorization: Bearer $KEY" \
  -H 'Content-Type: application/json' \
  -d '{"valuation":"manual","manualValue":{"amount":0,"currency":"EUR"}}'
```

Nothing infers `lifecycle` — not a failed fetch, not an empty chain, not an old quote. A
provider outage is indistinguishable from a delisting at the point of a failed fetch, so the
field has exactly one author: the caller. `lifecycleChangedAt` inverts that — it is written by
the server on every save and is **discarded on input, on every request, whether or not the
lifecycle moved**. Sending it changes nothing: a save that moves the lifecycle stamps the
server clock, and one that does not keeps whatever was already stored.

**A money group is cleared by sending `null`**, or by sending its fields as null:
`"manualValue": null` and `"manualValue": {"amount": null, "currency": null, "asOf": null}`
mean the same thing on the wire. Omitting the group leaves the stored value alone — Payload
merges the stored document into a PATCH before validation, which is exactly why the switch
has to do the clearing itself rather than reading an omission as an intention.

`unitMultiplier` is `value = price × quantity × unitMultiplier`. It exists because quantity
and feed units disagree more often than not: 100 **grams** of gold against the
USD-per-**troy-ounce** `GC=F` feed needs `0.0321507`; ordinary shares need `1`. The `min` is
deliberately above zero — a zero multiplier turns a real position into a convincing `0.00`
and quietly shrinks net worth.

```bash
# create a price-feed holding
curl -sS -X POST "$CMS/api/holdings" \
  -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"name":"Vodafone Group","account":1,"kind":"stock","valuation":"price-feed",
       "symbol":"VOD.L","quantity":10,
       "costBasis":{"amount":1000,"currency":"GBP","asOf":"2026-08-01T00:00:00.000Z"}}'

# create a manually valued holding
curl -sS -X POST "$CMS/api/holdings" \
  -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"name":"Apartment Cluj","account":5,"kind":"real-estate","valuation":"manual",
       "quantity":1,
       "manualValue":{"amount":140000,"currency":"EUR","asOf":"2026-08-01T00:00:00.000Z"}}'

# every open position
curl -sS -G -H "Authorization: users API-Key $PORTFOLIO_API_KEY" "$CMS/api/holdings" \
  --data-urlencode 'where[closedAt][exists]=false' \
  --data-urlencode 'depth=0' --data-urlencode 'limit=100'

# switch a manual holding onto a price feed — the stale manual value goes with the switch
curl -sS -X PATCH "$CMS/api/holdings/8" \
  -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"valuation":"price-feed","symbol":"VOD.L"}'

# and back again — the symbol goes with this one
curl -sS -X PATCH "$CMS/api/holdings/8" \
  -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"valuation":"manual",
       "manualValue":{"amount":140000,"currency":"EUR","asOf":"2026-08-01T00:00:00.000Z"}}'

# close a position
curl -sS -X PATCH "$CMS/api/holdings/8" \
  -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"closedAt":"2026-08-01T00:00:00.000Z"}'
```

Version history is at `GET /api/holdings/versions?where[parent][equals]=<id>` (and the same
for `research` and `policies`).

### snapshots

One row per UTC day **per account**, written by `apps/prices`. This is the history behind
the chart.

**The row for the current day is a rolling one.** Every successful run rewrites it, so it
holds the portfolio as the last run valued it — not as it stood at midnight, and not as it
stood at any fixed hour. `date` is a midnight-truncated **key**, never an observation time;
`updatedAt` is when that valuation was actually written. A consumer wanting a day move
therefore compares against the most recent row whose `date` is an **earlier** day, and
labels it with that row's `updatedAt`. `previousDayClose` and `dailyMovement` in
`packages/shared` are that rule, shared by the dashboard and the MCP so the two cannot
disagree. Reading the current day's row as a baseline gives a delta since the last price
refresh — about fifteen minutes — and folds anything created today into both sides of it.

| Field           | Type     | Notes                                                        |
| --------------- | -------- | ------------------------------------------------------------ |
| `date`          | date     | **req**, truncated to midnight UTC on save. Unique per account, not globally: the index is `(owner, date)`. |
| `baseCurrency`  | select   | **req**. The base in force when the snapshot was taken.       |
| `totalValue`    | number   | **req**. Net worth in `baseCurrency`, closed positions excluded. |
| `valuedCount`   | number   | Open holdings that carried a value that day.                  |
| `unvaluedCount` | number   | Open holdings that could not be valued.                       |
| `breakdown`     | json     | The whole `NetWorthBreakdown`, per category and per holding.  |

**`date` truncates server-side.** Post `1990-01-02T14:32:00.000Z` and the stored document
reads `1990-01-02T00:00:00.000Z`. That is what makes the unique index mean "one per day"
over REST and not only in the admin — a second POST for the same day, whatever time it
carries, is a `HTTP 500` unique-index violation. Upsert instead: query the day, `PATCH` if
it exists.

The index is `(owner, date)`, so every account keeps its own series and two accounts both
have a row for today. A query for a day therefore needs the owner filter too when you are
reading with a cross-tenant credential — which is what `apps/prices` does.

```bash
curl -sS -G -H "Authorization: users API-Key $PORTFOLIO_API_KEY" "$CMS/api/snapshots" \
  --data-urlencode 'where[date][equals]=2026-08-01T00:00:00.000Z' \
  --data-urlencode 'depth=0'

# days the dashboard should draw as a gap rather than a dip
curl -sS -G -H "Authorization: users API-Key $PORTFOLIO_API_KEY" "$CMS/api/snapshots" \
  --data-urlencode 'where[unvaluedCount][greater_than]=0' \
  --data-urlencode 'depth=0'
```

### prices

The instrument price series. Rows are never rewritten except for `checkedAt` (see
[Staleness thresholds](operations.md#staleness-thresholds)).

| Field       | Type   | Notes                                                             |
| ----------- | ------ | ----------------------------------------------------------------- |
| `symbol`    | text   | **req**, indexed. Yahoo dialect: `AAPL`, `ASML.AS`, `GC=F`.        |
| `price`     | number | **req**                                                           |
| `currency`  | select | **req**                                                           |
| `source`    | select | `yahoo` `cnbc` `gold-api` `scrape` `manual`                        |
| `fetchedAt` | date   | **req**, indexed. The provider's quote time, not the write time.   |
| `checkedAt` | date   | **req**. The last refresh that confirmed the row. Defaults to the write time. |

**Unique on `[symbol, fetchedAt]`.** A duplicate is `HTTP 500`, not 400 — verified. Read
the latest row first:

```bash
curl -sS -G -H "Authorization: users API-Key $PORTFOLIO_API_KEY" "$CMS/api/prices" \
  --data-urlencode 'where[symbol][equals]=AAPL' \
  --data-urlencode 'sort=-fetchedAt' --data-urlencode 'limit=1' --data-urlencode 'depth=0'

curl -sS -X POST "$CMS/api/prices" \
  -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"symbol":"VOD.L","price":118.4,"currency":"GBP","source":"manual",
       "fetchedAt":"2026-08-01T16:35:00.000Z"}'
```

Currency here is the **major** unit. The LSE quotes in pence and the feeds report `GBp`;
`apps/prices` divides by 100 before writing. If you insert a row by hand, do the same.

### fx-rates

| Field        | Type   | Notes                                                             |
| ------------ | ------ | ----------------------------------------------------------------- |
| `title`      | text   | Computed on save (`EUR/GBP @ 1990-01-02`), read-only.              |
| `base`       | select | **req**                                                           |
| `quote`      | select | **req**                                                           |
| `rate`       | number | **req**. How many `quote` units one `base` unit buys.              |
| `source`     | select | `frankfurter` `er-api` `manual`                                    |
| `fetchedAt`  | date   | **req**. The provider's **value date**, part of the unique index.  |
| `checkedAt`  | date   | **req**. The last refresh that confirmed the rate. Defaults to the write time. |

**Unique on `[base, quote, fetchedAt]`** — a duplicate is `HTTP 500`. Using the value date
as identity is what makes 96 cron runs a day add at most one row per pair.

```bash
curl -sS -X POST "$CMS/api/fx-rates" \
  -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"base":"EUR","quote":"GBP","rate":0.8412,"source":"manual",
       "fetchedAt":"2026-08-01T00:00:00.000Z","checkedAt":"2026-08-01T10:00:00.000Z"}'
```

### price-fetch-log

The audit trail. Written by `apps/prices` when something happened worth recording — a price
written, a chain that failed, a rejected write or confirmation, a snapshot written over a less
degraded stored row, an aborted cron run — not on every symbol of every run. `apps/cms` writes
here too, with `source: "cms"`, when its check on `holdings.symbol` could not reach a price
source and let the write through unverified.

| Field     | Type     | Notes                                                        |
| --------- | -------- | ------------------------------------------------------------ |
| `title`   | text     | Computed (`AAPL yahoo ok 2026-08-01T01:42`), read-only.       |
| `symbol`  | text     | Indexed. Also carries pseudo-symbols: `RUN cron`, `SNAPSHOT <date>`, `FX <base>`. |
| `source`  | text     | **Free text**, deliberately not the `PRICE_SOURCES` vocabulary. |
| `ok`      | checkbox |                                                              |
| `message` | textarea |                                                              |
| `at`      | date     | Indexed. `defaultSort` is `-at`.                              |

**Any active account reads it; only a cross-tenant request writes it.** It moved off
`machineOnlyAccess` onto the same `marketDataAccess` rule `prices` and `fx-rates` use, so that
the MCP surface can answer *why* a holding reports `missing-price` — see `list_price_log`
above. Like the other two it carries no `owner` and is **not** filtered per tenant: a caller
reading it sees the deployment's fetch attempts, including symbols on rows that belong to
somebody else, so a symbol found here is no evidence of who holds it.

See [`operations.md`](operations.md#diagnosing-a-failing-symbol) for how to read it.

### tags

| Field  | Type   | Notes                                                        |
| ------ | ------ | ------------------------------------------------------------ |
| `name` | text   | **req**, **unique** (a duplicate is `HTTP 500`)               |
| `kind` | select | default `idea-source`. `idea-source` `theme` `other`          |
| `color`| text   | Optional six-digit hex with a leading `#`, e.g. `#3b82f6`     |

```bash
curl -sS -X POST "$CMS/api/tags" \
  -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"name":"semis","kind":"theme","color":"#3b82f6"}'
```

### research

The thesis notes. Versioned. The widest document in the system.

| Field            | Type          | Notes                                                         |
| ---------------- | ------------- | ------------------------------------------------------------- |
| `company`        | text          | **req**                                                       |
| `ticker`         | text          | Indexed. Display only — free text, never fetched.              |
| `quoteSymbol`    | text          | Indexed. The price-feed symbol, in Yahoo's dialect. A non-empty value is the opt-in: `prices` fetches a quote for it every run. Empty means no live quote. Capped at 100 non-empty values per member account. |
| `status`         | select        | **req**, default `watchlist`. `watchlist` `researching` `owned` `passed` |
| `tags`           | relationship  | → `tags`, `hasMany`. Send an array of ids.                     |
| `description`    | textarea      | One paragraph: what the business does.                         |
| `thesis`         | richText      | Lexical JSON — see below                                       |
| `bullCase`       | richText      | Lexical JSON                                                   |
| `bearCase`       | richText      | Lexical JSON                                                   |
| `intrinsicValue` | money group   | `{valuePerShare, currency, method, notes, asOf}`. `method`: `dcf` `multiples` `nav` `owner-earnings` `other`. `currency` is the note's unit of account for both the point estimate and the scenarios: `apps/web` writes it whenever `valuePerShare` **or** any scenario carries a value, and nulls it only when nothing is valued at all. |
| `scenarios`      | array         | Max 6. `[{name (req), valuePerShare, probabilityPct, note}]`. Values are in the `intrinsicValue` currency; no currency of their own, which is why a note valued only by its scenarios still carries `intrinsicValue.currency`. `probabilityPct` is bounded 0–100 per row but the **sum is not enforced** — `apps/web` normalises the expected value by whatever the probabilities sum to and says so on screen. |
| `buyZone`        | group         | `{low, high, currency, rationaleNote, derivedFromValue: {value, basis}, stale}`. The price range at which this note says the business is worth buying, per share. Either edge alone is a half-open range; either edge present makes `currency` required, and `low` must not sit above `high`. `derivedFromValue` and `stale` are **written by the CMS, never by you** — see below. |
| `revisionReason` | text          | One line on why the valuation moved. **The app's own write path** (`researchBody`, both research forms) sets it fresh on every save — null when the box was left empty — so a version saved through the app never inherits an older revision's reason. Any other writer must do the same: a `PATCH` that omits the field, or an admin-panel save that leaves the box as it was loaded, keeps the stored value and attaches it to the next version. Its only reader is the derived timeline below. |
| `expectedReturn` | group         | `{annualizedPct, horizonYears, notes}`                         |
| `checklistTemplate` | relationship | → `checklist-templates`, nullable. Which checklist the note answers. Filtered to templates the requester owns. |
| `checklistItems` | array         | Max 30. `[{key (req), label (req), checked, note}]` — the note's own copy, see below |
| `indicators`     | group         | `{pe, fcfYield, roic, debtToEbitda, revenueCagr5y, ownerEarningsYield}` |
| `updates`        | array         | `[{date (req), note (req), priceAtUpdate}]` — a running log     |
| `artifacts`      | join          | **Virtual and read-only.** The relation lives on `artifacts.research`. Needs `depth=1`. |

**The checklist is the note's own copy, not a pointer.** `checklistTemplate` records which
template the note answers; `checklistItems` carries the rows themselves, `label` and all.
Attaching a template copies its items in — that is `apps/web`'s job, in the write path, not
the CMS's: a `PATCH` that only sets `checklistTemplate` moves the pointer and leaves the rows
where they are. Editing a template afterwards never rewrites a note that already carries its
items, the way an invoice keeps the price it was written at.

`checklistItems` stands on its own: a note with no `checklistTemplate` keeps whatever rows it
has, so ad-hoc items are a first-class case rather than an escape hatch. `key` is what carries
a tick across a change of template — re-attaching, or switching to a template that asks the
same `key`, preserves that row's `checked` and `note` and starts every unfamiliar key clean.
Attaching a template with **no** items is the one exception: it leaves the rows alone rather
than deleting every answer on the note.

The score `apps/web` renders is `met of total`, where `total` is the number of rows the note
carries — not a constant. An unanswered item is a row with `checked: false`, and deleting it
raises the score rather than lowering it. Keep the rows a note was asked, even the ones it
failed.

**The buy zone is stamped with the valuation it was derived from.** A `beforeChange` hook
maintains the last two fields of the group on every save. When a save moves `low`, `high` or
`currency`, `derivedFromValue` is rewritten with the note's *effective* valuation at that
moment — `intrinsicValue.valuePerShare` when there is one, otherwise the probability-weighted
value of `scenarios` — and `stale` is cleared. When a save leaves the edges alone, the stored
stamp is compared with the current effective valuation and `stale` is set to whether they
differ. So a `PATCH` that raises `valuePerShare` and touches nothing else comes back with
`buyZone.stale: true`, and a note with no edges at all carries neither stamp nor flag.

**`stale` is writable by nobody** — not a member, not the owner, not the agent. Field access
denies create and update, and a value you send is *dropped during validation* rather than
rejected, so posting it is silently inert: the hook writes the real one afterwards. Clear it
by rewriting the range, or by re-posting `derivedFromValue` with the current effective
valuation, which is what the app's "Confirm the zone" action does. Until it is cleared,
`apps/prices` will not fire an `enters-buy-zone` alert against that zone.

```bash
curl -sS -X PATCH "$CMS/api/research/1" \
  -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"buyZone":{"low":900,"high":1000,"currency":"EUR",
       "rationaleNote":"A third under the base case, and under 20× owner earnings."}}'
```

```
HTTP 400 … "A buy zone needs a currency — a price range without one cannot be compared
with a quote." path: buyZone
HTTP 400 … "The low edge of the buy zone must not sit above the high edge." path: buyZone
```

**The valuation timeline is derived, not stored.** There is no revision collection and no
column recording the history of a value. `apps/web` reads
`GET /api/research/versions?where[parent][equals]=<id>&where[version.owner][equals]=<owner>&sort=-updatedAt&limit=100`,
**paging until `hasNextPage` is false** (up to 20 pages, 2000 versions — beyond that the page
says so on screen rather than drawing a history that silently starts mid-life; every write to
a note makes a version, not only a valuation edit, so the cap is reachable),
walks the versions oldest-first, and takes each one's effective valuation as
`intrinsicValue.valuePerShare`, falling back to the probability-weighted value of `scenarios`
where there is no point estimate. A version whose effective value equals the previous one's
is not a revision and is dropped, along with whatever `revisionReason` it carried — which is
why the write rule above matters: a reason only ever describes the save that moved the number.
Versions predating the `revisionReason` column simply read as no reason given. Nothing about
this needs a schema change, and turning versions off would take the feature with it.

The same page draws the price series behind it from
`GET /api/prices?where[symbol][equals]=..&where[fetchedAt][greater_than_equal]=..&sort=-fetchedAt&limit=1000`,
paged **newest-first** until the window is covered (up to 12 pages), then downsampled to the
last row of each UTC day, over a window running from 30 days before the first revision to now
and never more than 365 days back. The sort direction is load-bearing: `prices` gains a row
per symbol per refresh and is never pruned, so an ascending single page would return the
oldest few days of the window and drop everything since. If the cap is ever reached it is the
newest rows that survive, which is the end the anchoring detector reads.

The series is used **only when every row's `currency` equals the note's
`intrinsicValue.currency`** — the same comparability test the margin-of-safety and scenario
figures apply. A note valued in EUR whose `quoteSymbol` quotes in USD, or a symbol whose
source changed unit mid-history (GBp → GBP), draws no price line at all rather than two
scales on one axis, and the anchoring flag stays silent for it.

```bash
curl -sS -X POST "$CMS/api/research" \
  -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"company":"ASML Holding","ticker":"ASML","quoteSymbol":"ASML.AS","status":"researching",
       "description":"Sole supplier of EUV lithography systems.",
       "checklistItems":[{"key":"durableMoat","label":"Durable moat","checked":true,
                         "note":"Only EUV vendor."}],
       "intrinsicValue":{"valuePerShare":1200,"currency":"EUR","method":"dcf"},
       "expectedReturn":{"annualizedPct":11,"horizonYears":5},
       "indicators":{"pe":18.2,"roic":21},
       "updates":[{"date":"2026-08-01T00:00:00.000Z","note":"First pass.","priceAtUpdate":1434.2}]}'

# the ledger the web app renders
curl -sS -G -H "Authorization: users API-Key $PORTFOLIO_API_KEY" "$CMS/api/research" \
  --data-urlencode 'where[status][equals]=watchlist' \
  --data-urlencode 'depth=1' --data-urlencode 'limit=50'
```

**Rich text is Lexical JSON**, not markdown and not HTML. The minimum viable document is a
root with paragraph children:

```bash
curl -sS -X PATCH "$CMS/api/research/1" \
  -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"thesis":{"root":{"type":"root","format":"","indent":0,"version":1,"direction":"ltr",
        "children":[{"type":"paragraph","format":"","indent":0,"version":1,"direction":"ltr",
          "textFormat":0,"children":[
            {"type":"text","text":"One paragraph of thesis.","format":0,"style":"",
             "mode":"normal","detail":0,"version":1}]}]}}}'
```

Every key above is required by the Lexical schema; omitting `version` or `format` gets you
a document the editor cannot open. Repeat the `paragraph` node per paragraph. `format` on a
text node is a bitfield (1 bold, 2 italic, 4 strikethrough, 8 underline, 16 code…). The
front-end renderer (`apps/web/app/components/richtext.tsx`) covers paragraphs, headings,
lists, quotes, rules and links, and degrades an unknown node to its children rather than
dropping it.

### checklist-templates

The tests an account asks of every business. **Not versioned** — a template is a form, and
the answers live on the notes that copied it.

| Field         | Type     | Notes                                                          |
| ------------- | -------- | -------------------------------------------------------------- |
| `name`        | text     | **req**                                                        |
| `description` | textarea | One paragraph: the reading this checklist belongs to.           |
| `items`       | array    | Max 20. `[{key (req), label (req), hint}]`                      |

`key` is the item's identity and `label` is its wording. They are separate because a note
carries ticks by `key`: rewording an item leaves the ticks where they are, and renaming its
`key` starts the item afresh. `apps/web` derives a camel-cased `key` from the label when one
is not given, and numbers any repeat — typed by hand or derived — into `moat`, `moat2`, so
one template never posts two items under one key. The API itself does not enforce that: two
items sharing a key attach as one row and the second one's answer wins.

`hint` stays with the template. It is a note to yourself about what the item is asking,
readable while you edit the template; a research note copies `{key, label}` only, so the
hint never appears beside the tick.

A new account is seeded with two starter templates — "Quality compounder" and
"Downside-first" — the moment it is first verified and active. They live in
`packages/shared/src/checklists.ts` so `apps/cms` (seeding at provisioning) and `apps/web` (the
"add the starter templates" button on the empty templates screen) cannot drift apart.
Accounts provisioned before the templates existed
are never back-seeded; the empty state offers the same two.

Deleting a template does **not** touch the notes that answer it: `research.checklistTemplate`
is `ON DELETE SET NULL`, and the copied `checklistItems` stay exactly as they were.

```bash
curl -sS -X POST "$CMS/api/checklist-templates" \
  -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"name":"Quality compounder","description":"What a business has to demonstrate.",
       "items":[{"key":"durableMoat","label":"Durable moat"},
                {"key":"highRoic","label":"High ROIC"}]}'
```

### policies

The methodology document: how this account decides, kept apart from any one company.
Versioned — every save keeps the text it replaced.

| Field    | Type     | Notes                                                                |
| -------- | -------- | -------------------------------------------------------------------- |
| `title`  | text     | **req**                                                              |
| `body`   | richText | Lexical JSON, same shape as `research.thesis`                        |
| `status` | select   | **req**, default `draft`. `draft` `current` `archived`               |

**One document per account is `current`, and the collection enforces it.** Saving a policy
with `status: current` archives every *other* policy of the same owner that was current, in
an `afterChange` hook. It is a read-then-write, not a lock: two writes racing each other can
both believe they were the only current document, and the next save of either one settles it.
Payload's own draft system is deliberately **not** enabled — `_status` would gate reads and
mean a second, parallel notion of published, which is what `status` already is.

An account is seeded with one `current` policy titled "Investment methodology" the moment it
is first verified and active, carrying the skeleton headings (Purpose, Principles, Circle of competence,
Valuation rules, Position sizing, Sell rules, Review cadence) and one line of guidance under
each. The skeleton itself lives in `packages/shared/src/policy.ts` so `apps/cms` (seeding)
and `apps/web` (the "start from the skeleton" button) cannot drift apart.

```bash
# the current document
curl -sS -G -H "Authorization: users API-Key $PORTFOLIO_API_KEY" "$CMS/api/policies" \
  --data-urlencode 'where[status][equals]=current' --data-urlencode 'depth=0'

# a new revision, which archives whichever document was current
curl -sS -X POST "$CMS/api/policies" \
  -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"title":"Investment methodology, 2027","status":"current"}'

# what it used to say
curl -sS -G -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  "$CMS/api/policies/versions" \
  --data-urlencode 'where[parent][equals]=1' --data-urlencode 'sort=-updatedAt'
```

A version row is `{id, parent, version: <the whole document as it then was>, createdAt,
updatedAt, latest}`. The endpoint is tenant-scoped by `access.readVersions` (see the auth
section above); `apps/web` additionally reads the parent through the requester's own session
first — a stranger's policy is a `404` before the versions query runs — and pins
`where[version.owner][equals]` on the query. Both of those are belt to the guard's braces:
the query parameter is a filter, not a boundary.

### artifacts

Uploaded documents, stored in R2. **The only collection that is not JSON.**

| Field      | Type         | Notes                                                        |
| ---------- | ------------ | ------------------------------------------------------------ |
| `type`     | select       | **req**. `annual-report` `quarterly-report` `dcf` `news` `transcript` `presentation` `other` |
| `research` | relationship | → `research`. Leave empty for unfiled material.               |
| `year`     | number       | 1900–2200. The fiscal year the document covers.               |
| `notes`    | textarea     |                                                              |

Payload adds `filename`, `mimeType`, `filesize`, `url`, `width`, `height`, `thumbnailURL`.
`url` is **absolute** — `https://cms.portofoliu.app/api/artifacts/file/<name>`
— because the config sets `serverURL`. `apps/web`'s download proxy only follows a URL whose
origin equals `CMS_ORIGIN`, so the two constants have to stay equal.

Uploads are `multipart/form-data` with exactly two parts: the binary under **`file`**, and
every other field as one JSON blob under **`_payload`**.

```bash
curl -sS -X POST "$CMS/api/artifacts" \
  -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  -F 'file=@./asml-2025-annual-report.pdf;type=application/pdf' \
  -F '_payload={"type":"annual-report","research":1,"year":2025,"notes":"Filed from the CLI."}'
```

Allowed MIME types: `application/pdf`, `.xlsx`, `.xls`, `.docx`, `.doc`, `text/csv`,
`text/plain`, `text/html`, `image/png`, `image/jpeg`. Anything else is a 400:

```
HTTP 400 … "Invalid file type: 'application/octet-stream'" path: mimeType
```

Downloading needs the same credential — these files are private:

```bash
curl -sS -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  -o report.pdf "$CMS/api/artifacts/file/asml-2025-annual-report.pdf"
```

Unauthenticated, that path is `HTTP 403`. Deleting the document deletes the R2 object with
it. In the browser, `apps/web` proxies downloads through `/artifacts/:id/file` so no R2 URL
is ever handed out.

### alerts

A standing question about a price. `apps/prices` evaluates every active one on each run and
writes an `alert-events` row when it fires.

| Field           | Type         | Notes                                                     |
| --------------- | ------------ | --------------------------------------------------------- |
| `research`      | relationship | → `research`. **Exactly one** of this and `holding`.       |
| `holding`       | relationship | → `holdings`. The symbol comes off the holding's price feed. |
| `rule`          | select       | **req**, default `enters-buy-zone`. `enters-buy-zone` `crosses-above` `crosses-below` `day-move-exceeds-pct` |
| `threshold`     | number       | The price to cross, or the percentage move. Required by every rule but `enters-buy-zone`, which refuses one. |
| `currency`      | select       | Required by `crosses-above` and `crosses-below`; refused by the other two. |
| `active`        | checkbox     | default `true`, indexed. Only active rules are evaluated.  |
| `cooldownHours` | number       | **req**, default `168` (a week), min `1`.                  |
| `lastFiredAt`   | date         | Read-only. Stamped by the prices worker; a member may not write it, because moving it would reset the cooldown. |

Capped at **50 rules per account**. Deleting a research note or a holding deletes the alerts
that watched it.

Every rule fires on a **crossing**, not on a state: the price has to arrive from the other
side of the line since the previous evaluation. A price that is merely below your threshold
fires nothing; falling through it does. The refusals:

| Body                                              | Result                                              |
| ------------------------------------------------- | --------------------------------------------------- |
| neither `research` nor `holding`                   | 400 "An alert watches something"                    |
| both `research` and `holding`                      | 400 "An alert watches one thing"                    |
| `crosses-above` with no `threshold`                | 400 "needs a number to compare against"             |
| `enters-buy-zone` with a `threshold`               | 400 "reads the zone written on the research note"   |
| `day-move-exceeds-pct` with `threshold: 0`         | 400 "has to be greater than zero"                   |
| `crosses-above` with `threshold: -5`               | 400 "has to be greater than zero"                   |
| `crosses-below` with no `currency`                 | 400 "needs the currency that price is quoted in"    |
| `day-move-exceeds-pct` with a `currency`           | 400 "compares a percentage, which no currency applies to" |

```bash
# watch the buy zone on a note
curl -sS -X POST "$CMS/api/alerts" \
  -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"research":1,"rule":"enters-buy-zone"}'

# and a price line, quoted in the same currency the symbol is
curl -sS -X POST "$CMS/api/alerts" \
  -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"research":1,"rule":"crosses-below","threshold":900,"currency":"EUR",
       "cooldownHours":24}'

# pause one without losing it
curl -sS -X PATCH "$CMS/api/alerts/3" \
  -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  -H 'Content-Type: application/json' -d '{"active":false}'
```

### alert-events

What a rule did, and the account's unread list. **Machine-written**: `create` is refused to
members, and every field but `acknowledgedAt` is writable only by the owner and the agent.

| Field            | Type         | Notes                                                    |
| ---------------- | ------------ | -------------------------------------------------------- |
| `alert`          | relationship | → `alerts`, nullable. Deleting the rule leaves the event standing. |
| `firedAt`        | date         | **req**, indexed. `defaultSort` is `-firedAt`.            |
| `message`        | text         | **req**. One human sentence, written when the rule fired. |
| `price`          | number       | The price that tripped it.                                |
| `currency`       | select       |                                                          |
| `acknowledgedAt` | date         | The only field a member may write. Setting it clears the row from the dashboard inbox. |

`message` is a snapshot, not a template: it still reads correctly years later, after the rule
that produced it has been reworded or deleted. That is also why nothing cascades from a
deleted rule to its events.

```bash
# the inbox query the dashboard makes
curl -sS -G -H "Authorization: users API-Key $PORTFOLIO_API_KEY" "$CMS/api/alert-events" \
  --data-urlencode 'where[acknowledgedAt][exists]=false' \
  --data-urlencode 'sort=-firedAt' --data-urlencode 'limit=5' --data-urlencode 'depth=0'

# clear one
curl -sS -X PATCH "$CMS/api/alert-events/12" \
  -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"acknowledgedAt":"2026-08-05T09:00:00.000Z"}'
```

`apps/prices` deletes acknowledged events 90 days after they fired. An unacknowledged one is
never pruned.

### events

The calendar. Earnings, ex-dividend dates, AGMs, self-imposed checkpoints.

| Field      | Type         | Notes                                                        |
| ---------- | ------------ | ------------------------------------------------------------ |
| `title`    | text         | **req**                                                      |
| `date`     | date         | **req**, indexed, truncated to midnight UTC on save           |
| `type`     | select       | **req**. `earnings` `ex-dividend` `agm` `guidance` `checkpoint` `macro` `custom` |
| `holding`  | relationship | → `holdings`                                                 |
| `research` | relationship | → `research`                                                 |
| `notes`    | textarea     |                                                              |
| `done`     | checkbox     | default `false`                                              |

Two hooks:

- **`date` truncates to midnight UTC.** `2026-11-20T22:30:00.000Z` is stored as
  `2026-11-20T00:00:00.000Z`. An event is a whole-day marker, and the admin's day-only
  picker sends local midnight — which is the previous day for anywhere east of UTC. The
  truncation is what makes the month a reader sees the month that was picked.
- **`earnings`, `ex-dividend`, `agm` and `guidance` must be linked** to a holding or a
  research note. An event of one of those types belongs to something:
  ```
  HTTP 400 … "An event of type \"earnings\" belongs to something — link a holding or a
  research note." path: type
  ```
  `checkpoint`, `macro` and `custom` are free-standing.

```bash
curl -sS -X POST "$CMS/api/events" \
  -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"title":"ASML Q3 2026 earnings","date":"2026-10-15","type":"earnings","research":1}'

curl -sS -G -H "Authorization: users API-Key $PORTFOLIO_API_KEY" "$CMS/api/events" \
  --data-urlencode 'where[done][equals]=false' \
  --data-urlencode 'sort=date' --data-urlencode 'depth=1'
```

Rows written before the truncation hook existed keep their original time-of-day — do not
assume every stored `date` is midnight when you group by day.

### users

| Field          | Type     | Notes                                                        |
| -------------- | -------- | ------------------------------------------------------------ |
| `email`        | email    | **req**. Managed by Payload's auth.                           |
| `password`     | —        | Write-only, on create and on `/api/users/:id` by self or owner. |
| `name`         | text     |                                                              |
| `role`         | select   | **req**, default `member`. `owner`, `agent` or `member`. **Only an owner may write it.** |
| `status`       | select   | **req**, default `active`. `active` or `suspended`. **Only an owner may write it.** Nothing works unless `active`. |
| `suspendedAt`  | date     | Written by a hook. Set when the account is suspended, cleared when it is active again. The account is deleted 12 months after it. |
| `verificationRequestedAt` | date | Owner-only. When the last confirmation link was sent. A link works for 24 hours. |
| `_verified`    | boolean  | Read-only. Set by `/api/users/complete-signup`.               |
| `enableAPIKey` | checkbox | Readable only by the user itself; writable only by an owner.   |
| `apiKey`       | text     | Readable only by the user itself; writable only by an owner.   |

**A personal key reads its own row and writes nothing here.** `access.update`, `delete` and
`unlock` on `users` are wrapped so that a key-authenticated request is refused whatever its
scope, which is what stops a `read-write` key changing the password on the account it
belongs to, or deleting it. `enableAPIKey` and `apiKey` above are the *built-in* key and
remain owner-only; minting a personal key touches no field on this collection.

See [Roles and statuses](#roles-and-statuses). Creating a machine user is an owner-only
operation:

```bash
curl -sS -X POST "$CMS/api/users" \
  -H "Authorization: users API-Key $OWNER_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"email":"agent2@portfolio.local","password":"<generated>","role":"agent",
       "status":"active","name":"Research agent","enableAPIKey":true,"apiKey":"<uuid>"}'
```

`status` matters there: a machine user set to `suspended` authenticates fine and is then
refused by every collection, which looks exactly like a broken API key.

#### Downloading a copy of the account

`GET /api/users/export` answers `application/zip`: `account.json`, one
`records/<collection>.json` for each of the fourteen tenant collections, one
`versions/<collection>.json` for `holdings`, `research` and `policies`, the uploaded documents
under `files/` with `files.json` saying where each landed, and a `README.txt`. It is built on
request and not stored.

Only a signed-in human may call it, for its own account. A personal API key and the `agent`
identity get `403`, and no session gets `401`. The path is under `/api/users/`, which the
public API refuses, so the way in is **Download my data** in the web app's Settings
(`/settings/export`), limited to two downloads a minute per account.

#### Deleting a user erases everything it owns

`DELETE /api/users/:id` is a **hard delete of the whole tenant**, run immediately and with no
grace period. A `beforeDelete` hook empties all fourteen tenant collections —
`api-key-usage`, `api-keys`, `alert-events`, `alerts`, `artifacts`, `events`, `snapshots`,
`holdings`, `research`, `policies`, `checklist-templates`, `tags`, `accounts`,
`user-settings`, in that order — and
then the user row goes. Version history goes with it for the three versioned collections, `research`,
`policies` and `holdings`.

**The R2 objects behind `artifacts` go in the same erasure.** The hook lists the account's
filenames before the rows go, deletes the objects in one batched call, and checks each one
afterwards. A file R2 still holds is named in the log line below.

Nothing is recoverable from the live database afterwards. The nightly dumps in R2 and D1
Time Travel still hold copies until they age out. The erasure is recorded in a ledger outside
the database, and every account it names is erased again if one of those copies is ever
restored; see [`docs/operations.md`](./operations.md).

Who may call it:

| Caller | Answer |
| --- | --- |
| An owner | Any user. |
| An active member | Only its own id. Another id answers `404`, not `403`. |
| The `agent` identity | `403`. Machine identities are removed by the operator. |
| A suspended account | `403`, its own id included. The daily purge deletes it 12 months after suspension. |

```bash
# The account signed in here, and nothing else.
curl -sS -X DELETE "$CMS/api/users/$MY_ID" -H "Authorization: users API-Key $MY_API_KEY"
```

Three refusals are worth knowing before scripting against this:

- **There is no bulk delete on `users`.** `DELETE /api/users?where=…` answers `400` with
  `"Accounts are deleted one at a time…"`, whoever asks. Payload runs each doc's
  `beforeDelete` chain concurrently and the D1 adapter opens no transaction, so on the bulk
  path every `refuseLastOwner` would count the other owners as still present and none would
  fire. Name one id in the path.
- **The last account that can administer the deployment is not deletable.** Deleting an
  active `owner` while no *other* active owner exists answers `400` with
  `"This is the only account that can administer this deployment, so it cannot be deleted.
  Promote another account to owner first."` A suspended owner does not count as a replacement.
- **The delete is not atomic and does not roll back.** If a collection is somehow left with
  rows, versions or files, the CMS logs
  `{"msg":"account erasure left data behind…","survivors":[…],"versions":[…],"files":[…]}` —
  naming the collection, the count and the surviving ids — and completes the delete
  anyway, a live account over an emptied portfolio being the worse outcome. Those rows are
  then orphans (`owner` is `ON DELETE SET NULL`), findable with `?where[owner][exists]=false`
  or by the ids in the log line.

`apps/web` exposes this at the bottom of `/settings`, confirmed by typing the account's own
email address, and clears the session cookie on success.

#### Deleting unused accounts

`POST /api/account-retention/purge` takes no body. Only the `agent` identity may call it;
everybody else gets `403`. It removes:

- every member whose address was never confirmed 7 days after signup, in one statement — such
  an account was never provisioned and owns no row;
- up to ten suspended members a call whose `suspendedAt` is older than 12 months, through the
  same erasure as `DELETE /api/users/:id`.

It answers
`{"unconfirmed":<n>,"erased":[<ids>],"failed":[{"userId":…,"error":"…"}],"remaining":<n>}`, with
`200`, or `207` when any one erasure failed. `portfolio-prices` calls it once a day; see
[`docs/operations.md`](./operations.md).

### user-settings

One row per account, provisioned the first time the account is verified and active. Replaced the `settings`
global, which could only ever hold one account's numbers.

| Field                       | Type   | Default | Notes                                          |
| --------------------------- | ------ | ------- | ---------------------------------------------- |
| `owner`                     | rel → users | the caller | **req**, unique. Stamped server-side.     |
| `baseCurrency`              | select | `EUR`   | **req**. Every total is converted into this.    |
| `priceStaleAfterMinutes`    | number | `120`   | **req**, min 1. See [Staleness thresholds](operations.md#staleness-thresholds). |
| `fxStaleAfterHours`         | number | `36`    | **req**, min 1. See [Staleness thresholds](operations.md#staleness-thresholds). |
| `manualValueStaleAfterDays` | number | `180`   | **req**, min 1                                  |
| `ledgerUpsideBasis`         | select | `point` | **req**. `point` `ev`. Which number the research ledger measures its margin of safety against: `intrinsicValue.valuePerShare`, or the probability-weighted value of `scenarios`. A note with no valued scenarios falls back to the point estimate either way. Member-editable — a preference, not a limit. |
| `anchoringStreakThreshold`  | number | `3`     | **req**, min 2, max 10. How many consecutive valuation revisions must have moved the same way as the preceding 30-day price move before a research note says so. Member-editable. |
| `anchoringFlagEnabled`      | checkbox | `true` | Whether that notice is rendered at all. Turning it off is the only dismissal — there is nothing to dismiss per note. |
| `researchQuoteSymbolCap`    | number | —       | min 1. How many research notes this account may price at once. Empty means the built-in default of 100. **Owner-writable only** — a member can read it but not raise its own ceiling. |
| `notes`                     | textarea | —     |                                                |

`GET /api/user-settings/mine` is a custom endpoint that answers the **caller's own** row,
or the defaults when it has not been provisioned yet. It exists because `?limit=1` is not
the same question for every caller: the owner and the agent read across tenants, so the
first row of an unfiltered list is whichever tenant sorts first rather than the reader's
own. `apps/web` uses `/mine`; `apps/prices` lists every row.

```bash
curl -sS -H "Authorization: users API-Key $PORTFOLIO_API_KEY" "$CMS/api/user-settings/mine"

SETTINGS=$(curl -sS -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  "$CMS/api/user-settings/mine" | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')

curl -sS -X PATCH "$CMS/api/user-settings/$SETTINGS" \
  -H "Authorization: users API-Key $PORTFOLIO_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"priceStaleAfterMinutes":60}'
```

Changing `baseCurrency` takes effect on the next computation, not retroactively: existing
`snapshots` keep the base they were taken in, and the stored `fx-rates` stay quoted against
the old base until the next cron run replaces them. The valuation module triangulates across
that gap rather than reporting every foreign holding as `missing-fx`.

### api-keys

The personal keys of one account. See [Personal API keys](#personal-api-keys) for the
credential itself; this is the row it leaves behind.

| Field        | Type   | Notes                                                              |
| ------------ | ------ | ------------------------------------------------------------------ |
| `label`      | text   | **req**, max 60. What the key is for, so you know which to revoke.  |
| `scope`      | select | **req**. `read` or `read-write`.                                    |
| `keyPrefix`  | text   | **req**, unique. `pat_` plus the first 8 characters of the key — the handle a request is found by. Set at mint, never writable. |
| `keyHash`    | text   | **req**. SHA-256 of the plaintext. **Never readable**, by anyone, on any endpoint — field-level `access.read` is `false`, so it is stripped from every response and hidden in the admin. |
| `lastUsedAt` | date   | Read-only. Written after the response, at most once every five minutes. |

No versions: a version row would copy the hash into a second table for nothing.

| Operation | Answer |
| --- | --- |
| `POST /api/api-keys/mint` | The only way to mint. Session only. See [Minting one](#minting-one). |
| `POST /api/api-keys` | `403` by design — the plaintext must not ride an ordinary create response. |
| `GET /api/api-keys` | Your own rows, from a session. `403` to a key. |
| `PATCH /api/api-keys/:id` | `403`. There is nothing to edit; revoke and mint again. |
| `DELETE /api/api-keys/:id` | Revocation, from a session. `403` to a key. |

Ten per account, like the other quotas — a hundred for the owner, who is no longer exempt.
Deleting an account deletes
its usage rows and then its keys — `api-key-usage` and `api-keys` head `ERASURE_ORDER`.

### api-key-usage

The meter behind [Plans, limits and the meter](#plans-limits-and-the-meter): one row per key
per UTC day it was used.

| Field        | Type         | Notes                                                       |
| ------------ | ------------ | ----------------------------------------------------------- |
| `apiKey`     | relationship | **req**. The `api-keys` row that made them. Revoking a key empties this rather than the row — the operations still happened, and the day still counts them. |
| `day`        | text         | **req**. The UTC day, `YYYY-MM-DD`.                          |
| `operations` | number       | **req**. One per request that key authenticated.             |

Read-only in every sense a caller can reach: `GET` your own rows **from a session** — a
`pat_` key is refused, as it is on `api-keys` — and create, update and delete all answer
`403`. The rows are written by the server as it serves each keyed request, and removed only
when the account is erased. Nothing else prunes them.

## Worked example: add a holding and give it a price

The complete sequence for a new position that the price engine will pick up on its next run.

```bash
export PORTFOLIO_API_KEY=$(grep '^AGENT_API_KEY=' apps/cms/.admin-credentials.local | cut -d= -f2-)
export CMS=https://cms.portofoliu.app
export AUTH="Authorization: users API-Key $PORTFOLIO_API_KEY"

# 1. Find the account, or create one.
curl -sS -G -H "$AUTH" "$CMS/api/accounts" \
  --data-urlencode 'where[name][like]=tradeville' --data-urlencode 'depth=0'

ACCOUNT=$(curl -sS -X POST "$CMS/api/accounts" -H "$AUTH" \
  -H 'Content-Type: application/json' \
  -d '{"name":"Interactive Brokers","type":"broker","currency":"EUR"}' \
  | python3 -c 'import sys,json; print(json.load(sys.stdin)["doc"]["id"])')

# 2. Create the holding. price-feed => symbol required, manualValue forbidden.
HOLDING=$(curl -sS -X POST "$CMS/api/holdings" -H "$AUTH" \
  -H 'Content-Type: application/json' \
  -d '{"name":"Vodafone Group","account":'"$ACCOUNT"',"kind":"stock",
       "valuation":"price-feed","symbol":"VOD.L","quantity":250,"unitMultiplier":1,
       "costBasis":{"amount":250,"currency":"GBP","asOf":"2026-08-01T00:00:00.000Z"}}' \
  | python3 -c 'import sys,json; print(json.load(sys.stdin)["doc"]["id"])')

# 3. Check whether a price already exists for the symbol.
curl -sS -G -H "$AUTH" "$CMS/api/prices" \
  --data-urlencode 'where[symbol][equals]=VOD.L' \
  --data-urlencode 'sort=-fetchedAt' --data-urlencode 'limit=1' --data-urlencode 'depth=0'

# 4a. Let the engine fetch it — the usual path. Wait for the cron, or force a run:
curl -sS -X POST -H "X-Refresh-Token: $REFRESH_TOKEN" \
  https://prices.portofoliu.app/refresh

# 4b. Or seed a price by hand. fetchedAt must be strictly newer than any stored row for
#     this symbol, or the unique index answers HTTP 500. Currency is the MAJOR unit:
#     the LSE quotes pence, so 11840 GBp is 118.40 GBP.
curl -sS -X POST "$CMS/api/prices" -H "$AUTH" \
  -H 'Content-Type: application/json' \
  -d '{"symbol":"VOD.L","price":118.40,"currency":"GBP","source":"manual",
       "fetchedAt":"2026-08-01T16:35:00.000Z"}'

# 5. Confirm the holding is valued: it should not appear with an issue.
curl -sS -G -H "$AUTH" "$CMS/api/holdings/$HOLDING" --data-urlencode 'depth=1'
```

A holding created this way is picked up automatically: `apps/prices` lists every open
holding with `valuation: price-feed` on each run and prices whatever symbols it finds. There
is no separate registration step and no list of tracked symbols to maintain.

## Triggering a price refresh

The prices worker is served at `https://prices.portofoliu.app`, which `PRICES_ORIGIN` in
`packages/shared/src/types.ts` holds.

`portfolio-prices` runs every 15 minutes, at :04, :19, :34 and :49, and it also accepts a manual trigger. Use it after
adding a holding, after fixing a symbol, or when you want today's snapshot updated now.

```bash
export REFRESH_TOKEN=$(grep '^REFRESH_TOKEN=' apps/cms/.admin-credentials.local | cut -d= -f2-)

curl -sS -X POST -H "X-Refresh-Token: $REFRESH_TOKEN" \
  https://prices.portofoliu.app/refresh
```

| Status | Means                                                                        |
| ------ | ---------------------------------------------------------------------------- |
| 200    | Clean run                                                                    |
| 207    | The run finished but collected non-fatal errors — check `errors`             |
| 401    | Missing or wrong `X-Refresh-Token`                                            |
| 405    | You used `GET`. `/refresh` is `POST` only.                                    |
| 502    | The run could not start — usually the CMS being unreachable, or a missing secret |

A response from a weekend run, with every market closed:

```json
{
  "trigger": "manual",
  "startedAt": "2026-08-01T04:50:04.827Z",
  "finishedAt": "2026-08-01T04:50:05.690Z",
  "durationMs": 863,
  "baseCurrency": "EUR",
  "symbols": ["AAPL", "ASML.AS", "GC=F", "SNN.RO", "TLV.RO"],
  "heldSymbols": ["AAPL", "ASML.AS", "GC=F", "TLV.RO"],
  "quotesResolved": 4,
  "quotesFailed": 0,
  "symbolsNeverResolved": 0,
  "watchedFailed": 1,
  "quotesRejected": 0,
  "pricesWritten": 0,
  "pricesConfirmed": 4,
  "fxSource": "frankfurter",
  "fxWritten": 0,
  "fxConfirmed": 1,
  "totalValue": 142144.98,
  "stale": false,
  "staleCount": 0,
  "unvaluedCount": 0,
  "snapshotDate": "2026-08-01T00:00:00.000Z",
  "snapshotAction": "updated",
  "partial": false,
  "errors": []
}
```

| Field                     | Reading it                                                                 |
| ------------------------- | -------------------------------------------------------------------------- |
| `symbols`                 | Every distinct symbol the run fetched: open price-feed holdings **union** research notes carrying a `quoteSymbol`. |
| `heldSymbols`             | The subset that backs an open price-feed holding. This is the denominator the alert reads. |
| `quotesResolved`          | Symbols for which some source in the chain answered.                        |
| `quotesFailed`            | **Held** symbols that have a stored price row and could not be priced today. Each is also a `price-fetch-log` row. This is an alert condition: a symbol that priced yesterday and fails now is an outage, and net worth is drifting away from the market. |
| `symbolsNeverResolved`    | **Held** symbols that no source could price and that have **never** had a price row. Deliberately **not** an alert condition — nothing the operator does fixes a symbol that was never real, so it would page forever. It is a data-entry fault, surfaced to the member as `missing-price` on the holding. Since the CMS refuses an unresolvable symbol on write, this is grandfathered rows and listings a source has dropped. |
| `watchedFailed`           | Watch-only symbols no source could price. Deliberately **not** an alert condition — a research `quoteSymbol` is hand-typed, gets no format validation, and cannot move net worth. It is still one `price-fetch-log` row per run. |
| `quotesRejected`          | Quotes the **magnitude guard** refused: more than 5× from the stored price with the currency unchanged. Nothing was written; investigate before clearing. |
| `pricesWritten`           | Rows actually inserted. **`0` is normal** outside market hours: a quote whose trade time is not newer than the stored row adds no row. |
| `pricesConfirmed`         | Stored price rows this run confirmed by moving `checkedAt` instead of adding a row. `0` is normal on a run where no confirmation was due — see [Staleness thresholds](operations.md#staleness-thresholds). |
| `fxSource`                | `frankfurter`, `er-api`, or `null` if neither answered.                     |
| `fxWritten`               | FX rows inserted. Also usually `0`: identity is the provider's value date, so only the first run of a publication day adds a row. |
| `fxConfirmed`             | Stored FX rows this run confirmed by moving `checkedAt`. Usually `0`, as a rate is confirmed only every few hours. |
| `totalValue` / `stale` / `staleCount` / `unvaluedCount` | The computed net worth and its health. `stale` counts only age-based issues, measured from the last confirming refresh rather than the trade. A holding with no price at all is *unvalued*, not stale. |
| `snapshotDate`            | The UTC day this run wrote to.                                              |
| `snapshotAction`          | `created`, `updated`, `kept-stored` (this run lost valuations the stored row had, so the stored row stays), `skipped-unreadable` (this account's holdings could not be read, so there was no valuation to store), or `failed`. A run that leaves more holdings unvalued than the stored row **still writes**, unless it also values fewer holdings. Both cases log a `SNAPSHOT <date>` row. |
| `partial`                 | `true` if the 60-second run deadline passed. Gathering stopped; the snapshot was still written and says so. |
| `timings`                 | Milliseconds per stage: `gatherMs`, `quotesMs`, `fxMs`, `tenantsMs`, `fetchLogMs`. Read it to find the slow stage. |
| `unpricedHeld`            | Each held symbol no source could price: `symbol`, `reason` (every source attempt of its chain, or `no source supports this symbol`), and `neverPriced` (`true` for a symbol counted in `symbolsNeverResolved`). |
| `errors`                  | Non-fatal failures, one string each. Non-empty is what turns 200 into 207.  |

The operator-only `ADMIN_TOKEN` unlocks the detailed health endpoint, which reports the last
run held in the isolate's memory:

```bash
curl -sS -H "X-Admin-Token: $ADMIN_TOKEN" \
  https://prices.portofoliu.app/health
```

Without the header, `/health` answers `{"service","status","time"}` and nothing else —
the anonymous payload deliberately says nothing about the portfolio.

The dashboard's refresh button does exactly this call, through the `PRICES` service binding.

## See also

- [`docs/operations.md`](operations.md) — cron behaviour, diagnosing a symbol, migrations, limits
- [`apps/cms/README.md`](../apps/cms/README.md) — why the schema is shaped this way
- [`apps/prices/README.md`](../apps/prices/README.md) — the source chain and the valuation module
