# cms (`portfolio-cms`)

Payload v3 admin and REST API on Next 16, deployed to Cloudflare Workers with
`@opennextjs/cloudflare`. This is the only worker that binds the D1 database and the uploads
bucket: `apps/web`, `apps/mcp` and `apps/prices` read and write through it over service
bindings. Why Payload on Workers, and why the CMS alone holds the data, is
[ADR-007](../../docs/adr/007-payload-on-workers-with-d1-and-r2.md).

Admin panel: <https://cms.portofoliu.app/admin>. The worker needs **Workers Paid**: the bundle
exceeds the free plan's size limit.

This file explains why the schema and the auth code are shaped the way they are. It is not the
API guide.

- Driving the API (keys, roles, query syntax, fields, examples): [`docs/api.md`](../../docs/api.md)
- Migrations, backups, restore, D1 constraints: [`docs/operations.md`](../../docs/operations.md)
- The system as a whole: [`docs/architecture.md`](../../docs/architecture.md)

## Bindings and settings

| Binding | Kind | Purpose |
| --- | --- | --- |
| `D1` | D1 `portfolio-db-eu` | The Payload database, EU jurisdiction |
| `R2` | R2 `portfolio-artifacts` (EU) | `artifacts` uploads |
| `ERASURE_LEDGER` | R2 `portfolio-erasure-ledger` (EU) | One object per account erasure; see [Erasing an account](#erasing-an-account) |
| `ASSETS` | `.open-next/assets` | Static assets |
| `EMAIL` | `send_email` | Outgoing mail; see [Email](#email) |
| `MCP` | Service → `portfolio-mcp`, entrypoint `GrantErasure` | Revokes a member's OAuth grants |
| `PUBLIC_AUTH_LIMITER` | Rate limit, 8 / 60 s | Public `POST /api/users/login`, per client address |
| `PUBLIC_LOGIN_ADDRESS_LIMITER` | Rate limit, 30 / 60 s | Public sign-in, per email address |
| `PUBLIC_API_LIMITER` | Rate limit, 600 / 60 s | The rest of public `/api`, per client address |
| `FREE_KEY_LIMITER` | Rate limit, 60 / 60 s | Per personal API key, `free` plan |
| `PLUS_KEY_LIMITER` | Rate limit, 300 / 60 s | Per personal API key, `plus` plan |
| `PASSWORD_CHECK_LIMITER` | Rate limit, 5 / 60 s | Current-password checks, per membership |
| `SYMBOL_CHECK_LIMITER` | Rate limit, 15 / 60 s | Live uncached symbol checks, per signed-in user (or anon) |
| `IMPORT_LIMITER` | Rate limit, 90 / 60 s | Previews and saves of a holdings import, per membership. A call counts once, and once more for every ten new symbols. Its symbol checks do not count against `SYMBOL_CHECK_LIMITER` |
| `MEMBER_CAP` | Var, `150` | Confirmed active members before registration closes |
| `PAYLOAD_SECRET` | Secret | Payload's signing and encryption secret |
| `SIGNUP_SECRET` | Secret, shared with `portfolio-web` | The front-door header; see [The front door](#the-front-door) |
| `MCP_FRONT_DOOR_SECRET` | Secret, shared with `portfolio-mcp` | Admits the MCP worker to `/api/api-keys/grant` and `/retire` |
| `MCP_GRANT_PUBLIC_KEY` | Secret | Public half of the consent-grant keypair: verifies a grant, cannot sign one |
| `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` | Optional vars | Turn on the in-worker Cloudflare Access check; see [The public origin](#the-public-origin) |

How to install the secrets on every worker: [`docs/architecture.md#secrets`](../../docs/architecture.md#secrets).

No top-level binding is `"remote": true`, so `next build`, `wrangler types` and
`payload generate:types` need no Cloudflare credentials: they use a local miniflare D1 built
from `src/migrations`. The separate `remote` env in `wrangler.jsonc` exists only for
`deploy:database`, and its bindings point at production.

Rate-limit windows are 10 s or 60 s because the Workers binding accepts nothing else. A missing
limiter or one that throws fails **open** and is logged at error level naming the binding, so
`wrangler tail --status error` finds it.

## Tenancy

Every membership holds its own ledger and sees nobody else's. The fifteen collections in
`TENANT_COLLECTION_SLUGS` (`packages/shared/src/types.ts`) carry an `owner` relationship to
`users`, and every read, update and delete on them is scoped to it. Derive from that list;
never keep a second copy.

`prices`, `price-history`, `fx-rates` and `price-fetch-log` are **shared**: market data is the same for
everyone and keyed by symbol, so copying it per tenant would multiply the fastest-growing
tables by the member count. A member still reads only the rows for symbols their own holdings
and research notes carry (`readOwnSymbol` in `src/access/priceFetchLog.ts`), so a mistyped
ticker in one ledger is not visible to another. On `price-fetch-log` a member also sees a fixed
phrase in place of the upstream error text, which is neither theirs nor safe to hand an agent.
Only a request with cross-tenant reach writes market data.

### The owner is two people, and the request says which

At `/admin` the owner is the operator and reads across tenants. Through `portofoliu.app` the
owner is a member like any other. The session cannot tell the two apart; the request can.
`cmsFetch` in `apps/web/app/lib/cms.server.ts` sets `X-App-Surface: member` on every call, and
`src/access/surface.ts` reads it:

- `onMemberSurface(req)`: the request came through the web app.
- `operatorReach(req)`: an active owner, not on the member surface, not using a personal key.
- `machineReach(user)`: the active `agent` identity (the prices worker). Its reach does not
  depend on the surface.
- `crossTenantReach(req)`: either of the last two.

Do not replace these with one "privileged" flag. A single flag that answers both "may this
cross tenants?" and "is this an operator?" leaks other tenants' rows into the owner's own app
views.

The header is not a credential. It only ever narrows what a request sees, so forging it gains
nothing: a member is already scoped, and removing it from an owner's request needs the owner's
token. It must be present on every web-app call, which is why `cmsFetch` sets it in one place
and `apps/web/test/cms-surface.test.ts` checks a caller cannot override it.

The split governs tenant data and market data, not `users`. Identity administration depends
on role and status alone, and happens only in the admin.

### Three mechanisms

In `src/access/tenant.ts` and `src/fields/owner.ts`:

1. **Row scoping.** Access functions return `{ owner: { equals: <caller> } }` for a member,
   and for the owner on the member surface. Payload merges that into list, read-by-id, update,
   delete and the `artifacts` file route. Reading a stranger's id answers 404; writing to one
   answers 403.
2. **Server-side stamping.** `stampOwner` (`beforeChange`) overwrites the client's `owner`
   with the caller's id, so `owner` can be `required` without being sent. `normaliseOwner`
   runs as the **first** `beforeValidate` hook: it drops `owner` on create and pins it to the
   stored value on update for anyone without cross-tenant reach. It has to be a hook, because
   Payload runs collection `beforeValidate` hooks *before* the field traversal that enforces
   `access.update` on the field. A hook that assumes that guard already ran is a tenancy bug.
3. **`filterOptions: ownedByRequester`** on every relationship between tenant rows
   (`holdings.account`, `research.tags`, `artifacts.research`, `transactions.holding`,
   `events.holding`, `events.research`, and `owner` itself). Payload re-checks submitted ids through it, so a
   member cannot attach a stranger's tag or file a document under a stranger's note.

**`readVersions` needs its own guard.** Payload serves `/api/<collection>/versions` against
`access.readVersions`, never `access.read`, and an undefined function lets any signed-in user
read every tenant's history. `tenantAccess` sets it to `{ 'version.owner': … }` (the flat
`owner` path is a 400 on a versions table), with the same surface split as `read`.
`test/versions.test.ts` covers every versioned collection.

**Reading on a member's behalf goes through the owner-scoped helpers.** Payload's local API
defaults to `overrideAccess: true`, which bypasses all of the above. `countOwnRows` and
`findOwnRows` in `src/fields/owner.ts` pin the owner filter. The sanctioned uses of
`overrideAccess` are listed in [Where access control is bypassed](#where-access-control-is-bypassed).

### The `owner` column is nullable in DDL

A new tenant table must not declare `owner_id NOT NULL`. Every owner foreign key is
`ON DELETE SET NULL`, and SQLite raises `NOT NULL constraint failed` instead of deleting when
`SET NULL` would violate the column, so deleting any user who owns a row would fail. Payload
generates `NOT NULL` from `required: true`, so correct the generated migration by hand before
it runs anywhere but locally (`test/migrationSchema.test.ts` refuses one that does not). `SET NULL` stays as a backstop rather than `CASCADE`: the
erasure chain removes the rows, and a collection it forgot orphans one row instead of failing
the delete half-done.

Uniqueness follows the tenant: `snapshots` is unique on `(owner, date)`, and tag names are
unique per owner through a hook. A global unique index would tell a member "that name is
taken" by a tag they cannot see.

## Access rules

Every rule starts with `status === 'active'`, and every write is wrapped in `writable()`,
which refuses a `read` personal key before the rule runs. The status check lives in the access
layer because that is the only place every path reaches: API keys and `refresh-token` never
run `beforeLogin`, and a JWT minted before a suspension keeps verifying. `isOwner` and
`isPrivileged` in `src/access/owner.ts` require the role **and** an active status, so a
suspended owner loses `/admin` too.

The *self* branch of `ownerOrSelf` / `privilegedOrSelf` has no status check, because
`/api/users/me` and the suspended-account screen must work for a suspended membership. What a
self-write may change is fenced separately:

- `refuseSelfPrivilegeWrites` writes the stored `role` and `status` back on any update of the
  writer's own row, the owner's included. It overwrites rather than deletes: both fields are
  required, and the fallback that refills an absent field runs before collection
  `beforeChange` hooks, so deleting them fails validation.
- `refuseMemberCredentialWrites` refuses a member's change of email or password through the
  collection. The password has its own endpoint that asks for the current one; see
  [Passwords](#passwords). The owner may set anyone's password in the admin **except their
  own**, which also goes through that endpoint.

| Collection | Access |
| --- | --- |
| Most tenant collections | `tenantAccess` |
| `alerts` | `machineTenantAccess`: the agent may write any tenant, to stamp `lastFiredAt` |
| `snapshots` | Members read their own; only cross-tenant reach writes, so a member cannot rewrite the series their net worth is drawn from |
| `alert-events` | Created only with cross-tenant reach; a member may set `acknowledgedAt` |
| `user-settings` | Create and delete are operator-only: the row is provisioned, and the app only updates it |
| `api-keys`, `api-key-usage` | Create and update are `false`; minting goes through one endpoint, and the meter writes raw SQL |
| `calendar-links` | As `api-keys`: one endpoint makes the link, and only a hash of it is stored |
| `two-step` | Create and update are `false`: its own endpoints write it with raw SQL. The secret is encrypted and the recovery codes are hashes. An owner may delete another member's row, which turns it off for a member who lost everything |
| `push-devices` | Create and update are `false`: a phone registers and forgets itself through two endpoints. Only the agent may read the token, to send an alert, and it deletes the row of a phone that no longer takes them |
| `prices`, `fx-rates`, `price-fetch-log` | `marketDataAccess`, with the per-symbol read above |

### `users` and the defaultValue trap

When field access **denies** a write, Payload deletes the incoming value and falls back to the
stored value, or on create to `defaultValue`. A privileged default would therefore hand a
privileged role to every account whose create was denied the field. Three layers stand
between a stranger and a privileged account:

1. `role` defaults to `member` and `status` to `active`.
2. Field access on `role`, `status`, `_verified`, `apiKey` and `enableAPIKey` is owner-only
   for create and update.
3. `stampSignupDefaults` (`beforeChange`) sets `role: member, status: active` on any create
   not made by an active owner. Because it is a `beforeChange` hook, `overrideAccess` does not
   skip it.

`_verified` is re-declared in `fields` because Payload's base field lets any signed-in user
write it. `read` stays at Payload's default so an unconfirmed user can learn whether the
mailbox step is done.

`users.read` is owner and agent for every row, everyone else their own row only. `apiKey`
and `enableAPIKey` are readable only by the row's holder, in a session.

| Role | Meaning | `/admin` |
| --- | --- | --- |
| `owner` | The human operator | yes |
| `agent` | Machine identity of the prices worker | no |
| `member` | A person who registered | no |

The agent keeps full write access to tenant data, because a machine that cannot write a
snapshot or stamp an alert is useless. The boundary defended is identity and credentials.

## Data model decisions

Closed vocabularies live in `@portfolio/shared` and become select options through
`src/fields/options.ts`; never inline a value in a collection. Label maps are
`Record<Union, string>`, so a new value does not compile until it has a label. Currencies are
the one deliberate exception: ISO codes are their own labels. Collection hooks are typed
against the generated `src/payload-types.ts`, so a renamed field breaks its hooks at compile
time.

**Add depth, not width.** D1 caps bound parameters per statement, and wide tables put large
UPDATEs at risk. That is why money values, `indicators` and the buy zone are groups, and
checklist items and scenarios are arrays.

**Money is always a group** (`src/fields/money.ts`): amount, currency and `asOf`, with a
group-level `validate` that refuses an amount without a currency. A `beforeValidate` turns an
incoming `null` into a group of nulls, because Payload's field traversal cannot descend into a
null group and would answer 500. `costBasis` is what the member paid for the units they
hold now. What was earned, sold units included, is worked out from `transactions` when it is
read, and no lots are kept.

**Versions are the history.** `holdings`, `research` and `policies` are versioned, with at most
20 versions per document (`MAX_VERSIONS_PER_DOC`). The research valuation timeline in
`apps/web` is derived from those versions, so turning `versions` off silently deletes the
feature. `research.revisionReason` is written fresh on every save; a client that omits it
carries the previous reason onto a new version. The web app always sends it (`null` when
empty); a scripted write that changes a valuation should do the same, and in the admin you
must clear the box by hand.

**The methodology document uses a domain `status`, not Payload drafts.** `policies.status` is
`draft`, `current` or `archived`. Payload's `drafts` would add a second meaning of
"published". `demoteOtherCurrent` (`afterChange`) archives the owner's other current
documents, after the save succeeds, so a failed save never leaves an account without one. Two
racing saves can both land as current; the next save settles it.

**The checklist is copied onto the note.** `research.checklistItems` holds its own labels,
copied from the template when attached, so editing a template never rewords a note someone
already answered. The copy happens in `apps/web`. `checklist-templates` is not versioned: the
answers are the record.

**`research.ticker` is display text; `research.quoteSymbol` is the opt-in to live pricing.** A
note on an unlisted business can carry a ticker and leave `quoteSymbol` empty, and a note can
be priced under a different listing. When `quoteSymbol` is set or changed, it goes through the
same symbol check as `holdings.symbol` (`checkQuoteSymbolResolves`), so a mistyped symbol is
caught on save while an upstream outage still lets the note save unverified.

**`research.scenarios`** (at most six) carry no currency of their own; they are read in
`intrinsicValue.currency`. Probabilities are not required to sum to 100, because a
half-written distribution is a normal state to save; `apps/web` normalises and warns.

**The buy zone is stamped with the valuation it came from.** `stampBuyZone` re-stamps
`buyZone.derivedFromValue` when an edge or the currency changes, and otherwise sets `stale`
when the note's effective valuation has moved. No client may write `stale`
(`access: { create: false, update: false }`), yet the hook writes it on nearly every save.
That works because field access is enforced in the `beforeValidate` field traversal, and
collection `beforeChange` hooks run after it. `test/buyZone.test.ts` pins that ordering. A
stale zone silences its `enters-buy-zone` alert until the member confirms the zone.

**`holdings.valuation` is a switch, and the switch does the clearing.** `price-feed` needs a
`symbol` and no manual value; `manual` the reverse. `settleValuationMode` clears the other
field in the same write, so changing how a holding is valued is one PATCH and the row keeps
its history. It has to clear, because Payload merges the stored document into the incoming
data before collection hooks run, so an omitted field looks present. A contradiction is
measured against the stored value: an incoming manual amount that *differs* from the stored
one, sent with `price-feed`, is refused.

**What is owed is a holding of kind `liability`, with a positive balance.** It is always valued
by hand. Every amount on every holding is non-negative (`guardLiability`), so the sign lives
in the kind, not in a number half the code does arithmetic on. `computeNetWorth` in
`packages/shared` reports gross assets, liabilities and net worth; shares divide by gross
assets, and a liability's share is `null`, not zero.

**`holdings.unitMultiplier`** converts quantity to feed units
(`value = price × quantity × unitMultiplier`; gold in grams against a troy-ounce feed is
`0.0321507`). Its minimum is `0.000001`: zero would turn a real position into a plausible
`0.00`.

**`holdings.lifecycle` is what the security is doing; `valuation` is where the number comes
from.**

| Lifecycle | Price-feed holding | Manual holding |
| --- | --- | --- |
| `active` | valued from the latest quote | valued by `manualValue` |
| `suspended` | still valued and refreshed, flagged `suspended` | valued, flagged `suspended` |
| `delisted` | not valued (`delisted-unvalued`); its symbol leaves the refresh | valued by `manualValue`, which is the terminal value |

Only a member's or agent's explicit write sets `lifecycle`. A provider outage looks exactly
like a delisting from inside a failed fetch, so the system never infers one, and there is no
"unknown" state for a failed fetch to write. A delisted holding still reports its last quote
as evidence; to close it out, switch it to `manual` with a value (often `0`). The symbol stays
and is no longer checked. `lifecycleChangedAt` is always written by `stampLifecycleChange`,
and field access also refuses it: the field guard is skipped under `overrideAccess`, and the
hook would not run if hooks were reordered, so each covers the other. A symbol is dropped from
the refresh only when it is delisted on every holding that carries it.

**`holdings.closedAt`** retires a position without deleting it. `holdings.account` is
optional; `null` means held directly, with no sentinel account.

**`snapshots.date` is truncated to midnight UTC** on write, so the `(owner, date)` unique index
really means one per day over REST. `valuedCount` and `unvaluedCount` are real columns so the
prices worker can refuse to overwrite a complete day with a degraded one. `snapshots.breakdown`
has a dedicated **256 KiB** cap (`MAX_SNAPSHOT_BREAKDOWN_BYTES` in `src/fields/sizeCaps.ts`) so
a member at the full 300-holding quota (~135 KiB serialised breakdown) never hits the 64 KiB
limit (`MAX_JSON_BYTES`) that applies to other JSON fields.

**`prices.price`, `prices.splitRatio` and `fx-rates.rate`** require finite positive numbers
(`positiveNumber` in `src/fields/positiveNumber.ts`), and **`fx-rates.title` and
`price-fetch-log.title`** are computed, because a list of rows all named `EUR` is unusable.

### A price-feed symbol is checked before it is stored

`checkSymbolResolves` (`beforeValidate` on `holdings`) and `checkQuoteSymbolResolves`
(`beforeValidate` on `research`) trim incoming symbols canonically (`normaliseSymbolField`),
validate the safe character shape (`validateQuoteSymbol`), and resolve any new, changed or
revived symbol (`manual` → `price-feed` or `delisted` → `active`/`suspended` on holdings)
through `resolveQuote` from `@portfolio/shared/quotes`, the same source chain a refresh walks,
refusing any symbol no source recognises. It sits in the CMS, not in the web form or the MCP
tool, so neither caller can drive around it.

- **D1 recent-price short-circuit.** Before touching any external provider or spending a
  rate-limit token, `hasRecentStoredPrice` checks `prices` for a positive row with `checkedAt`
  within 7 days (`RECENT_PRICE_MAX_AGE_MS`). A known, recently priced symbol resolves locally
  in milliseconds.
- **Rate-limited live probes (`SYMBOL_CHECK_LIMITER`, `15 / 60 s`).** Uncached upstream checks
  are metered per signed-in user (or `anon`), covering both web sessions and personal API keys
  so an uncached probe loop cannot flood quote providers. Machine/agent calls are exempt.
- **An outage is not a verdict.** Only HTTP `400`, `404`, `410` and explicit "no such symbol" /
  unsupported-currency answers count as a source speaking. Every other status (including `401`
  and `403`, which Yahoo sends to datacentre traffic), network errors and parse errors make the
  walk unreachable, and an unreachable walk accepts the write. A rate limit must not stop a
  member entering their own portfolio.
- **The check has a 4-second budget with `AbortSignal` propagation** (`SYMBOL_CHECK_BUDGET_MS`),
  shorter than the MCP worker's timeout for the whole call. Passing the abort signal into
  `resolveQuote` cancels hung upstream requests cleanly when the budget expires.
- **One request checks a symbol once**, memoised in `req.context`.
- **Deferred `afterChange` unverified logging.** An unreachable verdict is stashed on
  `req.context` during `beforeValidate` and written to `price-fetch-log` (`source: "cms"`) only
  by `recordUnverifiedSymbol` / `recordUnverifiedQuoteSymbol` in `afterChange` after the
  document actually commits, so a later validation error never leaves an orphan log entry.
- A delisted holding's symbol is not checked.

### Writes from an older version are refused

A caller that sends `X-Expected-Updated-At` with the `updatedAt` it edited gets 409 when the
row has moved on, with the stored stamp in `data.currentUpdatedAt`. Accounts, holdings,
transactions, research, events, policies and checklist templates check it; a caller without the header is
not checked. `refuseStaleWrite` compares early, and the patched Payload update
(`patches/payload@3.96.0.patch`) makes the write conditional on the stamp, so of two saves
from the same version exactly one lands. `test/staleWriteRace.test.ts` fails if an upgrade
drops the patch.

### Archiving an account closes its positions

`closeHoldingsOnArchive` (`afterChange` on `accounts`) stamps `closedAt` on the open holdings
of an account the save archived. Otherwise an archived, hidden account would keep counting
toward net worth. Rules that matter:

- It decides from `previousDoc` and `data`, never `doc`. `doc` is the response, and a
  `?select=` projection can strip `archived` from it.
- An owner it cannot find is a 500, not a silent return.
- The returned document carries `closedHoldings: n` on the archiving save only; it is not a
  field.
- Unarchiving reopens nothing: the CMS cannot know which positions survived.
- `refuseOpenInArchivedAccount` (`beforeValidate` on `holdings`) refuses any write that leaves
  an open holding in an archived account.

Deleting an account instead keeps its positions open and makes them held directly.

### Deleting a holding or a note takes what belongs to it

`removeDependents` (`beforeDelete` on `holdings` and `research`) deletes, as the caller, the
alerts watching the row, the calendar entries that belong to it alone and, for a note, its
documents. It runs before the delete because those foreign keys are `ON DELETE SET NULL`, and
an alert left with no subject can never fire, never be edited and still counts toward the
quota. If any dependent cannot be removed, the delete stops with 409. `DELETE_DEPENDENTS` in
`packages/shared` is the one table both the CMS and the web app's confirmation use.

### Transactions and the holding

`transactions` records trades, income and fees beside a holding
([ADR-010](../../docs/adr/010-transactions-beside-the-holding.md)). `src/hooks/trade.ts` works out
the new quantity and average cost before the entry is stored, and changes the holding after it. D1
has no transaction across the two writes, so when the holding refuses the change the entry is
deleted again. The holding is claimed on the stamp that was read, so of two trades recorded at once
one is refused instead of overwriting the other. If the worker stops between the two writes the
entry stands and the holding does not; the holding's page then shows no return, because the
quantities do not add up.

### Alerts and their events

`alerts` is a standing rule; `alert-events` is what it did. Hooks refuse an incoherent rule:
exactly one subject; a positive threshold for the threshold rules; a currency for
`crosses-above` and `crosses-below` and none for the others; `enters-buy-zone` only on a note
with a zone. `lastFiredAt` is writable only by the agent, because the cooldown is measured
from it. An event's `message` is a complete sentence stored when it fired, so it reads
correctly after the rule is reworded or deleted. `apps/prices` prunes acknowledged events
after 90 days and never prunes unacknowledged ones.

### Requests the MCP server may retry

`accounts`, `holdings`, `transactions`, `research`, `alerts` and `events` carry an optional `requestId`, set once and
unique per owner. A retried create finds the row its first attempt made. The losing request of
a race answers 500 (D1 reports the index violation as an unhandled error); the MCP server reads
by `requestId` after any failed create that carried one.

## Memberships

### Registration

`POST /api/users` is owner-only. Members register through custom endpoints in
`src/auth/signup.ts`, which answer only a request carrying the front-door header:

- `register` answers the same for every address, and does its work after the response, so
  neither the answer nor its timing tells whether the address is known. A new address gets a
  pending member with an unusable random password and a link; a confirmed address gets an
  "already a member" mail. One sign-up mail per address per 10 minutes. It answers 409
  `registration-full` once `MEMBER_CAP` confirmed active members exist.
- `complete-signup` takes the token in the body, checks the 24-hour link, applies the password
  rule and sets `_verified`. Every owner is mailed once about the new membership.
- `resend-verification` mints a fresh link under the same cooldown, and answers
  `{"message":"Success"}` whatever happened.
- `link-address` tells a link holder which address the link is for.

These endpoints read and write `users` through `payload.db`, not `payload.find`/`update`:
`find` decrypts `apiKey` in `afterRead`, and writing that document back through the adapter
would store the key in plaintext.

Never-confirmed members are deleted 7 days after signup; see [Retention](#retention).

### Provisioning

`provisionWhenUsable` (`afterChange` on `users`) runs `provisionAccount` in
`src/auth/provision.ts` the first time a membership is confirmed, active and not the agent. It
creates the `user-settings` row, a current methodology document from
`packages/shared/src/policy.ts` and the two starter checklists from
`packages/shared/src/checklists.ts`. Each step checks for an existing row first, so it is safe
to repeat. A failure is logged (`provisioning failed`) and never undoes the save. The seed text
lives in `packages/shared` because the web app offers the same skeletons from its empty states.

### Signing in

Members sign in through `apps/web`, which carries the front-door header. On the public origin,
`refusePublicMemberLogin` admits **only the owner**: any other address, known or not, costs
one decoy password hash and gets the same 401, so timing does not disclose who holds a
membership. Public sign-in is limited per client address (`PUBLIC_AUTH_LIMITER`) and per
email address (`PUBLIC_LOGIN_ADDRESS_LIMITER`, keyed by an HMAC under `SIGNUP_SECRET`), so a
spread of client addresses cannot walk around the first limit.

There is no account lockout. `auth.maxLoginAttempts` is `0`, so a stranger cannot lock someone
out by guessing, and `access.unlock` is `false` because there is nothing to unlock (Payload's
default would open it to every signed-in caller). The rate limits do that job.

`beforeLogin` refuses a suspended membership with a readable message. Sessions last 8 hours
(`SESSION_SECONDS`) and are capped at 30 days of renewal.

**Sessions live in `users_sessions` and are written one statement at a time.** Payload's own
session code read the whole user row and wrote it back, so a sign-in that overlapped a password
change could restore the old hash. The patched Payload routes every session write through
`usersSessionStore` (`src/auth/sessionStore.ts`). A sign-in inserts its session only while the
hash it checked is still stored and the membership is not suspended.

### Passwords

The rule is `passwordProblem` in `packages/shared/src/password.ts`: 12 to 128 characters,
enough distinct characters, and not built mostly from common words, the address, the name, the
product name, runs or years. The web form shows the same rule the CMS enforces. Passwords are
Unicode-normalised before hashing. Payload hashes with 100,000 PBKDF2 iterations, the ceiling
Workers allows; Payload's default of 600,000 passes locally and fails in production.

`POST /api/users/change-password` is the only way to change one's own password. It needs a
session (not a key, not the agent), `currentPassword`, `newPassword` and **`disconnect`**, a
required boolean: when `true`, the member's personal API keys, the Payload API key on the user
row and the assistant connections end before the password changes. Every session ends with the
change; `apps/web` signs the member's own browser back in. The answer is
`{ ok: true, access }`, where `access` is `ended`, `keys-only` (the keys went but the
connections could not be revoked) or `kept`.

The current password is also required to mint a key, to approve an assistant from a sign-in
older than an hour, and to delete the membership. Those checks share
`PASSWORD_CHECK_LIMITER`, 5 a minute per membership, counted before the hash. The limiter key
includes the creation time, because D1 reuses a deleted member's id.

### Resetting a password

`apps/web` asks for a link through `POST /api/users/request-reset` (front door only). Payload's
own `forgot-password` is not served over HTTP at all, and `reset-password` only to the front
door (`requireFrontDoorForRecovery`).

- The answer is always `{"message":"Success"}`; the work happens after the response.
- An address never confirmed gets its sign-up link instead.
- At most one reset mail per membership per 10 minutes. A link lasts 60 minutes. Asking again
  while at least 15 minutes remain resends the same link, so a second request never kills the
  first message's link; nothing extends a link.
- A reset is refused for an unconfirmed address, because Payload's reset signs the holder in,
  and for a suspended membership.
- A reset always ends every other way in: sessions, personal API keys, the Payload API key and
  assistant connections. The reset answer carries `access` like a password change.
- The reset link ends when the password, the address or the status changes (`endResetLink`).

### Notices

A notice reports something already done, so it is sent after the response and a failure is only
logged. Members are mailed when their password is changed or reset, when an API key is minted,
when an assistant is connected, and when the membership is deleted (confirmed addresses only;
system erasures such as erasure-ledger replay and retention purges send nothing).

### Suspending

Set **Status** to Suspended in the admin. `stampSuspension` records `suspendedAt`, every
session ends, the reset link ends, and the membership is erased 12 months later. Nobody is
mailed. Setting it back to Active clears `suspendedAt`. A suspended membership cannot delete
itself: suspension is the operator's abuse control.

### Deleting a membership

A member deletes their membership with `POST /api/users/delete-membership` and their current
password. A plain `DELETE /api/users/:id` from a member is refused: only that endpoint sets the
context flag `ownerOrConfirmedSelf` accepts. The owner may delete any membership except the last
active owner. The agent may not delete itself.

### Downloading a copy

`GET /api/users/export` (`src/auth/exportAccount.ts`) streams a ZIP: CSV files and research
notes as Markdown for reading, the full record as JSON including versions, and every uploaded
file read from R2 a chunk at a time. Nothing is stored. It reads **as the member**
(`overrideAccess: false`), not through the override, because the override also lifts field
access and would expose `keyHash`. Only a signed-in human may call it, through the front door;
`apps/web` limits it per membership.

## Erasing an account

Deleting a `users` row hard-deletes everything the membership owns, at once. Nothing in the
product is shared between memberships, so no row has a life after its owner.

The work is a `beforeDelete` chain (`erasureChain` in `src/hooks/cascade.ts`), not
`ON DELETE CASCADE`, and each step is one `deleteMany` per table rather than Payload's delete
per row:

- **Query budget.** D1 allows 1,000 queries per invocation, and Payload's delete spends several
  per row. A full ledger erased row by row stops part-way.
- **Files.** Neither a database cascade nor `deleteMany` removes R2 objects; the chain lists
  the filenames first and removes them in batches.
- **Versions** hold full copies of documents and their parent key is `SET NULL`, so they go
  first, selected by `version.owner`.
- **Migration cost.** Changing fifteen foreign keys on D1 means a table rebuild each.

The chain, in order:

1. `refuseForeignErasure` re-derives who may delete. Payload has not applied the access `where`
   when `beforeDelete` runs, so without this a member could erase another account by id and be
   told 403 afterwards. A hook must never assume a guard already ran.
2. `refuseLastOwner` refuses to delete the last active owner. It reads with `disableErrors`,
   so an unknown id and a forbidden one answer alike.
3. `recordErasure` writes `erasures/<id>/<createdAt>` to `ERASURE_LEDGER` and **fails closed**:
   if the record cannot be written, nothing is deleted (503). The ledger lives outside D1
   because a restore would roll a ledger inside D1 back with the data. The creation time is in
   the key because D1 reuses a deleted highest id.
4. `eraseTenantRows` deletes children before parents in `ERASURE_ORDER`;
   `test/erasure.test.ts` checks it names all fifteen collections. A step that throws is
   logged and the chain goes on.
5. `revokeOauthGrants` calls `GrantErasure.revokeUserGrants` on `portfolio-mcp` over the `MCP`
   binding. The grants live in the MCP worker's KV, and a named entrypoint gives this worker no
   key to that store and the MCP worker no public endpoint. A failure is logged and the erasure
   proceeds; the key rows are gone, so the grant authenticates nothing.
6. `reportSurvivingRows` counts what still names the id (rows, versions and files) across
   `TENANT_COLLECTION_SLUGS`, not `ERASURE_ORDER`, so a forgotten collection is caught. It logs
   the surviving ids and lets the delete proceed. It cannot run after the delete, because
   `SET NULL` erases the attribution, and refusing would leave a live login over an empty
   ledger.

`refuseBulkErasure` refuses a delete that names no single id. On the bulk path Payload runs
every document's `beforeDelete` chain concurrently without a transaction, so every
`refuseLastOwner` would count the others as present and one request could erase every owner.

The log lines that need action, and what to do, are in
[`docs/operations.md#when-an-account-erasure-logs-a-failure`](../../docs/operations.md#when-an-account-erasure-logs-a-failure).

### After a restore

`POST /api/erasure-ledger/replay` (agent only) erases every live account whose id **and**
creation time match a ledger entry, ten per call. `portfolio-prices` calls it daily before the
nightly backup, and an operator calls it after a restore through `POST /housekeeping` on
`portfolio-prices`; see [`docs/operations.md#restore`](../../docs/operations.md#restore).
`portfolio-backup` prunes a ledger entry once no kept dump predates it.

### Retention

Daily, through the same housekeeping run (all agent only):

- `POST /api/account-retention/purge` deletes members never confirmed 7 days after signup, in
  one statement (they own no rows), and erases members suspended more than 12 months, ten a
  call, through the full chain. It answers 207 when one failed.
- `POST /api/price-fetch-log/prune` deletes log rows older than 90 days.
- `POST /api/api-keys/prune` deletes expired assistant connection keys older than 90 days,
  leaving personal API keys minted in Settings alone.
- `POST /api/market/thin` keeps every `prices` and `fx-rates` row for 90 days, then the last
  row of each day per symbol or pair.

## Where access control is bypassed

Each sanctioned `overrideAccess` (or adapter-level) write below is an act that belongs to no
member, or a consequence of a write the member was already allowed, applied to rows pinned by
an id the server read itself, never by the request body. A new one that serves a member's
request is an existence-disclosure risk; use `countOwnRows` / `findOwnRows` instead.

| Where | What |
| --- | --- |
| `auth/provision.ts` | Creates the settings row, methodology document and checklists |
| `auth/signup.ts` | Registers an address and sets its first password |
| `auth/changePassword.ts`, `auth/revokeAccess.ts` | Writes the new password; removes the member's keys |
| `hooks/policyCurrent.ts` | Archives the owner's other current document |
| `hooks/accountArchive.ts` | Closes the holdings of the archived account |
| `hooks/symbolCheck.ts` | Appends to `price-fetch-log`, which has no owner |
| `hooks/cascade.ts` | The erasure chain |
| `hooks/erasureLedger.ts`, `hooks/accountRetention.ts` | Replayed and retention erasures, admitted by `context.systemErasure` |
| `auth/mcpGrant.ts` | Mints a connection's key; removes the earlier key of the same client; `/retire` removes one key matched by id, owner and client |
| Prune and thin endpoints | Market data and logs, which have no owner |

## Personal API keys

Payload's own `auth.useAPIKey` belongs to the `agent`: one key per user, set by the owner. A
member automating their own ledger uses a personal key instead: `api-keys` rows, `pat_…`
bearers, scope `read` or `read-write`. It is the weakest credential in the system. It reaches
its own membership only, whoever minted it, and a `read` key is refused every write.

`src/auth/personalApiKey.ts` is a custom auth strategy. It returns `{ user: null }` on a shape
mismatch before touching the database, and it never throws, because Payload swallows a
strategy's error and continues as anonymous. On a match it checks the SHA-256 digest, refuses
an inactive holder and the agent, and stamps the user with `_strategy: 'personal-api-key'` and
`_apiKey: { id, scope }`.

**The denial lives in `src/access/owner.ts`.** `isOwner`, `isPrivileged` and `isHuman` all ask
`!authedByKey(user)`, so even the owner's own key reaches one tenant. `Users.ts` wraps
`update` and `delete` in `sessionOnly()`, and `api-keys` is session-only in every operation, so
a leaked key can neither list, revoke nor mint keys. The stamp cannot be forged: only an auth
strategy builds `req.user`, the users schema has no field that could carry either marker, the
strategy name differs from Payload's built-in `api-key`, and either marker alone denies.

**`logout`, `refresh-token` and `change-password` are refused to a `pat_` bearer in the
middleware** (`KEY_BLIND_SEGMENTS` in `src/auth/publicApi.ts`). Payload's logout writes
`sessions` below every access rule, so a read key could otherwise sign its holder out of every
browser. Do not move them back: no access rule would catch it.

**Minting** is `POST /api/api-keys/mint` from a session, with the current password. The
response is projected by hand, because the created document still carries `keyHash`; the
projection is the only place the plaintext appears. `lastUsedAt` is written after the response,
at most every five minutes.

### Keys for an MCP connection

`mcp.portofoliu.app` cannot hold a session, so consent happens in the web app and reaches
`POST /api/api-keys/grant` as a signed grant (`packages/shared/src/mcpGrant.ts`), Ed25519-signed
by a key only `portfolio-web` holds, valid for 120 seconds. This worker holds only the public
half. Two checks, answering different questions, are both required:

- The `X-MCP-Front-Door` header, compared with `MCP_FRONT_DOOR_SECRET`, proves the MCP worker
  is calling. It says nothing about whose account.
- The grant proves a member approved this connection. It must also carry an approval this
  worker sealed (`POST /api/api-keys/approval`) for the same member, the same transaction and a
  sign-in that **still exists**. A password change ends every session, so a grant approved
  before it mints nothing (`SIGN_IN_ENDED`).

`GET /api/api-keys/approval?client=…` tells the consent screen whether the password will be
asked and whether an existing connection of that client will be replaced. A grant is spent
once (`grantTxn` is unique). Reconnecting a client mints the new key first and then removes the
earlier key of that client, so a failed mint never costs a working connection and superseded
keys do not keep working. The key label always starts with `MCP · `. The key travels back in
the response body over the service binding, never in a URL.

Removing a connection's key ends the connection: `endConnectionOfKey` (`afterDelete`) calls
`GrantErasure.revokeKeyGrants` on the MCP worker. When an assistant revokes its own token, the
MCP worker posts to `POST /api/api-keys/retire`, which removes only the key matching that id,
member and client.

### Per-key limits and the usage meter

A resolved key is metered per key and per membership, by plan (`users.plan`, `free` or `plus`,
set by the owner). `API_PLAN_LIMITS` in `packages/shared/src/plans.ts` is the one table of
numbers; the `FREE_KEY_LIMITER` and `PLUS_KEY_LIMITER` bindings mirror its per-minute half.

- It is a route wrapper, `metered()` around the handlers in
  `src/app/(payload)/api/[...slug]/route.ts`, because an auth strategy cannot refuse with a
  status. That file says "do not modify" but no script regenerates it.
- Read, then decide, then count: a refused request is never counted. The count is awaited before
  the response, so the next request reads it.
- Both statements in `src/auth/meter.ts` are raw SQL: an atomic
  `INSERT … ON CONFLICT (api_key_id, day)` increment, and one `SUM` for the day. The unique
  index on `(api_key_id, day)` is hand-written in its migration; removing it would turn every
  write into a new row.
- The day is the UTC day. Refusals are 429: *This key…* with `Retry-After: 60`, or *This
  account…* with the seconds to midnight UTC. Every keyed response carries `RateLimit-Limit`,
  `RateLimit-Remaining` and `RateLimit-Reset`.
- A `pat_` bearer that matches no key gets 401 with `WWW-Authenticate: Bearer
  error="invalid_token"`. Every other refusal stays 403, so a client can tell a dead key from
  a refusal.

## The front door

`apps/web` identifies itself with the `X-Signup-Secret` header, whose value is `SIGNUP_SECRET`,
on every call over its service binding. Registration and recovery endpoints answer 403 without
it, so a direct call to `cms.portofoliu.app` cannot trigger mail to an address of the caller's
choosing. It fails closed: an unset secret refuses every signup. It is not authentication; the
per-address limits on the public forms live in `apps/web`.

`portfolio-prices` does not get this secret: it also unlocks account creation and recovery, and
a price refresh has no business holding it. `portfolio-mcp` does not get it either; it has its
own `MCP_FRONT_DOOR_SECRET`, accepted only on the grant and retire endpoints.

`src/env.ts` is the one module that reads secrets. It tries the Cloudflare binding first, then
`process.env`. The binding matters: the middleware runs in Next's edge runtime, whose bundle
does not include worker secrets.

## The public origin

`src/middleware.ts` runs before Payload on every path except Next's static output. In order:

1. Any query with more than 50 values in one `[in]` list is refused, including a list hidden in
   a POST body with a GET method override; see
   [`apps/prices/README.md`](../prices/README.md).
2. A request with the front-door header passes. A request with the MCP front-door header passes
   to `/api/api-keys/grant`.
3. Everything else is classified by `classifyPublicRequest` in `src/auth/publicApi.ts`. The path
   is decoded and normalised first; one that cannot be read one way is refused. On `users`,
   only `login`, document ids and the session endpoints (`me`, `access`, `logout`,
   `refresh-token`, `change-password`) are served; `forgot-password`, `reset-password`,
   `verify`, the signup endpoints and `first-register` are refused. Unknown `/api` segments are
   refused. `login` is limited at 8 a minute per client address, the rest of `/api` at 600.
   The collection list is kept by hand because the middleware must not import Payload;
   `test/publicApi.test.ts` fails when it drifts.

**A request without `CF-Connecting-IP` is not metered.** The edge sets that header on all
public traffic and a client cannot suppress it, so its absence means a service binding. Keying
such callers under one shared bucket would cap the prices cron at one stranger's allowance.

**The Cloudflare Access check.** When `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` are set, a public
request to `/admin` or `/api` keeps its session cookie or bearer only next to a valid Access
token for that application (`src/auth/accessGate.ts`); otherwise the session is stripped and
Payload sees a signed-out request. A copied owner cookie is then useless outside the browser
that passed Access. API keys and service-binding calls are not gated. It fails closed when the
Access certificates cannot be fetched. On the hosted service, Access covers `/admin` and
`/api/users/login`, so an operator scripts the API with a key, not a password.

Two endpoints stay reachable because the admin needs them: `POST /api/users/login` (its sign-in
form) and `POST /api/users` (its create form, owner-only by access). `/admin/forgot` and
`/admin/reset` do not work by design; every recovery goes through the web app.

The middleware also sets security headers, a sandboxing CSP on `/api`, and a nonce-based script
policy on `/admin` in production. `test/adminPolicy.test.ts` fails when a Payload upgrade
changes the one inline script the policy admits by hash.

## Quotas

`src/hooks/quota.ts` caps what one membership may hold: 20 accounts, 300 open holdings, 200
research notes not marked passed, 100 tags, 500 calendar entries, 20 policy documents, 20
checklist templates, 50 alerts, 50 documents, 10 personal API keys, 200 MB of uploads in total
and 25 MB per file. Closed holdings and passed notes count toward a separate total of three
times the quota, so closing what you held never locks you out.

- Row caps apply on create; editing adds no row.
- Byte caps apply on update too: otherwise a 1 KB upload could be replaced by a huge one. An
  update is measured against the other rows, so replacing a file costs only the difference.
- `capQuoteSymbols` caps the notes carrying a `quoteSymbol` (100, or
  `user-settings.researchQuoteSymbolCap`, which only the owner may set), because each one is
  fetched every 15 minutes. It applies when the field goes from empty to filled, on create or
  update.
- **Only the agent is exempt.** The owner is bound with a ceiling factor of 10. The factor
  follows the role, not the surface: a ceiling belongs to the membership, so the owner's own
  key sees the same ceiling as their session. Nothing here grants cross-tenant reach. The
  per-file limit is not multiplied.

Refusals are 400 with a sentence a person can act on.

## The admin's look

`/admin` is styled as part of Portofoliu: the logo, icon and login and dashboard components are
in `src/components/` and registered in `payload.config.ts`.

**The theme is one file, `src/app/(payload)/custom.scss`, with no `!important`.** Payload puts
its rules in `@layer payload-default`, and an unlayered rule always wins. That cuts both ways:
an unlayered override also beats Payload's `:hover`, `:focus-visible` and disabled variants, so
every override of a state-dependent property either excludes the state (`:not(.btn--disabled)`)
or restates it. Check this after a Payload upgrade. Both colour schemes are written out because
unlayered `:root` values would otherwise leak into dark mode.

The app's fonts are imported in `src/app/(payload)/layout.tsx` despite its "generated" banner:
Sass would turn a `.css` import into a runtime `@import url(…)`. `defaultOGImageType: 'off'`
stops Payload stamping a Payload-branded `og:image` on admin pages. The admin's theme follows
Payload's cookie, not the OS; closing that gap would need a pre-hydration script in a generated
layout.

## Origins, CORS and CSRF

- `serverURL` is `CMS_ORIGIN` from `@portfolio/shared` (`https://cms.portofoliu.app`). Payload
  builds upload URLs and admin asset URLs from it, and `apps/web`'s file proxy refuses any other
  origin, so a drifted value breaks every download. `CMS_SERVER_URL` overrides it for local
  `next dev`.
- `cors` is that origin only (plus `http://localhost:3000` outside production).
- `csrf` is empty in production; Payload appends `serverURL`, which keeps its Origin check on.
  That check rejects a cookie-bearing request without an allowed `Origin` or `Sec-Fetch-Site`.
  Service-binding calls carry neither, so `cmsFetch` sets `Origin: CMS_ORIGIN` on every call;
  removing it signs the whole web app out.
- `auth.cookies.domain` is unset. The browser never receives a CMS cookie: `apps/web` keeps the
  token in its own `__Host-payload-token` and forwards it.

## Email

Mail goes out as **Portofoliu &lt;no-reply@portofoliu.app&gt;** through the `EMAIL` binding
(Cloudflare Email Sending) and a local adapter, `src/email/cloudflare.ts`. There is no
first-party Payload adapter for it, and the interface is small. The binding is resolved at send
time, because `payload migrate` and `next build` have none.

Templates in `src/email/templates.ts` cover the sign-up link, "already a member", the reset link,
the notices listed above and the owners' new-membership mail. Every link is built from
`WEB_ORIGIN`, never from the request, which arrives over a service binding and says nothing
about where the person is. Payload's own verification mail is turned off.

**Reserved domains are dropped.** Mail to `.invalid`, `.test`, `.example`, `.localhost` or
`example.com/net/org` is logged and skipped, before the binding is resolved. A guaranteed bounce
spends reputation on a domain with `DMARC p=reject`, and skipping is what lets the e2e suite
create `@e2e.invalid` memberships against a CMS with no mail binding. Members cannot register
such addresses.

Log lines name a template (`verify-email`, `reset-password`, …), never a subject or an address:
the new-membership subject contains the address. `test/emailLog.test.ts` pins that.

After any change to the sending domain's DNS or routing, check that a reset mail lands in a
Gmail **inbox**, not spam, and that mail to `privacy@portofoliu.app` arrives. Delivered is not
the same as not filtered.

## Local development

The setup (secret files, first owner, seed, dev servers) is in
[`README.md#run-it-locally`](../../README.md#run-it-locally). Two constraints specific to this
worker:

- `PAYLOAD_SECRET` must be the same in `.env` (read by Node: `next dev`, the `payload` CLI) and
  `.dev.vars` (read by the Workers runtime). If they differ, sessions signed on one side are
  rejected on the other.
- **The first owner needs `scripts/create-first-owner.ts`.** `stampSignupDefaults` turns every
  create not made by an active owner into a member, and an empty database has no owner.
  Payload's `/admin/create-first-user` cannot get past it, because the hook is `beforeChange`
  and `overrideAccess` does not skip it. The script creates the account, promotes it to a
  confirmed owner, provisions it and mints its API key. It needs applied migrations and refuses
  a database that holds any account.

Signup cannot be exercised end to end against a local CMS: there is no `EMAIL` binding.

## Deploying

The deploy order, the guard and CI are in
[`docs/architecture.md#deploy-order`](../../docs/architecture.md#deploy-order). What is specific to
this worker:

- `deploy:database` runs `backup:database` first and only proceeds when the export succeeds.
  The export runs only when a migration is pending. It then runs `payload migrate` with
  `CLOUDFLARE_ENV=remote`, which is the only code path that touches production data, and
  `PRAGMA optimize`.
- Read [`docs/operations.md#migration-rules`](../../docs/operations.md#migration-rules) before
  committing a generated migration. D1 does not implement `PRAGMA foreign_keys=OFF`, so a
  generated table rebuild passes locally and can fail half-applied in production.
  `migrate:down` never runs against production.
- `push: false` in the D1 adapter is required: the dev default rebuilds every table whose DDL
  differs from the config, and this repo enforces several constraints in Payload, not in DDL.
- Create migrations with `pnpm run payload migrate:create`. They are append-only and the source
  of truth for both the local and the remote schema.
- The worker returns `DEPLOYED_COMMIT` on `GET /version`.

## Notes

- **Workers Logs keep this worker's own log lines for seven days and no per-request record**
  (`invocation_logs: false`). A request record would hold the visitor's address and path, and
  Payload's `POST /api/users/verify/<token>` route carries a token in the path. The product
  sends tokens in request bodies instead.
- **TypeScript is pinned to 5.9 here** (the `cms` catalog in `pnpm-workspace.yaml`) because
  Next 16 and Payload 3 are not yet clean on TS 7.
- **`experimental.cpus: 1`** in `next.config.ts` is required: parallel page-data workers each
  boot miniflare and fight over the same local D1 file.
- **`r2Storage` keeps `clientUploads` off** (payloadcms/payload#15910: silent upload failures
  on R2).
- **`compatibility_date`** follows the upstream Payload template and is not kept in step with
  the other workers.
- **`pnpm run types` regenerates everything generated**: Cloudflare types, Payload types and the
  import map. CI runs exactly that and then `git diff --exit-code`. `types:cloudflare` passes
  `--env-file typegen.env`, an empty committed file; otherwise `wrangler types` reads
  `.dev.vars` and stamps a hash of `PAYLOAD_SECRET` into `cloudflare-env.d.ts`, which then
  differs on every machine. Never run `pnpm types` after a build: once `.open-next/` exists,
  `wrangler types` adds a `mainModule` entry pointing at it. `git checkout HEAD --
  apps/cms/cloudflare-env.d.ts` undoes that.
- **The Payload patch** (`patches/payload@3.96.0.patch`) carries the session store, the
  conditional stale-write update and the password-change and reset ordering. An upgrade must
  carry it forward; the tests named above fail if it is lost.
