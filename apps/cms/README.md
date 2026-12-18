# cms (`portfolio-cms`)

Payload v3 admin + API on Next 16, deployed to Cloudflare Workers via
`@opennextjs/cloudflare`. It owns the project's data: the D1 schema and the R2 artifact
bucket. `apps/web` and `apps/prices` read through it over a service binding rather than
talking to D1 directly.

Admin panel: <https://cms.portofoliu.app/admin>

Requires **Workers Paid** — the bundle exceeds the free-plan size limit.

This file is the *rationale* for the schema: why each collection is shaped the way it is.
It is not the API guide.

- Driving the API — keys, roles, query syntax, every field, worked examples:
  [`docs/api.md`](../../docs/api.md)
- Migrations, backups, restores, D1's constraints: [`docs/operations.md`](../../docs/operations.md)
- The system as a whole: [the system reference](../../docs/architecture.md)

## Bindings

| Binding          | Resource                     | Notes                                    |
| ---------------- | ---------------------------- | ---------------------------------------- |
| `D1`             | D1 `portfolio-db-eu`         | Payload database, EU jurisdiction        |
| `R2`             | R2 `portfolio-artifacts`     | `artifacts` uploads, EU jurisdiction     |
| `ASSETS`         | `.open-next/assets`          | Static assets                            |
| `EMAIL`          | Cloudflare Email Sending     | `send_email` binding, see below           |
| `PAYLOAD_SECRET` | Worker secret                | Set once, see below                      |
| `SIGNUP_SECRET`  | Worker secret                | The front-door header, see [The signup secret](#the-signup-secret) |
| `MCP_GRANT_PUBLIC_KEY` | Worker secret          | The **public** half of the MCP consent-grant keypair. Verifies a grant; cannot sign one. See [Minting a key for an MCP connection](#minting-a-key-for-an-mcp-connection) |
| `PUBLIC_AUTH_LIMITER` | Rate limit, 8 per 60s   | `/api/users/login` and `/unlock` from the public internet |
| `PUBLIC_API_LIMITER`  | Rate limit, 600 per 60s | everything else under `/api` from the public internet |
| `FREE_KEY_LIMITER`    | Rate limit, 60 per 60s  | per `api-keys` row, for a `free` plan holder |
| `PLUS_KEY_LIMITER`    | Rate limit, 300 per 60s | per `api-keys` row, for a `plus` plan holder |

No binding is marked `"remote": true` at the top level, so `next build`, `wrangler types`
and `payload generate:types` all work with **no Cloudflare credentials** — they use the
local miniflare D1 seeded from `src/migrations`. `wrangler.jsonc` defines a separate
`remote` env, used only by `deploy:database`, whose bindings do point at production.

## Multi-tenancy

Every active account holds its own portfolio and can see nobody else's. Fourteen collections
carry an `owner` relationship to `users` — `accounts`, `holdings`, `snapshots`, `tags`,
`research`, `checklist-templates`, `artifacts`, `events`, `policies`, `alerts`,
`alert-events`, `user-settings`, `api-keys` and `api-key-usage`, the list
`TENANT_COLLECTION_SLUGS` names — and every read, update and delete is scoped to it. `prices`
and `fx-rates` stay **shared**: market data is identical for everyone and keyed by symbol, so
duplicating it per tenant would multiply the fastest-growing tables by the user count for no
information. `price-fetch-log` is shared for the same reason and reads on the same rule, but it is the
one shared table where that has a cost worth naming: it holds the symbols that *failed*, from
every tenant at once, so a mistyped ticker is visible to every active account. It is open
anyway, because the alternative was that a member whose holding reports `missing-price` had no
way to find out why — see [`apps/mcp/README.md`](../mcp/README.md) § *`list_price_log` is the
attempt log*. Writes stay behind `crossTenantReach`, so the cron still owns every row.

**The owner is two people, and the request says which.** At `/admin` they are the operator:
they administer accounts and read across tenants, which is what that surface is for. At
`portofoliu.app` they are a member like anybody else, looking at their own portfolio — so
every read and write the web app makes on their behalf is pinned to `owner = req.user.id`.
Nothing about the *session* distinguishes the two; the *request* does.
`apps/web/app/lib/cms.server.ts` puts `X-App-Surface: member` on every call it sends over
the service binding, and `src/access/surface.ts` reads it back:

- `onMemberSurface(req)` — the request came through the web app.
- `operatorReach(req)` — an active owner whose request did **not**: the admin panel, or a
  direct API call with a key or a replayed cookie.
- `machineReach(user)` — the active `agent` identity. Its reach never depends on the
  surface, because the prices cron walks every tenant in one pass and the backup exports the
  lot; it does not send the header and nothing would change if it did.
- `crossTenantReach(req)` — either of the last two. This is the predicate that used to be
  `isPrivileged(req.user)` at every one of these call sites, and asking one flag both "may
  this cross tenants?" and "is this an operator?" is what put another tenant's research note
  and three strangers' tags in the owner's `/research` filter.

The header is not a credential and is not compared against a secret. It only ever *narrows*
what a request may see, so forging it gains nobody anything — a member sending it is already
scoped, and stripping it off an owner's request needs the owner's own token, which is the
operator's credential in the first place. What it must be is *present on every web-app
call*, which is why it is set once in `cmsFetch` rather than at any call site, and why
`apps/web/test/cms-surface.test.ts` asserts a caller cannot override it.

The split governs tenant data and market data. It deliberately does **not** govern `users`:
identity administration stays keyed on the role and the status alone, because the web app
never creates or promotes an account, and the admin panel is where that happens. The one
thing the app does do to a `users` row is delete the caller's own — `access.delete` is
`ownerOrHumanSelf`, which answers `{ id: { equals: <the caller> } }` to an active member
and `false` to everybody else. That rule is surface-blind on purpose: it grants a member
exactly one row, so there is nothing a forged or missing `X-App-Surface` header could widen.
Two exclusions are deliberate. A **suspended** account may not delete itself: suspension is
the operator's abuse control, and the daily purge deletes the account 12 months after it. The
**agent** may not either: a machine identity is provisioned
and removed by the operator, and a leaked key should not be able to delete the cron's own
account out from under the price refresh.

Three mechanisms, in `src/access/tenant.ts` and `src/fields/owner.ts`:

1. **Row scoping.** An access function may return a `Where`, which Payload merges into the
   query with `combineQueries`. `read`/`update`/`delete` returns
   `{ owner: { equals: req.user.id } }` for a member, and for the owner too whenever the
   request arrived on the member surface, so list, read-by-id, update, delete and even the
   static-file route for `artifacts` are all constrained in one place. `readVersions` gets
   the same treatment — Payload has no default for it and no fallback to `read`, so leaving
   it behind is how this repo shipped a cross-tenant versions hole once already. Reading a
   stranger's id answers `404`; writing to one answers `403`.
2. **Server-side stamping.** `stampOwner` is a `beforeChange` hook that overwrites whatever
   `owner` the client sent with the caller's own id. It runs after field defaults and
   *before* validation, which is why `owner` can be `required` and still never be supplied
   by hand. A request with cross-tenant reach may name a tenant explicitly — the prices
   worker writing a member's snapshot needs to — and the same owner going through the web
   app may not: `normaliseOwner` drops the value on create and pins it back to the stored
   one on update.
3. **`filterOptions` on every cross-tenant relationship.** `holdings.account`,
   `research.tags`, `artifacts.research`, `events.holding`, `events.research` and `owner`
   itself all carry `filterOptions: ownedByRequester`. Payload re-queries the submitted ids
   through that filter during validation and rejects anything outside it, so a member cannot
   attach a stranger's tag or file a document against a stranger's thesis. It scopes the
   admin pickers for free.

The `owner` column is **nullable in DDL and required in Payload**. That is what keeps the
tenancy migration to `ALTER TABLE … ADD COLUMN`; see
[the migration rules](../../docs/operations.md#migration-rules). It is immutable after
create for everyone without cross-tenant reach: a member PATCHing `owner` — or the owner
doing it from the web app — has the value silently dropped and refilled from the stored
document.

**Nullable is load-bearing, not incidental — a new tenant table must not declare its owner
column `NOT NULL`.** Every one of these foreign keys is `ON DELETE set null`, and SQLite
raises a `NOT NULL constraint failed` rather than deleting when a `SET NULL` action would
violate the child column. A `NOT NULL` owner column therefore turns "delete a user" into a
500 the moment that user owns one row — and every active account is seeded a `policies`
row, so it would be every user. Payload generates the column from `required: true`, so the
generated migration arrives with `NOT NULL` and has to be corrected by hand before it is
applied anywhere but the local D1; the schema snapshot beside it keeps saying `notNull`,
exactly as it already does for `research` and `holdings`, so no future migration tries to
put the constraint back. `SET NULL` is deliberately kept as the *backstop* rather than
promoted to `ON DELETE CASCADE`: the rows are taken away by a `beforeDelete` hook instead —
see [Deleting an account takes everything it owns](#deleting-an-account-takes-everything-it-owns) —
and the FK is what makes a collection the hook forgot orphan one row rather than fail the
delete half-finished. The answer must still be the same for all fourteen tables.

Uniqueness follows the tenant. `snapshots` is unique on `(owner, date)` rather than `date`,
so every account keeps its own net-worth series. `tags.name` lost its global unique index
and is enforced per owner by a `beforeChange` hook instead — a member told "that name is
taken" by a stranger's invisible tag has learned the stranger exists.

## Data model

Tenant collections use `tenantAccess` from `src/access/tenant.ts`; `snapshots` uses
`machineTenantAccess` (same reads, but the agent may write into any tenant); `user-settings`
uses `settingsAccess`, whose `create` and `delete` are operator-only because a settings row
is provisioned when the account first becomes usable and the app only ever PATCHes it; `prices` and `fx-rates` use
`marketDataAccess` (any active account reads, only a request with cross-tenant reach
writes), and `price-fetch-log` uses it too — it was `machineOnlyAccess` until the MCP surface
needed to explain a `missing-price`, and that rule now has no other collection and is gone;
`api-keys` uses `apiKeyAccess`, whose
`create` and `update` are `false` outright — minting goes through one endpoint and there is
nothing on the row to edit; `api-key-usage` uses `apiKeyUsageAccess`, which is that with
`delete` closed too — the meter writes those rows with one raw statement and only account
erasure removes them. Every rule still begins with the same comparison —
`status === 'active'` — and the tenant scope is added on top. Every *write* is then wrapped
in `writable()`, which refuses a request carrying a `read` personal key before the underlying
rule is consulted — see [Personal API keys](#personal-api-keys).

That single comparison is what makes a suspension real rather than cosmetic. The
`beforeLogin` hook on `users` refuses a suspended login with a readable message, but it
is only UX: **API-key authentication never runs `beforeLogin`**, `refresh-token` does not
either, and a JWT minted before a suspension keeps verifying until it expires. Asking the
question in the access layer catches every one of those paths, because `executeAccess`
runs on every operation regardless of how the request authenticated.

**`users` itself was the hole in that argument, and it is now closed.** `src/access/owner.ts`
used to compare `role` alone, so the one collection the rule mattered most on — the one
holding roles, statuses and API keys — never asked the question. A suspended owner kept
`/admin`, kept reading every row, and could `PATCH` its own `status` back to `active`; a
leaked agent key kept dumping the user table. `isOwner` and `isPrivileged` now require
`role` **and** `status === 'active'`, and `access.admin` is built from the same
predicate.

The *self* branch of `ownerOrSelf` / `privilegedOrSelf` is deliberately left free of the
status check. `GET /api/users/me` and the `/account-suspended` screen have to work for a
suspended account, so "you may always see and edit your own row" survives, and what a self-write may *touch* is fenced
off separately:

- A `beforeChange` hook **overwrites** `role` and `status` with the stored values on any
  update where the writer is the target, **including the owner's**. Nobody in this system
  has a legitimate reason to set their own role or status; an owner changes another
  account's, or asks another owner. That single rule is what makes a suspension
  irreversible from inside the suspended account.

  It overwrites rather than deletes, and the difference is not cosmetic — deleting was
  tried first and broke every self-update, including a password change. Both fields are
  `required`, and the fallback that would normally re-fill an absent field runs in the
  *beforeValidate* pass, which is over by the time a collection `beforeChange` hook runs.
  A hook that deletes them therefore hands the validator two missing required fields and
  the request dies with `"The following fields are invalid: Role, Status"`. Writing the
  original values back is both safer (it does not depend on a fallback at all) and inert
  for every legitimate write.
- Payload's field-access fallback is what makes stripping safe rather than destructive. When
  field access denies a write, Payload deletes the incoming value and falls back to
  `getFallbackValue` (`payload/dist/fields/hooks/beforeValidate/`), which prefers the
  **original document's** value and only reaches for `defaultValue` when there is none —
  i.e. on create. A denied `role` write on an update therefore keeps the stored role; it
  does not demote the row to the `member` default. (See [the defaultValue
  trap](#the-defaultvalue-trap-which-is-why-role-defaults-to-member) for the create side,
  where the fallback *is* the default and the danger is real.)

### The valuation timeline lives in the versions, not in a table

`research.versions` is on, and issue #8 made that history load-bearing rather than an
audit trail nobody reads: the revision timeline `apps/web` draws is *derived* from the
version rows, so there is no revisions collection, no history table, and no migration of
past data. The only schema this needed is one text column, `research.revisionReason` —
one line on why the number moved, recorded in whichever version records the move.

Two consequences worth knowing before touching this collection:

- **Turning `versions` off would delete the feature**, silently and completely. The
  timeline would render as "the valuation has not moved yet" on every note, with nothing
  in the logs to say why.
- **`revisionReason` is written fresh on every save, never carried forward.** That rule is
  enforced in `apps/web`'s `researchBody`, which always sets the field — to `null` when the
  input was left empty — rather than omitting it. Omitting it would make Payload keep the
  stored value, and the previous revision's reason would be copied onto every later
  version, attaching a plausible explanation to a change it never described. A PATCH from
  the API that omits the field has the same effect, so a scripted write that changes a
  valuation should set `revisionReason` explicitly, `null` included. **The admin panel is
  the same hazard wearing a form:** it loads the stored reason into the box and saves it
  back untouched, so a valuation edited here carries the previous move's explanation into
  the new version. Clear the box by hand, or edit valuations in the app.
- **Versions are read in pages, not in one shot.** Every write makes a version — update-log
  entries, artifact attachments, checklist saves, prose-only edits — so a long-lived note
  can hold far more versions than one page returns. `apps/web` pages the versions query
  until Payload says there is no next page, and where its own cap (20 pages) still bites,
  the timeline says on screen that older revisions are missing rather than presenting a
  history that quietly begins mid-life.

Reasons on versions that merely repeat the previous valuation are discarded when the series
is derived, so an edit to the thesis alone cannot smuggle a reason onto the last real move.

### The methodology document

`policies` is one tenant collection with a domain `status` of `draft` / `current` /
`archived`, and **Payload's draft system is deliberately left off**. Turning `drafts: true`
on would add `_status`, which gates what a plain read returns and would mean two parallel
notions of "published" — the one the product talks about (`status`) and the one Payload
enforces. `versions: true` on its own gives the history the feature actually needs.

**`versions: true` opens a second read path, and it has its own access function.** Payload
resolves `GET /api/<collection>/versions` and `/versions/:id` against
`collectionConfig.access.readVersions` — never against `access.read` — and
`addDefaultsToCollectionConfig` does not fill it in. An undefined access function makes
`executeAccess` return a bare `true` for anything with a `req.user`, so a versioned collection
without `readVersions` hands every authenticated member every tenant's history. `tenantAccess`
in `src/access/tenant.ts` therefore sets `readVersions` alongside `read`, returning
`{ 'version.owner': { equals: <id> } }` rather than the usual `{ owner: … }`: the version
table nests the document under `version`, and the flat path would be a `400` QueryError, not a
silent pass. `holdings` and `research` inherit the same guard from the same object — the fix
belongs to `tenantAccess`, not to `Policies`, so that the next versioned collection cannot
forget it. `test/versions.test.ts` asserts the guard on every versioned collection, and
`apps/web/e2e/tenancy.spec.ts` sweeps the live endpoints.

`readVersions` takes the surface split too, for the same reason it needed its own guard:
there is nothing to fall back to. A `/versions` read the web app makes for the owner returns
`{ 'version.owner': { equals: <the owner's id> } }`, and only the admin panel, a direct API
call or the machine identity sees every tenant's history. `test/versions.test.ts` pins both
halves — extend that file rather than starting another one.

**One `current` document per account, enforced in an `afterChange` hook.** `demoteOtherCurrent`
(`src/hooks/policyCurrent.ts`) finds the owner's *other* `current` policies through
`findOwnRows` — the owner-pinned helper — and archives each with `payload.update({
overrideAccess: true })`. That is the third sanctioned `overrideAccess` write in this
codebase, and it qualifies for the same reason the provisioning ones do: it is a
consequence of a write the member already had access to, applied to rows the member already
owns, and the rows it may touch are pinned by an owner filter that comes from the saved
document itself and never from the request. It cannot disclose the existence of anything —
it writes, it does not answer.

It runs in `afterChange` rather than `beforeValidate` on purpose: a hook that demoted the
previous document before validation would archive it even when the save then failed on a
missing title, leaving the account with no current document at all. `afterChange` only fires
once the new document is really saved. Recursion is not a concern — the hook re-fires on each
row it archives, sees a status that is not `current`, and returns.

It is a read-then-write with no lock, exactly like the quota checks in `src/hooks/quota.ts`.
Two saves racing each other can both read "no other current document" and both land as
current. The cost is cosmetic (the app shows the most recently updated one as current and
lists the other under "Other documents"), the next save of either settles it, and a lock
would be a distributed-transaction problem for a single-user document that changes a few
times a year.

**Deleting a subject takes its alerts with it.** `cascadeAlerts` (`src/hooks/cascade.ts`) runs
as an `afterDelete` hook on `research` and `holdings` and deletes every alert that pointed at
the row just removed. That is the fourth sanctioned `overrideAccess` write, and it qualifies
on the same terms as `demoteOtherCurrent`: it is a consequence of a delete the member already
had access to, applied to rows the member already owns, and the `where` is pinned by the
owner read off the deleted document itself — never off the request.

Without it the schema's `ON DELETE set null` would leave the alert with no subject at all.
Such a row is invisible to the web (which lists alerts by subject), can never fire, and can
never be edited or paused either, because `requireOneSubject` refuses every write to a row
with neither a research note nor a holding — while still counting against the 50-alert quota.
A member could reach the cap against 50 rows they can neither see nor delete. The cascade is
also what the account erasure below depends on: a tenant row does not outlive its subject.

**An account erasure does not fire it.** The erasure deletes one table at a time below
Payload's delete operation, so no collection hook runs, and every alert goes in the same
erasure anyway.

### Deleting an account takes everything it owns

Deleting a `users` row **hard-deletes every row that account owns**, immediately. No grace
period, no soft-delete tombstone, no export-then-wipe gate: nothing in this product is shared
between accounts, so no row has a legitimate life after its owner, and a pending-deletion
state would leak into every access rule for a product with one user per tenant and no billing
relationship to unwind. A member who wants a copy first takes it from Settings: see
[Downloading a copy of the account](#downloading-a-copy-of-the-account).

### Downloading a copy of the account

`GET /api/users/export` (`src/auth/exportAccount.ts`) answers a ZIP built while it streams:
`account.json`, one `records/<collection>.json` per tenant collection, one
`versions/<collection>.json` per collection whose config has `versions` (read 250 at a time,
because a full tenant keeps up to a hundred per document), the uploads under
`files/<artifact id>-<filename>` read from R2 one chunk at a time, `files.json` saying where each
landed, and a `README.txt`. Each entry is written before the next is read, so a member's ledger
and 200 MB of documents never sit in the isolate together. Nothing is stored. An account with
uploads on a worker that cannot reach R2 fails the download rather than leave the files out.

It reads **as the member** — `overrideAccess: false` with an `owner` filter — rather than
through `findOwnRows`, because the override also lifts field-level access: an `api-keys` row read
with it carries `keyHash`. The account record is an allowlist for the same reason, since the
`users` row holds the operator's Payload API key and the session list. Only a signed-in human
may call it, and only with the front-door header; a personal API key and the `agent` identity
get `403`. The path also sits under `/api/users/`, which the public API refuses
(`test/publicApi.test.ts` pins it), so the only way in is `apps/web`'s `/settings/export`, which
rate-limits it per account (`EXPORT_LIMITER`, two a minute).

**It is a `beforeDelete` chain (`erasureChain` in `src/hooks/cascade.ts`), not
`ON DELETE CASCADE` on the fourteen foreign keys, and each step is one statement per table,
not Payload's delete operation.** Five reasons, in order of weight:

1. **The query budget.** D1 allows 1000 queries per Worker invocation. Payload's delete spends
   several per row — the find, the lock check, the row, its versions — and a full tenant holds
   300 holdings, 200 research notes, 500 events and a snapshot for every day it has existed.
   A row-by-row erasure of that tenant stops part-way. `payload.db.deleteMany` and
   `payload.db.deleteVersions` cost the same for one row as for ten thousand.
2. **R2 files.** `artifacts` rows have objects in the bucket, and neither a database cascade nor
   `deleteMany` removes them. `eraseTenantRows` lists the account's filenames first, deletes the
   rows, then deletes the objects in one batched call. Payload's upload filenames are unique
   across the whole collection (`docWithFilenameExists` queries the table without an owner
   filter), so a filename names one tenant's object only.
3. **Versions tables.** `research`, `policies` and `holdings` are versioned — those three and
   no others — and those tables hold whole document snapshots, personal data included.
   `_v.parent_id` is `ON DELETE SET NULL`, so the versions go first, selected by
   `version.owner`, while that column still names the account.
4. **Migration cost.** Changing fourteen FKs under D1 means a table rebuild for each one plus its
   version twin — see [the D1 rules](../../docs/operations.md#migration-rules) — for nothing the hook does not already do.
5. **`SET NULL` becomes the backstop, which is the right failure mode.** A collection the hook
   forgets orphans one row instead of erroring the whole delete out half-finished.

Skipping Payload's delete skips the collection hooks too, and two existed: `cascadeAlerts`,
which is moot when every alert goes in the same erasure, and the storage plugin's file delete,
which `eraseTenantRows` does itself. **A step that throws is logged and the chain goes on**, so
one locked table cannot stop the grant revocation or the sweep.

The order is children before parents, so no hook ever fires against a half-deleted graph:
`api-key-usage` → `api-keys` → `alert-events` → `alerts` → `artifacts` → `events` →
`snapshots` → `holdings` → `research` → `policies` → `checklist-templates` → `tags` →
`accounts` → `user-settings`, then the user row.
It is the constant `ERASURE_ORDER`, `satisfies readonly TenantCollectionSlug[]`, and
`test/erasure.test.ts` asserts it names all fourteen and keeps each child ahead of its parent.
Each step is one `payload.db.deleteMany({ where: { owner } })` — below access control
altogether, and the **fifth** sanctioned bypass, qualifying on the same terms as
`cascadeAlerts`: a consequence of a delete the requester already had access to, applied to rows
that requester owns, with a `where` pinned by the id being deleted rather than by anything in
the request body.

`retireEarlierConnection` in `auth/mcpGrant.ts` is the **sixth**, and the newest. When a
member reconnects an MCP client, it finds their existing key for that same client with
`findOwnRows` — owner-pinned, so the filter cannot be widened by anything in the request —
and deletes it by id before minting the replacement. It qualifies on the same terms as the
others: the rows belong to the member whose signed consent authorised the call, and the
`where` is pinned by the verified `userId` rather than by anything the caller sent.

It exists because the alternative is worse than a sanctioned override. Without it every
reconnect accretes another live key: after ten the member cannot mint at all, and — the part
that actually matters — every superseded key keeps working, which makes a liar of both the
consent screen and the settings page, each of which promises that revoking the one row is
the whole of disconnecting. Ordering is load-bearing: the replay refusal is decided first,
so a replayed approval can never destroy a working connection, and the retirement happens
before the mint so the freed slot is visible to `capDocuments`.

`retire` in the same file is the **eighth** (the seventh is the archive write below). When an
MCP client revokes its own token, the MCP worker posts `{userId, keyId, clientId}` to
`POST /api/api-keys/retire` and this endpoint removes that one key with
`payload.db.deleteMany`, below access control. No member is signed in on that request: the
MCP worker is calling as itself, behind the MCP front-door secret, after the OAuth provider has
revoked the grant. So no access rule could admit it, and the owner-scoped helpers have no owner
to scope by. It qualifies because the `where` matches all three of the key id, its owner and
the `grantClient` that minted it, so it can remove only the key the revoked grant carried. A
`userId` or `keyId` that does not match removes nothing and answers the same 204. The worker
posts only after the provider shows the grant gone, so a forged revocation retires nothing.

**The sweep runs before the user row goes, and reports rather than refusing.** The last
`beforeDelete` hook, `reportSurvivingRows`, counts what is still owned by that id across
`TENANT_COLLECTION_SLUGS` — the shared list, deliberately *not* `ERASURE_ORDER`, so a
collection missing from the erasure order is caught rather than confirmed — plus the version
rows whose `version.owner` is that id, plus each listed file that R2 still answers a `head`
for. It logs `{"msg":"account erasure left data behind…","survivors":[…],"versions":[…],"files":[…]}`
naming each collection, its count **and the surviving row ids** (the first 200 per collection). The ids are the whole
point of the log line: `owner` is `ON DELETE SET NULL` and `required: true`, so the instant
the user row goes those rows are unreadable by any tenant query and unattributable to anyone.
A count alone tells an operator that something is wrong and nothing about what to delete.
Two further things about the sweep are not arbitrary:

- **It cannot run in `afterDelete`.** The foreign keys are `ON DELETE SET NULL`, so the moment
  the user row goes, every surviving row's `owner` is `NULL` and no query can attribute it to
  the account any more. The sweep would count zero and report nothing, every time.
- **It reports and lets the delete proceed.** Throwing here would leave the account *worse*
  off, not safer: the tenant rows are already gone by then, so the refusal would keep a live
  user row over an empty portfolio — half-deleted, and still able to sign in. Letting it
  through leaves at most a named handful of owner-null orphans and a log line an operator can
  act on.

**Every erasure is written to a ledger outside D1.** `recordErasure`
(`src/hooks/erasureLedger.ts`) runs after the refusals and before the first row goes. It puts an
empty object at `erasures/<id>/<createdAt>` in `portfolio-backups`, bound here as
`ERASURE_LEDGER`. A restored dump or a Time Travel restore brings erased accounts back, and a
ledger inside D1 would be rolled back with them. The creation time is part of the key because
`users.id` has no `AUTOINCREMENT`: SQLite hands a deleted highest id to the next signup, and that
account must never be erased for its predecessor.

`POST /api/erasure-ledger/replay` reads the ledger and erases every account whose id **and**
creation time match a live row, at most ten per call, and answers how many remain. Only the
`agent` identity may call it; `portfolio-prices` does so daily before the backup, and an
operator does so by hand after a restore (`POST /housekeeping` on `portfolio-prices`). It
deletes through `payload.delete` with `overrideAccess` and `context.systemErasure`, which is
the one thing `refuseForeignErasure` lets through. That is a sanctioned `overrideAccess` use: an
act that belongs to no member, pinned by ids the account's own erasure wrote. `portfolio-prices`
prunes an entry once every dump older than it has gone and Time Travel has passed it.

`POST /api/price-fetch-log/prune`, also `agent`-only and also called daily, deletes fetch-log
rows older than 90 days with one `deleteMany`. The collection carries no `owner`, so no tenancy
is bypassed.

`POST /api/account-retention/purge` (`src/hooks/accountRetention.ts`), also `agent`-only and
called daily as the third chore, deletes members never verified 7 days after signup with one
`deleteMany` — they were never provisioned and own no row, and junk signups can outrun any
per-account erasure — and erases suspended members whose `suspendedAt` is older than 12 months,
ten a call, through the same `payload.delete` with `context.systemErasure`, so each one is
ledgered and swept like any other erasure. It answers `unconfirmed`, `erased`, `failed` and
`remaining`, and `207` when any one failed.

**The OAuth grants go too, and they are not in D1.** A member who connected an MCP client
has a grant in `OAUTH_KV`, which belongs to `portfolio-mcp` and which no `payload.delete` can
touch. `revokeOauthGrants` (`src/hooks/cascade.ts`) runs between the cascade and the sweep and
calls `env.MCP.revokeUserGrants(<id>)` over the service binding declared in `wrangler.jsonc` —
a **named entrypoint**, `GrantErasure`, which is reachable over that binding and from nowhere
else, so this worker gains no key to another worker's store and the MCP worker gains no
public endpoint. `apps/mcp/README.md` has the other half.

It is wired as a factory taking the binding resolver (`mcpGrantErasure` in `src/env.ts`) so
the hook can be tested against a fake. The resolver answers four states, and each one sends an
operator somewhere different.

`off-worker` is a run with no Worker environment at all — the `payload` CLI, the migrations,
the unit suite. There is by construction nothing to revoke and nothing to report.

`unbound` is a worker that reached its context and found no `MCP` binding. That is a deploy
fault, logged as
`{"msg":"MCP is not bound to this worker, so the OAuth grants … were left standing", …}`.
The message comes from `bindingMissing` in `@portfolio/shared`, the same builder a missing rate
limiter uses, so the one phrase `docs/operations.md` sends an operator looking for matches every
kind of missing binding. Collapsing this state into a `null` is what let an erasure revoke
nothing and say nothing (KFI-136).

`unreachable` is a configured binding whose worker did not answer. A stub for a worker that is
not running throws on every property access, `in` included, so probing it raises rather than
answering false. That is every local run and every CI run, where `portfolio-mcp` is absent. It
carries its own log line naming the service, because sending an operator to add a `services`
block that is already correct wastes the incident.

That the binding *is* configured is asserted against `wrangler.jsonc` in
`test/grantErasure.test.ts` rather than left to be discovered at runtime. `wrangler types` emits
a bare `Service` for the binding, so the resolver narrows the stub with `isGrantErasureRpc` from
`@portfolio/shared`. Read that guard for what it is: a live stub answers every property name, so
it separates a plain object from a binding and cannot tell a right entrypoint from a wrong one.
`apps/mcp/test/erasure.test.ts` proves both halves against a bound entrypoint in workerd. **A failed revocation is logged and the erasure proceeds**, for the same reason the
sweep reports rather than refusing: the D1 rows are already gone, the key row with them, so
the grant authenticates nothing either way, and the residual is bounded by the entry's own
90-day TTL. The log line is
`{"msg":"account erasure could not revoke the OAuth grants held for this account", …}`, and
[`docs/operations.md`](../../docs/operations.md#when-an-account-erasure-logs-a-failure) has
what to do with it — that runbook covers the cascade's own failure line too.
Revoking a *single* key from Settings does not go through any of this — that connection's
grant record still ages out on its TTL.

**The hook chain re-derives who may delete, because Payload has not decided yet when it
runs.** `deleteByID` calls `executeAccess` first, but `executeAccess` only throws on a literal
`false` — `ownerOrHumanSelf` hands a member back a `Where`, which is truthy — and the access
`where` is not combined into `db.findOne` until *after* the whole `beforeDelete` chain. So
`DELETE /api/users/5` from an active member ran `eraseTenantRows` against user 5 and
answered `403` afterwards, with ids being sequential integers. `refuseForeignErasure` runs
first in the chain and throws `Forbidden` unless the caller is an active owner or an
active non-agent deleting its own row — the rule re-derived rather than assumed. It is the
same rule `ownerOrHumanSelf` expresses, and deliberately not a second spelling of it: both
live in `src/access/owner.ts`, one line apart, over the same `isOwner`/`isHuman` predicates.
The two cannot be collapsed into one function — an `Access` must answer a `Where` for a
member, a `beforeDelete` hook must answer a verdict about one named id — so sharing what they
are made of is as close as they get. This is the general trap named at the top of the root
`CLAUDE.md`: a hook that assumes a guard already ran is a tenancy bug.

**There is no bulk delete on `users`.** `refuseBulkErasure`, a `beforeOperation` hook, throws
`400` whenever the `delete` operation names no single document id, and `disableBulkDelete`
drops the affordance from the admin list view. The reason is that on the bulk path Payload
starts every doc's `beforeDelete` chain inside one `docs.map(async …)` + `Promise.all`, and
the D1 adapter opens no transaction — so `DELETE /api/users?where[role][equals]=owner` had
every `refuseLastOwner` count the other owners as still present, fired no refusal, and would
have erased every owner and every tenant in one request. Deleting an account is a
one-at-a-time act here; the single-id path the web app, the admin panel and `destroyTenant`
all use is untouched.

**The last account that can administer the deployment cannot be deleted.** `refuseLastOwner`
runs next, reads the doomed row with `disableErrors` — without it an unknown id threw
`NotFound` where an existing one ended in `Forbidden`, which is an existence oracle — and
refuses with a plain sentence when it is an active owner and no *other* active owner
exists. A suspended owner does not count as a replacement, because an account that cannot
sign in cannot administer anything. Sessions need no separate eviction: the row that holds
the `sessions` array is the row being deleted.

`apps/web` drives this from `/settings`, confirming on the typed account email, and clears the
session cookie on the way to `/farewell`. `apps/web/e2e/account-deletion.spec.ts` fills all
thirteen collections for a scratch tenant, deletes it through that form, and asserts every
recorded id answers `404` and that no collection holds an owner-null row. The e2e teardown
`destroyTenant` is now just that delete — the eleven-collection loop it replaced had already
drifted from the schema and never named `snapshots`.

**Provisioning seeds one.** `provisionPolicy` in `src/auth/provision.ts` is a sibling of
`provisionSettings` with the same shape: a `totalDocs === 0` count over the account's own
policies so re-running it is inert, and an `overrideAccess` create. `provisionAccount` runs
them all from the `afterChange` hook `provisionWhenUsable` in `src/collections/Users.ts`,
which fires the first time an account is verified, active and not the agent, and logs a
failure rather than failing the save. It writes one
`current` policy titled "Investment methodology" whose body is the skeleton from
`packages/shared/src/policy.ts` — headings and one line of guidance each. The skeleton lives
in `packages/shared` because `apps/web` offers the same skeleton from its empty state (every
account provisioned before this shipped has no policy), and two copies of that text would drift.

`provisionChecklistTemplates` is the third sibling and follows the pattern exactly: the same
"does this account own a row already" count, the same `provisionAccount` caller. It
writes the two starter checklists from `packages/shared/src/checklists.ts` — "Quality
compounder" and "Downside-first". The templates screen in `apps/web` offers the same two from
its empty state, for the accounts provisioned before this shipped, which is why the seed text is
in `packages/shared` rather than in either worker.

### The buy zone, and the flag no client may write

`research.buyZone` (`src/fields/buyZone.ts`) is a group: `low`, `high`, `currency`, a
`rationaleNote`, the `derivedFromValue` stamp — `{value, basis}` — and `stale`. It says at
what price this note thinks the business is worth buying, and it is deliberately *stamped*
rather than merely stored: a range is only an opinion about a valuation, and a range that
outlives the valuation it came from should say so instead of quietly staying actionable.

The group carries a group-level `validate`, for the same reason the money groups do — the
constraint is between the fields, not on any one of them. A zone with either edge set needs a
`currency` (a range no quote can be compared with is worse than no range), and `low` must not
sit above `high`. Both are 400s with the sentence on `buyZone`.

`stampBuyZone` (`src/hooks/buyZone.ts`) is the `beforeChange` hook that maintains the rest. If
the save moved an edge or the currency, the zone is *re-stamped* with the note's effective
valuation as of that save and `stale` is cleared: rewriting the range is the act of standing
behind it again. If the save left the edges alone, the stamp is compared with the effective
valuation and `stale` is whatever that comparison says — raised when the valuation moved,
lowered again if it moves back. A note whose zone has no edges at all carries no stamp and is
never stale. "Effective valuation" is `effectiveValuation` from `packages/shared` — the point
value per share when there is one, otherwise the probability-weighted scenario value — and it
lives there because `apps/web`'s "Confirm the zone" action writes the same stamp. Two copies
of that rule that ever disagreed would mean confirming a zone marked it stale on the way in.

**`stale` is written by a hook although no client may write it, and that is not a
contradiction.** The field's access is `create: () => false, update: () => false` — owner,
agent and member alike are refused — yet the flag changes on nearly every save. It works
because of *when* Payload enforces field access: the `beforeValidate` **field traversal**
strips a denied value and falls back to the stored one, and collection `beforeChange` hooks
run after that traversal is over. So a member who posts `buyZone.stale: true` has it dropped,
and `stampBuyZone`, running later, writes the flag the CMS computed. This is the mirror image
of the `normaliseOwner` rule above: collection `beforeValidate` hooks run *before* the
traversal, which is why one may not assume the field guard has run, while collection
`beforeChange` hooks run *after* it, which is what makes this hook's write survive.

That is a claim about Payload's internal ordering rather than about our code, so it is pinned
rather than assumed: `test/buyZone.test.ts` drives Payload's own `beforeValidateTraverseFields`
and `beforeChangeTraverseFields` around the hook, as a member, and asserts both halves — the
member's `stale` is dropped, and the hook's is kept, in both directions. If a Payload upgrade
ever reordered this, that test fails rather than the flag silently going readonly in practice.

**A stale zone deliberately silences its own alert.** `apps/prices` will not fire an
`enters-buy-zone` rule against a zone whose `stale` is set, because the range no longer rests
on a valuation the account stands behind; the note says so on screen and offers to confirm the
zone, which re-stamps it and brings the alert back. The reasoning is in
[`apps/prices/README.md`](../prices/README.md#price-alerts).

### The valuation mode is a switch, and the switch does the clearing

`settleValuationMode` (`src/hooks/valuationMode.ts`) is the `beforeValidate` hook that reads
`holdings.valuation` and makes the row match it. A price-feed holding needs a `symbol` and
carries no manual value; a manual one needs `manualValue.amount` + `currency` and carries no
symbol. What the hook adds to that pair of rules is that **it clears the other field itself**,
in the same write: a save that lands on `price-feed` writes `manualValue` back as nulls, and
one that lands on `manual` writes `symbol` back as null. Changing how a holding is valued is
therefore one PATCH — `{"valuation":"price-feed","symbol":"VOD.L"}` — and the id, account,
quantity, multiplier, cost basis, notes and version history all stay on the row that was
already there.

**It has to clear, because an omission cannot be read as an intention.** Payload merges the
stored document into the incoming data during the `beforeValidate` *field* traversal, which
runs **before** collection hooks (`getFallbackValue`, in
`fields/hooks/beforeValidate/promise.js`). By the time this hook sees `data`, a PATCH that
mentioned only `valuation` and `symbol` is already carrying the stored `manualValue` — so a
hook that refused any manual amount would refuse every switch, which is exactly what it used
to do. Members hit this during onboarding and worked around it by closing the holding and
creating a duplicate, losing the history the versions exist for.

**A contradiction is measured against what is stored.** An incoming `manualValue.amount` that
*differs* from the stored one, sent with `valuation: price-feed`, is the caller asking for two
mutually exclusive things and is refused; one that matches is the leftover the switch is there
to remove. `symbol` mirrors it. Both refusals are thrown before any row is written, so a
rejected save — including one rejected by the symbol check below — leaves the holding
untouched. `test/holdings.test.ts` drives Payload's own `beforeValidateTraverseFields` over
the real collection fields, so the merge this rests on is pinned rather than assumed.

`apps/web` sends whole bodies and clears both fields by hand already; nothing there had to
change. `apps/mcp` sends the fields it was given, which is what made the switch impossible
from a tool call — see `upsert_holding` in `apps/mcp/README.md`.

### A save made from an older version is refused

A caller that says which version it edited sends that row's `updatedAt` in the
`X-Expected-Updated-At` header (`EXPECTED_UPDATED_AT_HEADER` in `packages/shared`). Accounts,
holdings, research, events, policies and checklist templates check it. A save from a version
that is no longer stored answers `409` with the stored stamp in `data.currentUpdatedAt`, so the
editor can keep the draft and let the member save over the newer version on purpose. A caller
that sends no header, such as the price run or the admin, is not checked.

The check runs twice. `refuseStaleWrite` (`src/hooks/staleWrite.ts`) compares the stamps in
`beforeValidate`, which refuses early and before any other hook runs. That comparison alone is
not enough, because the write is a separate statement: two saves from the same version can
both pass it. So the hook also leaves a claim in `req.context`, and the patched Payload update
(`patches/payload@3.96.0.patch`, `update.js`) acts on it before the write. It moves the stamp
in one conditional statement, `UPDATE … WHERE id = ? AND updated_at = <expected>`, and goes on
only when that statement matched the row. Of two saves in flight, exactly one lands and the
other gets the same `409`. The claim moves only the stamp, not the whole row: the adapter
allows a `where`-only update on main-table columns alone, and research and checklist
templates carry arrays. The claim names one collection and id, so rows that hooks write during
the same request are not checked. `test/staleWriteRace.test.ts` runs two saves from the same
version through Payload's update operation, and a Payload upgrade that drops the patch fails
there.

### What is owed is a holding, and its balance is positive

`holdings.kind` used to be a list of assets, so "net worth" was really gross assets and there
was nowhere to put a mortgage. Members put it somewhere anyway: a −60,000 EUR manual holding
of kind `other`. The total came out right and everything derived from it came out wrong —
with a −60,000 slice in the denominator, real estate reported **122.45%** of the portfolio.
A percentage over 100 is not a rounding artefact, it is the model saying the sum of the parts
is not the whole.

`kind` now carries `liability`, and it is the one value that is not an asset:

- **It is valued by hand, always.** Nothing prices a mortgage, so `valuation: 'price-feed'`
  on a liability is refused outright rather than left to fail as a symbol nobody recognises.
- **Its `manualValue.amount` is the positive balance outstanding.** A 60,000 EUR mortgage is
  60,000, not −60,000. The sign lives in the *kind*, which is a fact about the row, rather
  than in the amount, which is a number half the codebase does arithmetic on.
- **Every amount on every holding is non-negative.** `guardLiability`
  (`src/hooks/liability.ts`) refuses a negative `manualValue.amount` or `costBasis.amount`
  with prose that names the liability kind as the thing the caller actually wanted. It runs
  ahead of `settleValuationMode` in `beforeValidate` so the refusal a member reads is the one
  that explains the model, not a downstream complaint about a missing symbol.

`computeNetWorth` in `packages/shared` reports three figures where it used to report one:
`grossAssets`, `totalLiabilities` (positive), and `netWorth = grossAssets −
totalLiabilities`. `snapshots.totalValue` and the whole `net_worth_history` series store
`netWorth`, exactly as they stored the old total, so the series is continuous and no
consumer of it had to change. Shares divide by **gross assets**, so the asset kinds add up
to 1 whatever is owed; a liability row appears in `byKind` under its own kind, with its
positive balance and `share: null`. Null rather than zero, because zero is a real share and
this is the absence of one — a debt is not a slice of what you own.

**The backfill is a bounded `UPDATE`, not a rebuild.** `kind` is a plain SQLite `TEXT`
column with no `CHECK` behind it, so widening the enum needs no schema change at all;
`20260812_141500_kfi_39_liability_kind` flips every holding whose `manual_value_amount` is
negative into `kind = 'liability'` with the sign reversed, which is what those rows were
always trying to say. It touches `holdings` and deliberately not `_holdings_v`: the versions
are the record of what was written at the time, and rewriting them would be inventing an
edit the member never made. The `down` can only guess at the kind those rows carried before,
so it puts them back as `other`.

### A delisted security stops contributing its last quote

XLM.L was delisted. Portofoliu kept valuing 29,743 shares off a Yahoo quote dated 13 May
2025, and that dead number was still adding €2,288.64 to net worth fifteen months later. The
stale-price warning was firing the whole time and it was the wrong instrument for the job: a
stale price says *this figure may have moved*, and the truth was that it never would again.
A warning you cannot act on becomes furniture. The number had to leave the total.

**`holdings.lifecycle` is what the security is doing; `holdings.valuation` is where the
number comes from.** They are orthogonal on purpose. `lifecycle` is `active` (default),
`suspended` or `delisted`, and it changes what the stored quote is *worth*, never where the
row looks for one.

| Lifecycle | Price-feed holding | Manual holding |
| --- | --- | --- |
| `active` | exactly as before | exactly as before |
| `suspended` | still valued from the last quote, still refreshed, plus a `suspended` issue | valued by `manualValue`, plus a `suspended` issue |
| `delisted` | **not valued at all** — `delisted-unvalued`, and its symbol drops out of the refresh | valued by `manualValue`, no issue: that amount *is* the terminal value |

A suspension is temporary and the last quote is still the best estimate of the position, so
suspended keeps valuing and keeps fetching — a resumption should land by itself. A delisting
is terminal, so the quote stops counting and the symbol stops being fetched.

**The member sets it, and nothing else ever does.** No hook, no refresh outcome and no chain
verdict writes `lifecycle`. This is the whole point: a provider outage looks exactly like a
delisting from inside a failed fetch, and a system that could infer the second from the first
would empty a live position out of net worth the day Yahoo had a bad afternoon. Refusing the
inference structurally — there is no code path that writes the field except a member's or an
agent's explicit write — is a stronger guarantee than any heuristic threshold, and it is why
`apps/prices` gained no new authority in this change.

**There is deliberately no fourth "unknown" state.** Not knowing whether a security still
trades is the *default* condition of every holding, and it is already said out loud: `active`
plus a price that has not refreshed is precisely "we do not know, and here is the evidence".
Storing `unknown` would add a state whose only natural author is a failed fetch, which is the
inference this design exists to prevent — and it would leave the ledger with two ways to
express the same ignorance, one of which quietly means "the machine gave up".

**The path to a terminal value is KFI-104's switch, not a second mechanism.** A delisted
price-feed holding reports `value: null` and carries `delisted-unvalued`, which is distinct
from both `stale-price` (no refresh has confirmed the quote lately) and `missing-price` (there
is no quote): it says
the quote exists, is not being used, and never will be. The summary counts it in
`unvaluedCount` under its own name and *not* in `staleCount`. To close it out, one write
flips the row to `valuation: manual` with a `manualValue` — including `0`, which is the
common and honest answer — and the quantity, cost basis, notes and version history stay on
the same row. A manual holding is valued by its amount whatever its lifecycle says, so that
write clears the issue by itself.

**The last quote is still reported, as evidence.** `unitPrice`, `pricedAt` and `priceSource`
stay populated on a delisted valuation even though `value` is null. That is what lets a
member or an agent say "this was being valued off 13 May 2025" rather than merely "this has
no value", and it costs nothing: `computeNetWorth` in `packages/shared` is the single place
that decides the quote does not contribute, so no caller has to remember to exclude it.

**The symbol stays, and stops being validated.** `lifecycle: delisted` does not require or
cause `symbol` to be cleared — the ticker is the position's identity and its history, and a
row that forgot it was ever XLM.L is worse than one that remembers. `checkSymbolResolves`
therefore skips a holding whose merged lifecycle is `delisted`: a delisted ticker is exactly
the kind no source recognises any more, so checking it against live sources would refuse the
very write that records the delisting, and would make a delisted position impossible to enter
from scratch. Switching back to `active` restores normal pricing, and the symbol is checked
again on the next write that changes it, as it always was.

**`lifecycleChangedAt` is stamped, never asked for.** `stampLifecycleChange`
(`src/hooks/lifecycle.ts`) is a `beforeChange` hook that compares the merged lifecycle with
`originalDoc`'s; a create straight into a non-default state counts as a transition. The caller
is never asked when the delisting happened, because the answer they would give is a guess and
the row's own version history already carries the honest one.

**The hook writes that field on every save, not only on a transition, and that is the point.**
An earlier version returned `data` untouched when the lifecycle had not moved, which left a
caller-supplied `lifecycleChangedAt` to sail through — a plain
`PATCH {"lifecycleChangedAt":"1999-01-01T00:00:00.000Z"}` persisted a forged stamp on a field
whose own description promises the server wrote it. `admin.readOnly` did not stop it: that is
a property of the admin panel's form, not of the API, and every write reaching this collection
through `/api/holdings` — a session, a `pat_` key, the agent identity — bypasses the panel
entirely. The hook now pins the field in both directions: `originalDoc`'s value when the
lifecycle has not moved, the server clock when it has. There is no branch in which the
caller's value survives.

**The field also carries `access: { create: false, update: false }`, and the two are not
redundant.** Field access is enforced in the `beforeValidate` *field* traversal, which deletes
a denied field from the incoming data and back-fills the stored value from `siblingDoc` —
before any collection `beforeChange` hook runs, so the guard cannot swallow the hook's own
stamp. It is the cheaper, earlier refusal and it is what a reordering of the hooks would fall
back on. But it is skipped entirely under `overrideAccess: true`, which is Payload's local-API
default, so it cannot be the only defence — and this repo's standing rule is that a hook must
not assume a guard already ran, in either direction. `test/lifecycle.test.ts` pins both layers
separately: two cases drive the whole hook chain, and one drives
`beforeValidateTraverseFields` alone so the guard is proved without the hook standing in for
it.

**The refresh works per symbol, so exclusion is per symbol.** `symbolsToPrice`
(`apps/prices/src/mapping.ts`) drops a holding that is delisted before collecting its ticker,
and `run.ts` unions those per-tenant sets. A symbol that is delisted on one holding and
active on another — in the same tenant or a different one — is therefore still fetched, and
the active holding is still priced. Only a symbol that is delisted *everywhere* leaves the
refresh. Suspended symbols keep being fetched.

### A price-feed symbol is checked against the price sources before it is stored

`checkSymbolResolves` (`src/hooks/symbolCheck.ts`) is a `beforeValidate` hook on `holdings`. On
a create, and on any update that *changes* `symbol`, it resolves the symbol through
`resolveQuote` from `@portfolio/shared/quotes` — the same ordered source chain `apps/prices`
walks on every refresh — and refuses the write, naming the symbol, when no source recognises
it.

**It is here rather than on either caller.** `upsert_holding` on the MCP server and the
holding form in the web app both write through this API, and a rule that lives on one of them
is a rule an agent can drive around by using the other. Every other coherence rule on this
collection is already at this chokepoint (`settleValuationMode` next door refuses a
price-feed holding with no symbol, and a manual one carrying a symbol); a hand-typed ticker is
the most likely mistake on the surface and was the one thing not checked. The chain lives in
`packages/shared` for exactly this: `cms` may not import `prices`, and a validator that
consulted a *different* source list would be a second opinion rather than a check.

**Only a new or changed symbol is fetched.** The hook compares the incoming symbol with the
one already stored and returns untouched when they match, so editing a quantity, closing a
position or renaming a holding costs no outbound request. A manually valued holding is never
checked at all.

**A source being down is not a verdict, and is not treated as one.** `verdictFor` in
`@portfolio/shared/quotes` reads the chain's attempts and answers `resolved`, `unknown` or
`unreachable`. Only `unknown` refuses, and only when **every** source that could speak for this
symbol spoke and none of them knows it. One unreachable attempt makes the whole walk
unreachable, because a chain with a hole in it cannot prove a negative.

| Attempt | Reading |
| --- | --- |
| a quote | `resolved` |
| `no-price`, `unknown-currency`, `unsupported` | the source spoke — a verdict |
| HTTP `400`, `404`, `410` | the source spoke — a verdict |
| any other status, including `401`, `403`, `408`, `423`, `429`, `451` and every 5xx | unreachable |
| `network`, `parse` | unreachable |

**The status allowlist is deliberately short.** It used to be "any 4xx except `429`", which is
wrong in the one market this product cares most about: Yahoo answers `401 Invalid Crumb` and
`403` to datacentre egress as a blanket block, not as a statement about a ticker, and a blanket
block paired with a cnbc `no-price` would have refused a perfectly real symbol. Only a status
that can *only* mean "there is no such resource here" is allowed to be a verdict. Everything
else is an outage, and an outage accepts. A Yahoo rate-limit must not stand between a member
and entering their own portfolio.

**The check has its own time budget, and running out of it is an outage.** `resolveQuote` walks
its sources one after another and each source request allows `QUOTE_TIMEOUT_MS` (4s), so a
hung provider can still hold the walk open for 8–12s. The MCP client gives the whole CMS call 10s
(`CMS_TIMEOUT_MS` in `apps/mcp/src/cms.ts`), so without a budget a hung source made
`upsert_holding` time out **while the CMS went on to create the row** — and an agent that
retries a call it believes failed duplicates the holding. The hook therefore races the walk
against `SYMBOL_CHECK_BUDGET_MS` (4s) and treats expiry exactly like a connection error:
accepted, recorded, not refused. Nothing about the check can refuse a write on the strength of
a clock.

**One request checks a symbol once.** The verdict is memoised in `req.context`, keyed by
symbol, so a bulk `PATCH /api/holdings?where=…` across the 300-holding quota costs one walk per
*distinct* symbol rather than one per document — and writes one audit row per symbol, not 300
copies of the same sentence.

An accepted-but-unchecked symbol is recorded rather than forgotten: the hook writes one
`price-fetch-log` row with `source: "cms"`, the ticker in `symbol`, and what the sources said in
`message`. That is a sixth `overrideAccess` write, and it is of a different kind to the five
above — `price-fetch-log` carries **no owner at all**, so there is no
tenancy to bypass; the override is only what lets a member-context request append to a
machine-owned audit trail. The write cannot fail the holding: it runs outside the member's
transaction and a rejection is logged and swallowed. Such a holding then reports
`missing-price` until a run prices it, which is the same per-holding surface a symbol that never
resolved gets — see [`apps/prices/README.md`](../prices/README.md#symbols).

**The refusal has to survive the trip to an agent.** Payload wraps a `ValidationError` so that
the top-level `errors[0].message` is only `The following field is invalid: symbol`; the sentence
naming the ticker sits in `errors[0].data.errors[0].message`. The web app already dug for it
(`app/lib/payload-errors.ts`), which is why the form showed it while `upsert_holding` reported
the generic line. `apps/mcp/src/refusals.ts` is what digs for it on the MCP side, and it is the
**only** thing that reads `data.errors` there — an earlier fix folded the nested messages into
`messagesIn` beside the outer one, and #58 §4 replaced that with a mapping layer, because
carrying the outer sentence along re-introduced exactly the label the agent cannot act on. The
agent is still told both which field was refused and why; the field is now named as the MCP
parameter (`symbol`), not as Payload's admin label. See
[`apps/mcp/README.md`](../mcp/README.md).

**`research.quoteSymbol` is deliberately left unchecked.** A note's hand-typed symbol cannot
move net worth and is already excluded from the alert path on that reasoning; refusing a
research note because a ticker did not resolve would block writing down an idea about a
company whose listing the sources happen not to carry.

### Archiving an account closes the positions in it

`closeHoldingsOnArchive` (`src/hooks/accountArchive.ts`) is an `afterChange` hook on
`accounts`. When a save takes `archived` from anything else to `true`, it finds the owner's
**open** holdings in that account — `closedAt` absent — and stamps each with the archive
instant, so they leave current totals by the same door an individually closed position uses.
Nothing is deleted and no history moves.

It exists because the two halves of "archived" disagreed. Archiving hid the account from
`/accounts`, from the account picker and from the MCP `list_accounts` default, while its
positions went on counting towards net worth with nothing on the holding row to say so: money
counted inside an invisible container, which is the one thing a net-worth ledger may not do.
Making the container's closure close what it contains is the only reading of "archived" that
both surfaces can state truthfully.

**`afterChange`, for the same reason `demoteOtherCurrent` is.** A hook that closed the
positions before validation would close them even when the account save then failed, leaving
a live account whose holdings had all silently left the total. It also has to run after the
account row is really `archived`, because the refusal below reads that row back.

**It is the seventh sanctioned `overrideAccess` write**, and it qualifies on exactly the terms
the policy demotion and the alert cascade do: it is a consequence of a write the member
already had access to, applied to rows the member already owns, and the `where` is pinned by
the owner read off the *stored account row* rather than off anything in the request. The
rows are found through `findOwnRows`, so a second account's positions, and another tenant's,
are outside the filter rather than merely unmatched by it.

**Everything the hook decides on comes from `previousDoc` and `data`, never from `doc`, and
that is a correctness rule rather than a preference.** `doc` is the *response*, and the
response shape is the caller's to choose: Payload runs the `afterRead` field pass —
`?select=` projection included — **before** the collection `afterChange` chain
(`payload/dist/collections/operations/utilities/update.js`, the `afterRead` call ahead of the
hook loop). So `PATCH /api/accounts/9?select[name]=true` with `{"archived": true}` archives
the account and hands the hook a document holding an id and a name. A hook that asked
`doc.archived === true` saw `undefined`, skipped, and left the positions open inside the
closed account — the ticket's own defect, reachable by adding a query parameter, and
self-concealing: the next attempt sees `previousDoc.archived === true` and skips as a
no-op, so only unarchiving and re-archiving would heal it. `previousDoc` cannot be projected
— `update.js` builds it with `depth: 0`, `overrideAccess: true`, `showHiddenFields: true` and
no `select` — and `data` is the caller's own body. So the transition is
`previousDoc.archived !== true && (data.archived === true || doc.archived === true)`, and the
owner and account id are read off `previousDoc`, which is also the right source on its own
terms: `owner` is immutable after create, so the pre-image is authoritative. A create is
answered before any of that, with `closedHoldings: 0` — an account created archived cannot
yet hold a position, because nothing could have referenced an id that did not exist.

**An owner it cannot find is thrown, not swallowed.** If the pre-image carries no owner the
hook raises a `500` naming the state it left behind (the archive applied, the holdings not),
because that branch is exactly where a future projection-shaped bug would hide: a quiet
`return doc` turns a broken invariant into a silent one, and this invariant is money counted
where nobody can see it. Every tenant row has an owner, so the branch is unreachable in a
healthy database — which is the argument for making it loud, not for leaving it out.

**The count travels back on the returned document.** The hook returns
`{ …doc, closedHoldings: n }`, and Payload's `afterChange` chain makes a collection hook's
return value the document the operation answers with — so a caller learns how far net worth
just moved without a second query. The key is present only on the save that did the
archiving, `0` included; every other save carries nothing. `apps/mcp` reads it off the write
answer and reports it as `closedHoldings`, with a sentence when it is not zero. It is not a
field: nothing stores it, nothing reads it back, and a later `GET` of the account never
carries it.

**Unarchiving reopens nothing.** Reopening is a per-holding act — clear `closedAt` on the
positions that are really open again — because the CMS cannot know which of them survived the
account, and guessing would resurrect sold positions into the total. Both descriptions in the
admin, and the MCP tool description, say so.

**The rows that were already wrong are fixed by a migration, not left to the hook.** A hook
only ever governs future saves, so every account archived before this shipped would have kept
its holdings counted-but-invisible for good — the defect itself, merely frozen.
`20260812_090000_close_archived_account_holdings` is one `UPDATE` that closes every holding
with a null `closed_at` whose `account_id` names a row with `archived = 1`. No schema changes,
so none of [the D1 rebuild hazards](../../docs/operations.md#migration-rules) apply and no snapshot `.json` accompanies
it; `down` clears `closed_at` again on the rows carrying the backfill stamp.

**`closedAt` on those rows means "closed by the archive backfill of 12 August 2026", not the
day the position was really sold.** They all carry `2026-08-12T00:00:00.000Z` — a literal in
the migration rather than `new Date()`, so the stamp is the same on every environment and on a
re-run. That makes `down` approximate rather than exact: `dayToIso` stamps a hand-closed
position at midnight UTC too, so a position closed by its owner on 12 August 2026 inside an
account archived later would be reopened by a rollback that never closed it. It is best
effort, and acceptable because migrations only ever run forward here — `migrate:down` against
remote is forbidden outright, see [the migration rules](../../docs/operations.md#migration-rules).
Nobody knows the real dates: the
account was archived at some unrecorded moment and the positions inside it were never closed
at all. A member who knows better can edit the date on the holding. The version tables are
deliberately untouched — a backfill is not a save, so it writes no new version, and the
history goes on saying the row was open until this migration ran.

**An archived account holds no open positions, and that is enforced on `holdings`.**
`refuseOpenInArchivedAccount` is a `beforeValidate` hook on `holdings` that refuses any write
leaving a holding open (`closedAt` empty) in an archived account: creating one there, moving
an open one into one, or clearing `closedAt` on one already in one. Without it the archive
would be a one-off sweep an agent could undo the next second, and the container would be
closed around live positions again. It is on `holdings` rather than on either caller for the
reason the symbol check is: the web form and `upsert_holding` both write through this API, and
a rule living on one of them is a rule the other drives around.

Two things keep it cheap and quiet. It reads the account only when the write **touches**
`account` or `closedAt` (or is a create), so editing a quantity costs nothing, and the closing
write the archive hook itself makes is accepted because the merged row is closed. The lookup
goes through `findOwnRows` pinned to the writer's own owner, so naming *another* tenant's
archived account is not refused here — it is refused by the relationship's `filterOptions`,
which is the answer that discloses nothing about whether that row exists.

### Alerts, and the events they leave behind

Two collections, and the split is between a *rule* and *what it did*.

`alerts` is a standing question: one `rule`, one subject, and the settings that decide how
loud it is. Three `beforeValidate` hooks refuse an incoherent row rather than letting the
worker guess at one:

- **Exactly one subject.** `research` or `holding`, never both and never neither. An alert
  watches something, and it reads its symbol — and, for the buy-zone rule, its zone — off
  whatever that is.
- **The threshold matches the rule.** The three threshold rules need a number above zero; the
  buy-zone rule reads the zone on the note and refuses one. A `day-move-exceeds-pct` of zero or
  less is met by every quote, including one that did not move. A crossing rule at zero or less
  never fires, because no quote crosses it. `20261018_150000_drop_non_positive_crossing_alerts`
  deletes the crossing rules saved at zero or less before this refusal existed; the hook would
  otherwise refuse every later Pause or edit on them.
- **So does the currency.** `crosses-above` and `crosses-below` need one, because they
  compare against a price and a number in the wrong currency compares just as cleanly as one
  in the right currency. The buy-zone rule takes none (it reads the zone's own) and the
  day-move rule takes none (a percentage has no currency). The refusal wording comes from
  `currencyRequiredMessage` in `packages/shared`, which is also what `apps/web` pre-empts the
  400 with, so the two cannot drift.
- **The buy-zone rule needs a note.** Only a research note carries a zone, so
  `enters-buy-zone` with a `holding` is refused, and on a note it needs a zone with at least
  one edge.

Access is `machineTenantAccess`: a member owns its own rows outright, and the agent may write
into any tenant — because it has to stamp `lastFiredAt` when a rule fires. That one field is
`machineField` on both create and update, and the reason is the cooldown: `lastFiredAt` is
what the quiet window is measured from, so a member able to move it could clear its own
cooldown. The quota is 50 rules per account (`src/hooks/quota.ts`).

`alert-events` is the history, and it is machine-written by design: **`create` needs
`crossTenantReach`**, so neither a member nor the owner's app session can post an event onto
its own inbox, and every field except
`acknowledgedAt` is `machineField` on update. `acknowledgedAt` is the one thing a member
writes, and it is what the dashboard inbox's *Acknowledge* button sets. Reads are
owner-scoped as usual, `defaultSort` is `-firedAt`, and there is an `(owner, firedAt)` index
because the inbox query is exactly that pair.

`message` is a whole sentence, composed at the moment the rule fired and stored — not a
template rendered later. An event has to read correctly years afterwards, by which time the
rule that produced it may have been reworded, paused or deleted; that is also why the `alert`
relation is nullable and nothing cascades from a deleted rule to its events. Deleting the
*subject*, on the other hand, does take the rules with it — see the cascade note above, which
is what stops an alert outliving the note or holding it was watching.

`apps/prices` prunes acknowledged events 90 days after they fired. Unacknowledged ones are
never pruned: the inbox is the only place they exist.

### Revocation is immediate, not eventual

Changing a status only mattered on the next request if the token outlived it, and it did:
`refresh-token` runs no `beforeLogin` and no status check, so a live session could renew
itself forever. Two hooks close that.

- **Status changing to `suspended` clears the row's `sessions` array.** `useSessions` is on, and
  Payload's JWT strategy refuses a token whose `sid` is not in that array
  (`payload/dist/auth/strategies/jwt.js`), so emptying it kills every open session on the
  spot — no waiting out a token, no successful refresh. It is done in `beforeChange`, in the
  same write as the status change, rather than in `afterChange`: one statement, atomically
  with the thing that caused it, and no second update to recurse through the hook chain.
- **Any password change clears it too**, for the same reason, on both paths that carry one
  (a normal update, and `reset-password` — see below). A reset that does not evict an
  intruder is not a recovery mechanism.

The one credential these hooks cannot reach is an API key: keys carry no session and never
expire. The status check in the access layer is what revokes those, which is why it had to
move into `users` as well as everywhere else.

Nothing is public, uploads included. Localization is off everywhere. `users` is the one
exception — see [Users, roles and status](#users-roles-and-status).

| Nav group     | Slug               | Notes                                                     |
| ------------- | ------------------ | --------------------------------------------------------- |
| Portfolio     | `accounts`         | Where things are custodied. `useAsTitle: name`.             |
| Portfolio     | `holdings`         | Versioned. `valuation` picks the value source; `closedAt` retires a position. |
| Portfolio     | `snapshots`        | One row per day, written by `apps/prices`. `date` is unique and truncated to midnight UTC on save. |
| Market data   | `prices`           | Written by `apps/prices`. Rows are never rewritten except for `checkedAt`. `[symbol, fetchedAt]` is unique. |
| Market data   | `fx-rates`         | `rate` = how many `quote` units one `base` unit buys. `[base, quote, fetchedAt]` is unique. |
| Market data   | `price-fetch-log`  | Cron failure auditing. `source` is free text, not the `PRICE_SOURCES` vocabulary, so a provider being trialled can be logged without a schema change. |
| Research      | `tags`             | `name` is unique.                                           |
| Research      | `research`         | Versioned. The audit trail for every thesis.                |
| Research      | `checklist-templates` | Not versioned. The tests an account asks of every business; a note copies one. |
| Research      | `artifacts`        | The only upload collection, stored in R2. Replaces the template's `media`. |
| Planning      | `events`           | Earnings, ex-dividend dates, self-imposed checkpoints.      |
| System        | `users`            | `useAPIKey: true`, public signup, `role` + `status` — see below. |
| System        | `user-settings`    | One row per account: `baseCurrency` plus three staleness thresholds. Replaced the `settings` global in the tenancy migration. |

Closed vocabularies (currencies, asset kinds, sources, statuses, …) live in
`@portfolio/shared` and are mapped to Payload select options by
`src/fields/options.ts`. A value may only be added there, never inlined in a collection.
The label maps in that package are `Record<Union, string>`, so a new vocabulary entry
fails to compile until it also has a human label — and `toOptions(values, labels)` takes
its label map as a **required** argument, so a vocabulary cannot silently ship its raw
values as user-facing labels by leaving the map off. **Currencies are the one exception,
and they are explicit about it**: `currencyField` builds `{ label: code, value: code }`
itself, because ISO 4217 codes already are what a reader wants to see and a
`EUR → "Euro"` map would only be noise. That is a deliberate opt-in at one call site, not
a default that every other vocabulary inherits.

`currencyField` and `moneyField` type their options as
`Omit<SelectField | NamedGroupField, …the keys the helper owns…>`, so the whole Payload
field surface (`admin`, `index`, `label`, `required`, `hooks`, …) passes through without
this repo re-declaring it key by key and drifting from upstream. `currencyField` narrows
only `defaultValue`, from Payload's `unknown` to `CurrencyCode`, so a typo fails to
compile.

Shape decisions worth knowing:

- **The checklist is copied onto the note, not referenced from it.** `research` carries a
  nullable `checklistTemplate` relationship *and* its own `checklistItems` array of
  `{key, label, checked, note}` rows (max 30). The `label` is copied from the template at
  attach time and never re-read, on the principle an invoice keeps the price it was written
  at: editing a template must not silently reword a note somebody already answered. The
  copy happens in `apps/web`'s write path, not in a CMS hook, because it is a decision about
  a form submission rather than an invariant of the row — a `PATCH` that only moves the
  pointer leaves the rows alone. `key` is what carries a tick across a change of template.
  A note with no template keeps its rows as free-form items, so an ad-hoc checklist is a
  first-class case.
- **`checklist-templates` is deliberately not versioned.** It is a form; the answers are the
  record, and they live on the notes. That is also why `tenantAccess` is applied whole: its
  `readVersions` entry is simply never consulted for a collection without `versions`.
- **`research.artifacts`** is a `join` field, so it is virtual: no column, no write path.
  The relation itself lives on `artifacts.research`.
- **`research.ticker` and `research.quoteSymbol` are two different things.** `ticker` is
  display text — how you name the company in the ledger, never fetched. `quoteSymbol` is
  the price-feed symbol in Yahoo's dialect, and a non-empty value *is* the opt-in to live
  pricing: no boolean flag, no second collection. That split is why a note on an unlisted
  business can still carry a ticker, and why a note you want priced under a different
  listing than its common ticker can say so.
- **`research.scenarios`** is an array of at most six `{name, valuePerShare, probabilityPct,
  note}` rows, sitting between `intrinsicValue` and `expectedReturn` because it is the same
  question asked with a distribution instead of a point. It carries **no currency of its
  own**: the values are read in `intrinsicValue.currency`, which is what stops a note from
  holding a bear case in one currency and a base case in another. That is also why
  `apps/web` writes `intrinsicValue.currency` whenever the point estimate *or* any scenario
  carries a value — a distribution with no point estimate would otherwise be denominated in
  nothing, and every derived figure on it would go dark. `probabilityPct` is
  bounded `0`–`100` per row, and the sum across rows is deliberately **not** validated. A
  half-written distribution is a normal state to save from — refusing the write would make
  the CMS argue with a member mid-thought — so the arithmetic that cares lives in `apps/web`
  (`app/lib/research-scenarios.ts`), which normalises the expected value by the actual sum
  and prints a warning line when that sum is not 100. Schema-wise it is `research_scenarios`
  plus the `_research_v_version_scenarios` twin, exactly like `research.updates`.
- **`holdings.valuation`** (`price-feed` | `manual`) is the single switch that decides how
  a holding is valued, replacing the old "does it have a symbol?" inference. `symbol` and
  `unitMultiplier` are shown only for `price-feed`, `manualValue` only for `manual`, and
  `settleValuationMode` (`src/hooks/valuationMode.ts`) makes the switch mean what it says —
  see [the section below](#the-valuation-mode-is-a-switch-and-the-switch-does-the-clearing).
  Consumers therefore never have to guess, and never see a row that could be read two ways.
- **`holdings.unitMultiplier`** exists because quantity and feed units disagree more often
  than not: `value = price × quantity × unitMultiplier`. Gold held in grams against the
  USD/troy-ounce `GC=F` feed needs `0.0321507`; ordinary shares need `1`. It is bounded
  `min: 0.000001` — small enough for any real unit conversion, and specifically not zero.
  A zero multiplier is the one value that turns a real position into a convincing
  `0.00` instead of an obvious error, and net worth would quietly shrink by the size of
  that holding with nothing to show for it. The bound is validation-layer only (no DDL):
  Payload rejects it on every write, and `apps/prices` refuses to value a holding whose
  multiplier is non-positive, raising `invalid-multiplier` and leaving it unvalued rather
  than counting a zero.
- **`holdings.lifecycle`** (`active` | `suspended` | `delisted`) says what the *security* is
  doing, as distinct from `valuation`, which says where the number comes from. It is set by
  hand and never inferred — see
  [the section below](#a-delisted-security-stops-contributing-its-last-quote).
  `lifecycleChangedAt` beside it is stamped by the server on transition and is not a caller
  field.
- **`holdings.closedAt`** retires a position without deleting it. Anything with `closedAt`
  set is excluded from current totals and kept for history — queries that want live
  positions filter `?where[closedAt][exists]=false`. It is about *this account's* position;
  `lifecycle` is about the instrument. A delisted holding is usually still held.
- **Money is always a group**, built by `src/fields/money.ts`: an amount, a currency and
  an `asOf` date in one field, with a group-level `validate` that rejects an amount with
  no currency and a group-level `beforeValidate` that turns an incoming `null` into a group
  of nulls. That second one is small and load-bearing: `null` is the obvious way to ask for a
  money figure to be cleared, and Payload's field traversal cannot descend into a null group —
  it would answer 500 rather than clear anything (`test/buyZone.test.ts` guards the same hazard
  from the other side). An amount without a currency cannot be converted or totalled, and a flat
  `amount`/`currency` pair makes that failure easy to write. `costBasis`, `manualValue`
  and `research.intrinsicValue` all come from that helper (the last with `valuePerShare`
  as its amount). `asOf` is part of the helper rather than something each call site
  appends, because a money figure here is only as good as its date — `manualValue.asOf` is
  what `user-settings.manualValueStaleAfterDays` is measured against. It is emitted *after*
  `extraFields` so a caller's own fields keep their position in the admin and in
  `payload-types.ts`. `costBasis.asOf` is an informational snapshot, not P&L-grade
  accounting: nothing in this system tracks lots or realised gains.
- **`fx-rates.title` and `price-fetch-log.title`** are computed in a field `beforeChange`
  hook and read-only in the admin. Both collections are machine-written and had no field
  worth putting in `useAsTitle`; a list of a hundred rows all called `EUR` or `AAPL` is
  unusable. Both are built by `computedTitleField({ description, build })` in
  `src/fields/computedTitle.ts`, which also exports the `isoPrefix(value, length)` the two
  share — `10` for a day, `16` for a minute. Its `'?'` fallback is deliberate: this only
  ever feeds a display title, and a row reading `AAPL yahoo ok ?` beats one that refuses
  to save.
- **Collection hooks are typed against `src/payload-types.ts`**, not against hand-written
  `…Shape` interfaces — `CollectionBeforeValidateHook<Holding>`,
  `computedTitleField<FxRate>`, `Pick<User, 'role'>` in `src/access/owner.ts`. The
  generated types are regenerated by `pnpm run types` and gated by CI's drift check, so a
  field that is renamed or retyped breaks the hook that reads it at compile time. A local
  interface describing the same shape cannot do that; it just quietly goes stale.
  `Holdings.shownFor(source)` is the same idea for the three `admin.condition`
  predicates — one typed helper instead of three `data?.['valuation'] === …` literals.
- **`tags.color` is validated** against `/^#[0-9a-f]{6}$/i`, empty allowed. It is a plain
  text field that the front end will read straight into a style attribute; the field is
  optional, so blank stays legal, but a malformed value is rejected at the edge rather
  than rendering as nothing later.
- **`artifacts.year`** is bounded to 1900–2200. It is a fiscal year, not a number: the
  bounds catch a mistyped `20226` or a timestamp pasted into the wrong box.
- **`snapshots.valuedCount` / `snapshots.unvaluedCount`** are the day's completeness,
  promoted out of the `breakdown` JSON into real columns. Two things need them there.
  `apps/prices` compares the incoming run's `unvaluedCount` against the stored one and
  refuses to overwrite a complete snapshot with a degraded one, which it cannot do if the
  figure is only reachable by parsing a JSON blob; and a consumer wants
  `?where[unvaluedCount][greater_than]=0` to find the days it should draw as gaps rather
  than as a dip. Both are optional, so rows written before the migration read `null` — the
  degradation check treats an unknown stored count as "cannot tell" and writes, because
  refusing to write on an unreadable row would freeze that day forever.
- **`prices.checkedAt` and `fx-rates.checkedAt`** are the last refresh that confirmed the
  row, and they default to the write time. Staleness is measured against them; see
  [Staleness thresholds](../../docs/operations.md#staleness-thresholds).
- **`snapshots.date` is truncated to midnight UTC** by a `beforeValidate` hook. The column
  is `unique` and the admin picker is `dayOnly`, which together *look* like "one snapshot
  per day" — but the stored value is a full timestamp, so a `POST /api/snapshots` carrying
  `2026-08-01T14:32:00Z` sits happily beside one carrying `2026-08-01T09:00:00Z` and the
  index never fires. Since `apps/prices` writes this collection over REST, that is the
  path that matters. Normalising on write is what makes the unique index enforce the rule
  it was written for, rather than the admin UI being the only thing that respects it.
- **`holdings.account` is optional, and `null` means "held directly".** A flat or gold in a
  safe belongs to no broker, and inventing an account row for it was a lie the schema used
  to insist on. There is no sentinel "direct" account: absence is the representation. The
  consequence is that deleting an account is now safe — `holdings.account_id` is
  `ON DELETE SET NULL`, so the positions survive and come out held directly. `archived` is
  still the supported way to *close* an account whose history is worth keeping — and the two
  differ in what happens to the money: deleting keeps the positions open and moves them to
  held directly, archiving closes them where they are. See
  [Archiving an account closes the positions in it](#archiving-an-account-closes-the-positions-in-it).

`research` used to be the widest table at ~42 columns; converting the sixteen flat checklist
columns into the `research_checklist_items` child table took it back to ~27 (33 in
`_research_v`), comfortably inside D1's bound-parameter ceiling. That is the same reason
`indicators` and the two money groups are groups and `updates` is an array — a dozen more
flat top-level fields would put wide UPDATEs at risk. Add depth, not width.

**How `20260804_211500_checklist_templates` converts the old fixed checklist.** Three things
about it are deliberate and easy to get wrong if it is ever used as a template for another
array conversion.

- **It emits all eight rows for every note, not just the answered ones.** An unticked item
  with no evidence still becomes a row with `checked = 0` and a null note. Skipping those
  would look tidy and would silently rewrite the score: the display is `met of total` and
  `total` is now the number of rows the note carries, so dropping the unanswered five off a
  3-of-8 note turns it into a perfect "3 of 3". The denominator is the product, not an
  implementation detail.
- **It backfills `_research_v_version_checklist_items` as well as `research_checklist_items`.**
  `research` is `versions: true` and the admin offers *Restore this version* on every
  historical row, so a version left with an empty child set is a live "wipe this note's
  checklist" button. The `research` half is idempotent through a deterministic text id
  (`<research id>-<key>`) and `INSERT OR IGNORE`; the version table's `id` is an
  `integer PRIMARY KEY`, so that half converges on `WHERE NOT EXISTS (… _parent_id, key)`
  instead. `_uuid` is set to the id its live row will carry, which is what Payload itself
  writes there.
- **`checklist_template_id` is left null on both tables.** No template existed before this
  migration, so there is nothing truthful to point at; the eight converted rows are exactly
  the "Quality compounder" starter key-for-key, and an account that wants the pointer back
  attaches that template itself. Attaching it re-attaches by `key`, so nothing is lost.

`down()` throws. The sixteen source columns are gone by the end of `up()`, and the pre-migration
export taken by `deploy:database` is the only way back.

**Retention.** `prices`, `fx-rates` and `price-fetch-log` grow without bound — the compound
unique indexes stop exact duplicates but not accumulation, and nothing prunes them.
`snapshots` is the queryable long-term series with a natural ceiling of one row per day; the
raw tables behind it are what a future retention job should trim. See
[`docs/operations.md#retention`](../../docs/operations.md#retention).

### Users, roles and status

`users.access.create` is owner-only. Registration does not use it:
`POST /api/users/register` and `POST /api/users/complete-signup` in `src/auth/signup.ts` are
custom endpoints that answer only a request carrying the front-door header, which **`apps/web` and
nothing else** sends — see [The signup secret](#the-signup-secret). `register` creates an
`active` member with a random unusable password; `complete-signup` sets the password and
`_verified` from the link. The flow is in
[`docs/auth-plan.md`](../../docs/auth-plan.md#open-registration-replaces-the-approval-gate).

Two independent axes decide what an account can do.

| Field    | Vocabulary                                       | Who writes it            |
| -------- | ------------------------------------------------ | ------------------------ |
| `role`   | `owner` \| `agent` \| `member`, default **`member`** | owner only (field access) |
| `status` | `active` \| `suspended`, default `active` | owner only (field access) |

`_verified` is a third, orthogonal axis: it proves the mailbox. A signup is
`_verified: false, status: active`. The link flips the first. Login needs `_verified` and
refuses a suspended account. `stampSuspension` sets `suspendedAt` when the owner suspends an
account and clears it when the account is active again.

#### The defaultValue trap, which is why `role` defaults to `member`

When field-level access **denies** a write, Payload does not reject the request. It
deletes the incoming value and then applies the field's `defaultValue`
(`payload/dist/fields/hooks/beforeValidate/promise.js` + `getFallbackValue.js`). `role`
used to default to `owner`, from the days when only the owner could create a user at all.
Opening `access.create` to signup with that default in place would have made **every anonymous
signup an owner** — the field access would have stripped the attacker's `"role"` and then
handed them the keys anyway.

Three layers now stand between a stranger and a privileged account, in this order:

1. `defaultValue: 'member'` and `defaultValue: 'active'` — what a denied write falls back to.
2. Field access `create`/`update` = owner-only on `role`, `status`, `_verified`, `apiKey`
   and `enableAPIKey`. (The two API-key fields previously had restricted *read* and
   unrestricted *write*; a member who could mint a key would have held a credential that
   never runs `beforeLogin`.)
3. A collection `beforeChange` hook that re-stamps `role: 'member', status: 'active'` on
   any create whose author is not an active owner, discarding whatever the body said.

Redundant on purpose. This is the one place in the system where a single mistake gives
away everything.

**`_verified` is on that list because it did not used to be.** It is a Payload base field
and its stock access is `defaultAccess` — `Boolean(req.user)`, i.e. *any authenticated
user* (`payload/dist/auth/baseFields/verification.js`). While `create` was open, one signed-in
member could `POST /api/users` with `{"_verified": true}` and mint a pre-verified account
on any address it liked, skipping the mailbox proof entirely. The field is now re-declared
in `fields` with owner-only `create`/`update`; `mergeBaseFields` deep-merges a declared
field over the base one, so the rest of Payload's definition (the label, the admin
component) is inherited unchanged. `read` is deliberately left at `defaultAccess` so a
unverified user can still be told whether the mailbox step is done.

Re-declaring does not weaken `_verificationToken`, whose base access is already
`create: () => false, update: () => false` — stricter than owner-only, so it is left alone.
And it does not break confirmation: `complete-signup` writes `_verified` with
`overrideAccess`, below the field-access layer.

### Personal API keys

`auth.useAPIKey` is still on and still belongs to the `agent`: one key per user,
owner-minted, unscoped, encrypted under `PAYLOAD_SECRET`, no label and no revocation trail.
A member automating their own ledger needs something else, so `api-keys` and its meter
`api-key-usage` are tenant collections and a `pat_` bearer is a fourth credential —
deliberately the weakest one in the system. It reaches its own account and nothing else,
whoever minted it, and it is refused every write unless its scope says `read-write`.

`src/auth/personalApiKey.ts` is a custom `AuthStrategy`. It runs on every request, so it
returns `{ user: null }` on a regex miss before touching the database, and it never throws
(Payload swallows and logs a strategy's error, which would turn a bug into a silent
anonymous request). On a hit it looks the row up by `keyPrefix`, compares SHA-256 digests,
resolves the owning user, refuses anything not `active` and refuses the `agent` role, and
returns the user stamped with `_strategy: 'personal-api-key'` and
`_apiKey: { id, scope }`.

**Where the denial lives.** Not in the collections: in `src/access/owner.ts`. `isOwner`,
`isPrivileged` and `isHuman` each ask `!authedByKey(user)`, which closes `owner`,
`ownerField`, `ownerOrSelf`, `ownerOrHumanSelf`, `privilegedOrSelf`, `machineField`,
`mayEraseAccount` and `operatorReach` in one move — including
`tenantOwnerField.access.update`, which is what stops a key re-pointing a row at another
tenant. `surface.ts` repeats the test as a belt, `tenant.ts` wraps every write in
`writable()`, and `Users.ts` wraps `update`, `delete` and `unlock` in `sessionOnly()` so no
key can change a password or erase the account it belongs to. `api-keys` itself is
`sessionOnly` in every operation: a leaked key can neither enumerate its siblings nor revoke
one nor mint another.

`boundByQuota` is the one predicate that is *not* closed by `authedByKey`, and it is not an
exception to any of the above: it grants no reach, only a ceiling, and a ceiling belongs to
the account rather than to the door. "Per-tenant quotas" below has the reasoning.

**Two `users` endpoints are out of reach of all of that, and the middleware is what closes
them.** Payload's auth operations consult no collection access entry at all:
`payload/dist/auth/operations/logout.js` checks that `req.user` exists and belongs to the
collection, then writes `sessions = []` through `payload.db.updateOne` — below the layer
`sessionOnly()` and `writable()` sit on. A `read` key posting
`/api/users/logout?allSessions=true` would therefore have signed its holder out of every
browser session, the owner's included, and `/settings` — the only revoke screen — needs a
session to reach. `refresh-token` is the same shape. `KEY_BLIND_SEGMENTS` in
`src/auth/publicApi.ts` refuses both to any caller presenting a `pat_` bearer, before
Payload sees the request. **Do not move either back onto the allowlist**: there is no access
rule that would catch it. `me` and `access` stay reachable because they are reads, and
`/api/users/me` reporting `_strategy` is how a client tells a key from a session.

So a key writes nothing in `users`, with one honest asterisk: the server writes `lastUsedAt`
on the key's own `api-keys` row after the response, which is a write the caller asked for by
authenticating and cannot direct.

**Four things stop a caller forging the stamp**, and none of them is a string check on the
wire. This is the rationale that cannot live as a code comment, because comments are
stripped from `.ts` on write:

1. **`req.user` is only ever built by an auth strategy.** The other two strategies (the
   built-in API key and the local JWT) return a row out of the users table, and the users
   schema declares neither `_apiKey` nor `_strategy` as a field — so neither can carry them,
   whatever a request body says. `test/apiKeyAccess.test.ts` pins that: *it names nothing the
   users collection can carry*.
2. **The strategy name is `personal-api-key`, never `api-key`.** The latter is hardcoded by
   Payload's built-in key strategy, which is the `agent`'s. Reusing it would have made every
   agent request look like a personal key, and vice versa.
3. **Both halves of `authedByKey` fail closed.** It is true when `_strategy` names the
   personal strategy **or** when `_apiKey` is present at all — either marker alone is enough
   to deny. `keyMayWrite` reads only `_apiKey.scope`, so a stamp that lost its scope is
   read-only rather than unrestricted.
4. **The markers are never read off the wire.** The strategy writes them onto the user object
   it returns, after the hash has verified. There is no path from a header or a body to
   either field.

`createOwnRow` had to become `isTenantWriter` for this to work:
`isOwner` or an active-member check, with a key-blind `isOwner`, would have stopped an owner's
`read-write` key creating its own rows. `status === 'active' && role !== 'agent'` is
provably the same predicate for every actor that is not a key.

Minting is `POST /api/api-keys/mint` from a session. It hand-projects its response rather
than returning the created document, because the document Payload hands back under
`overrideAccess` still carries `keyHash` — the projection is the one place the plaintext
appears and the one place the hash is guaranteed absent. `keyPrefix` is `unique`, so the
endpoint retries once on the 48-bit collision. `lastUsedAt` is written on `ctx.waitUntil`
after the response, at most once every five minutes, with a mandatory `.catch` — an
unhandled rejection inside `waitUntil` fails the invocation.

The middleware sorts a `pat_` bearer into a verdict of its own and meters it in the **same**
per-IP bucket as any other API traffic. Both facts matter. It runs before authentication, so
`carriesApiKey` only reads the header's shape: a bucket of its own would have been a second
allowance that any anonymous caller could claim by alternating requests with and without an
invented `Bearer pat_…`. A bucket selected by an unvalidated header is a bucket chosen by the
caller. Keying it by the presented prefix is worse still for the same reason. Metering by the
*key* needs the row to have been looked up first, which is the next section.

#### Minting a key for an MCP connection

`POST /api/api-keys/grant` is the second door, and it exists because the first one cannot be
opened from where the MCP worker stands. `/mint` requires a session; `mcp.portofoliu.app` can
never have one, because `__Host-payload-token` is bound to `portofoliu.app`. So consent
happens on the web app and arrives here as a signed baton: a token from
`packages/shared/src/mcpGrant.ts` carrying `{scope, txn, userId}`, **Ed25519-signed** by a
private key `portfolio-web` alone holds and valid for 120 seconds. This worker holds only
`MCP_GRANT_PUBLIC_KEY`, the public half — enough to verify a grant, and no use at all for
producing one. The signature is checked *before* the body is parsed, and the `kind` claim
is checked after, so a consent *request* token can never be spent as a grant.

`src/auth/mcpGrant.ts` checks the front door, opens the grant with `openConsentGrant`,
resolves the named user through `activeHolder` (which refuses anything not `active` and
refuses the `agent` role), sets `req.user` to that member, and then mints through the **same**
`mintOneKey` and `mintedAnswer` the session path uses — same projection, same retry on the
`keyPrefix` collision, same guarantee that `keyHash` never leaves the worker.

**Both checks are load-bearing, and they answer different questions.** The front-door header
proves a first-party worker is calling. It says nothing about *whose* account is being acted
on, so on its own it would let a compromised `apps/mcp` mint a `read-write` key for any
`userId` it cared to name. The sealed grant is what proves an active member approved this
connection, in a real session, in the last two minutes. Removing either one is a privilege
escalation, not a simplification.

The label is stamped, not trusted: `connectionLabel` prefixes whatever the caller sent with
`MCP · ` unless it already starts with it, then truncates to `MAX_API_KEY_LABEL`. That prefix
is the only thing distinguishing a connection from a hand-minted key in `/settings`, and it
is decided here rather than by the caller.

The key comes back in the response body over the service binding and is never put in a URL —
see [`apps/mcp/README.md`](../mcp/README.md#the-plaintext-key-never-enters-a-url).

**The grant also has to carry this worker's own approval, from a sign-in that still exists.**
Before the web app signs a grant, it asks `POST /api/api-keys/approval` with the request's
`txn`. That endpoint takes the member's session, not a key or the agent. When that session is
more than `PASSWORD_FREE_CONSENT_SECONDS` (an hour) old, it also requires `currentPassword`,
checked through `provenHash` and the password-check limiter. It answers with an approval
sealed with `payload.secret` and bound to the user, the session id and the `txn`. The web app
puts that approval in the grant. `/grant` opens it, checks that it names the same user and
`txn`, and checks that its session is still in the user's `sessions`. A password change ends
every session, so a grant sealed before the change is refused with `SIGN_IN_ENDED` and mints
nothing. `GET /api/api-keys/approval?client=…` tells the consent screen whether the password
will be asked. It also says whether this member already holds a key for that client, because
approving replaces that connection (`retireEarlierConnection`, above).

**Removing a connection's key ends the connection.** `endConnectionOfKey`, an `afterDelete`
hook on `api-keys`, runs for a key with a `grantClient`. It calls the MCP worker's
`GrantErasure.revokeKeyGrants(owner, keyId)` over the `MCP` service binding, so deleting the
row in `/settings` revokes the OAuth grant that carried it. Otherwise the client could keep
renewing an access token for a key that no longer exists. The hook logs a failure and does
not throw: the key is already gone, and a key the CMS no longer knows answers 401 anyway (see
the meter below). Outside a worker, in a CLI run or a test, it does nothing.

**Each create the MCP server makes can carry a `requestId`.** That is the `requestId` field
on `accounts`, `holdings`, `research` and `alerts` (`fields/requestId.ts`). It is set once,
is never updatable, and is unique per owner through a composite `(owner, requestId)` index. A
retried create finds the row its first attempt made instead of adding a second. The length and
pattern come from `packages/shared/src/requestId.ts`, which the MCP tool inputs use too. D1
reports a violation of that index as an unhandled error, so the losing request of a race
answers 500. The MCP server reads by `requestId` after any failed create that carried one.

### Per-key limits and the usage meter

A key is an account, not an address. Two members behind one NAT shared a bucket and one
member on ten addresses had ten, so since #41 a resolved key is metered per key, per account
and per plan. `users.plan` is `free` or `plus`, assigned by the operator's hand;
`API_PLAN_LIMITS` in `packages/shared/src/plans.ts` is the one table of numbers, and
`wrangler.jsonc`'s `FREE_KEY_LIMITER` / `PLUS_KEY_LIMITER` mirror its `burstPerMinute` half.

**It is a route wrapper, not part of the auth strategy, and it has to be.** A throw from
`authenticate` is caught and logged by `payload/dist/auth/executeAuthStrategies.js` and the
request continues as **anonymous** — an auth strategy cannot refuse with a status. So
`metered()` in `src/auth/metered.ts` wraps `REST_GET`/`POST`/`DELETE`/`PATCH`/`PUT` in
`src/app/(payload)/api/[...slug]/route.ts`. That file carries a "do not modify" header and is
modified anyway: it is six exported consts and no script in this repo regenerates it. One
count per HTTP request — a `beforeOperation` hook would double-count nested operations and
miss custom endpoints. `OPTIONS` is not wrapped, because a preflight is not an operation.

The order is read, then decide, then increment. A request the budget refuses is **never**
counted, so "used today" never exceeds the allowance on screen; the gate can overshoot by the
width of the concurrent requests in flight, which the burst limiter already bounds, and the
count of *served* operations stays exact. That is the property that has to hold.

Both halves of that are raw SQL on the D1 binding, and both live in `src/auth/meter.ts`.
`recordOperation` is one `INSERT … ON CONFLICT (api_key_id, day) DO UPDATE SET operations =
operations + 1`: raw because Payload has no atomic increment, and a read-modify-write through
`payload.db` loses counts under exactly the concurrency that matters. It is **awaited** before
the response goes out, unlike `lastUsedAt` above. Deferring it to `ctx.waitUntil` costs
nothing in latency but makes the meter lag itself: the next request's read can land before the
previous request's write, so `RateLimit-Remaining` stops falling and the budget serves past its
own limit. A stamp may be late; a count that money will one day be taken on may not. `usedToday` is one `SELECT SUM(operations) … WHERE owner_id = ? AND day = ?`: raw
because a `payload.find` has to be told how many rows to read, and any number chosen for that
is wrong — revoking and re-minting keys inside one day leaves more rows for that day than the
account has keys, and a capped read would silently *undercount* the busiest accounts. The
statements are pinned to the column names in
`src/migrations/20260806_192409_api_key_usage.ts`, whose composite **unique** index on
`(api_key_id, day)` is what the `ON CONFLICT` clause names — that index is not one Payload
would generate, and removing it would silently turn every write into a fresh row. Failures
are logged and swallowed: a broken meter must not take the API down.

The day is the **UTC** calendar day (`usageDayOf`), and both refusals say so. Revoking a key
sets `api_key_usage.api_key_id` to null rather than removing the row — the operations
happened, and the account's daily total still counts them; `/settings` lists per live key.

Both refusals are `429` and are distinguishable in a log without reading the status: the
burst one begins *This key…* and carries `Retry-After: 60`, the budget one begins *This
account…* and carries `Retry-After` set to the seconds left until midnight UTC. Every keyed
response carries `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset`, refusal or
not, so an agent can pace itself without provoking a 429. A missing limiter binding or a
throw from one fails **open** and is reported at error severity naming the binding, through
the same `withinRateLimit` and the same `workerLog('portfolio-cms')` envelope the middleware
uses — so one `wrangler tail --status error` finds both of this worker's limiter reports.

**A `pat_` bearer that matches no key is refused with 401** and
`WWW-Authenticate: Bearer error="invalid_token"`, before Payload runs. This happens when the key
was removed or never existed. It is the one way a client can tell a dead key from a refusal: a
key that resolves keeps every ordinary refusal at 403, and so does a key whose holder is no
longer active. The MCP worker reads the 401 as the end of the connection.

Session traffic pays nothing: no `pat_` bearer means the wrapper hands straight to the
handler. A keyed request resolves its key once — `resolveKeyHolder` memoises the hit in an
`AsyncLocalStorage` for the life of the request and the strategy takes the memo only when the
token matches, falling back to the two reads it already did if the context is ever lost
across a Next boundary. No pruning job: one row per key per active day is a few hundred a
year for a busy account, and account erasure takes them with everything else.

### The signup secret

Field access decides what an anonymous create may *say*. It does nothing about an anonymous
create happening **at all**, and that was the expensive hole. An open signup endpoint in a
loop mails an attacker-chosen address on every iteration and leaves a row behind each time: a
quota burn, a reputation attack on a domain publishing `DMARC p=reject`, and unbounded growth,
all from one `curl`.

`POST /api/users` is therefore owner-only, and the signup endpoints in `src/auth/signup.ts` —
`register`, `complete-signup`, `link-address` and `resend-verification` — answer `403` unless the request passes
`carriesFrontDoorSecret`. That compares an `X-Signup-Secret` request header against the
`SIGNUP_SECRET` Worker secret, in constant time and length-first. `cmsFetch` in
`apps/web/app/lib/cms.server.ts` sets the header over the private service binding, so a
direct call to `https://cms.portofoliu.app/api/users/register` answers `403`. `register`
also sends no second verification mail to one address within 10 minutes, and answers `409
registration-full` when `MEMBER_CAP` (a wrangler var, 150) confirmed active members exist.

Three properties worth being explicit about:

- **It fails closed.** An unset or empty `SIGNUP_SECRET` makes every signup endpoint answer
  `403`. A CMS deployed without the secret cannot register anybody, which is the correct
  failure for a private system.
- **It is not authentication.** It is a shared bearer value that says "this request came
  through the front door". It is what keeps anonymous abuse off the CMS's public hostname;
  the per-IP limits that keep the abuse off the *front door* live in `apps/web` (see "Rate
  limiting" in [`apps/web/README.md`](../web/README.md)).
- **It closed the enumeration tell too.** `apps/web` masks a duplicate address behind the
  same "check your inbox" screen as a success, but the CMS endpoint answered a distinct
  `400` to anyone who asked it directly. Nobody can ask it directly any more.

It is read through `src/env.ts`, the one module in `src/` allowed to touch `process.env`
(`biome.jsonc` has the override, and its comment says why). `@opennextjs/cloudflare` copies
the Worker's bindings into `process.env` at request time — `populateProcessEnv` in
`dist/cli/templates/init.js` — so the same read works in the deployed Worker, under
`next dev`, and under the `payload` CLI, which no binding-based reader manages.

Set it once per worker, with the **same value** on both:

```bash
SECRET=$(openssl rand -hex 32)
printf '%s' "$SECRET" | wrangler secret put SIGNUP_SECRET --name portfolio-cms
printf '%s' "$SECRET" | wrangler secret put SIGNUP_SECRET --name portfolio-web
```

Locally it has to exist three times — `apps/cms/.env`, `apps/cms/.dev.vars` and
`apps/web/.dev.vars` — for the same reason `PAYLOAD_SECRET` exists twice. Rotating it means
setting both worker secrets and deploying both workers; between the two deploys, signup
answers "something went wrong on our side".

#### It now gates more than signup

`apps/web` puts the header on **every** call it makes, and `src/middleware.ts` treats its
presence as "this request came through the front door". That is what makes it possible to
refuse Payload's anonymous-only auth endpoints on the public hostname while leaving them
working for the product. The variable and header names are unchanged — renaming a header
across two independently deployed workers breaks recovery for the window between the two
deploys — but the module is now `src/auth/frontDoor.ts` and reads
`carriesFrontDoorSecret(headers)` / `fromFrontDoor(req)`.

`src/env.ts` reads the value from the Cloudflare binding first and falls back to
`process.env`. The binding is the load-bearing half: the middleware runs in Next's **edge**
runtime, whose build does not bake worker secrets into the bundle (they are absent from
`.next/server/middleware-manifest.json`'s `env` block), and `node:process` is not even
resolvable there — importing it fails the build outright.

### The public-origin guard

`src/middleware.ts` is the only code in this worker that runs before Payload. It matches
`/api/:path*`. For every caller, front door included, it first refuses a query string with more
than 50 `[in]` values (`src/inListGuard.ts`); see
[Every `[in]` list is split at 50](../prices/README.md#every-in-list-is-split-at-50). Then, for callers without the front-door header, refuses `forgot-password`,
`reset-password`, `verify/*`, `resend-verification` and `first-register` outright, rate
limits `login` and `unlock` at 8/minute per IP, and rate limits the rest of `/api` at
600/minute per IP. `/admin` is not matched at all. That last number is a flood ceiling and
nothing else — a caller holding a key is bound by its plan's limiter, which sits behind this
one and is described in [Per-key limits and the usage meter](#per-key-limits-and-the-usage-meter).

**Per IP means per IP, and a caller without one is not metered.** `rateLimitKeyFor` returns
`null` when the request carries no `CF-Connecting-IP`, and a `null` key skips the limiter.
The edge sets that header on everything arriving at the custom domain and a client cannot
suppress it, so its absence means the request did not come from the public internet — it
came over a service binding, from inside the account. Two callers do that: `apps/web`,
which also presents the front-door header and never reaches this code, and the `apps/prices`
cron, which presents only its API key. The cron is deliberately *not* given the front-door
secret: that secret also unlocks `users.create` and the account-recovery endpoints, and a
price refresh has no business holding it. Before this, every such caller was filed under the
literal key `api:unknown` — one global bucket for the entire agent path, which capped the
cron at the per-IP allowance meant for one stranger. A tenant with ~150 symbols overruns it
inside the minute a run occupies, and the overflow arrives as
per-symbol `429`s that `storeOneSymbol` records as ordinary non-fatal errors, so it presents
as a price-source problem rather than as the CMS refusing its own cron.

Two things it deliberately does **not** refuse, each because refusing it would break the
admin panel:

- **`POST /api/users/login`** — the admin's own sign-in form posts there from the browser
  (`@payloadcms/next/dist/views/Login/LoginForm`), so refusing it locks the owner out of
  `/admin`. It is rate limited instead.
- **`POST /api/users`** — the admin's "create user" form posts there too, and the
  collection already carries the right check (`isOwner(req.user)`).

What it does break, knowingly: `/admin/forgot` and `/admin/reset/<token>`. Both post to
refused endpoints. Neither is reachable from any email this system sends — the templates
build every link from `WEB_ORIGIN` — so recovery for the owner goes through
`https://portofoliu.app/forgot-password` like everybody else's.

### Per-tenant quotas

`src/hooks/quota.ts` caps what one active member may occupy: 20 accounts, 300 holdings,
200 research notes, 100 tags, 500 calendar entries, 20 policy documents, 50 documents,
10 personal API keys, 200 MB of uploads in total and 25 MB in any one file. `capDocuments(collection)` is a `beforeValidate` hook on
each tenant collection; `capUploadedBytes` is a `beforeChange` hook on `artifacts` that
sums the tenant's stored `filesize` — bounded by the document cap, so it reads at most 50
rows.

The **row** caps are create-only, and that is correct: editing a row adds no row, so a
member at the ceiling can still edit and delete. The **byte** caps are not, because an
edit does add bytes. Payload processes a replacement file on update for an upload
collection and `artifacts` sets no `upload.filesize`, so a create-only byte check would be
bypassed by creating a 1 KB artifact and then PATCHing a 4 GB file over it. Both byte caps
therefore run on update as well. On update the total is measured over the tenant's *other*
rows, so replacing a 10 MB file with an 11 MB one costs 1 MB and not 11; an update
carrying no file at all is left alone and costs no query.

`capQuoteSymbols` is the third kind: a cap on the research notes carrying a non-empty
`quoteSymbol`, which bounds what one member can make the prices worker fetch every 15
minutes. The ceiling is `user-settings.researchQuoteSymbolCap` when that account has one and
`MEMBER_RESEARCH_QUOTE_SYMBOLS` (100, times the account's ceiling factor) otherwise — unlike
`MEMBER_DOCUMENT_QUOTAS`, raising it
for one member is a PATCH and not a redeploy. The field is owner-writable only (`ownerField`
on create and update), because members may update their own settings row and a self-served
ceiling is not a ceiling. It is not create-only either, for the same reason the byte caps are not — the
cost is added by *filling the field in*, which an update does as readily as a create. It
fires only on the empty → non-empty transition, so re-pointing a note that already prices
is free, and it normalises a blank or whitespace-only value to `null` so "unset" has one
representation in the column the count and the worker both filter on.

**Only the `agent` is exempt.** `boundByQuota` returns `null` for the identity that is
`isPrivileged` but not `isOwner` — the active `agent`, not acting through a key — because
it writes for no member and holds no ledger of its own. Everyone else, the owner included,
is bound; the difference is the ceiling, and `boundByQuota` returns it as a factor beside
the owner id. `OWNER_CEILING_FACTOR` is 10, so the owner gets 200 accounts, 3,000 holdings,
100 keys, 2 GB of uploads and 1,000 priced notes. That is generous enough that the owner's
own tenant (6 accounts, 7 holdings after a year) will never meet it, and it is still finite,
where the earlier `isPrivileged` exemption meant no ceiling at all.

**The factor is keyed on the role and not on the surface,** deliberately, and this is the
one place that differs from `isOwner`. A ceiling is a property of the *account*, not of the
door a request came through: `countOwnRows` counts the same rows either way, so an owner
whose session had filled 50 accounts would otherwise see their own `pat_` key refused with
"the limit of 20 accounts" against a tenant holding 50. This is not the `isPrivileged`
mistake the root `CLAUDE.md` warns about — nothing here answers "may this cross tenants?",
which `access/owner.ts` still answers alone, and every count still goes through the
owner-scoped helpers.

The per-*file* 25 MB is not multiplied. It bounds one request rather than what an account
may hoard, and Cloudflare's own request-size limit sits below anything a factor would buy.

The refusals are `APIError(…, 400)` with a sentence a person can act on, not a constraint
name — and the tail of that sentence changes with the factor, because "ask the owner to
raise the limit" is nonsense advice to give the owner.

#### What each role is for

| Role     | Meaning                          | Reaches `/admin` |
| -------- | -------------------------------- | ---------------- |
| `owner`  | The human administrator.         | yes              |
| `agent`  | Machine identity (prices worker).| no               |
| `member` | A signed-up human.               | no               |

`access.admin` is owner-only, and the admin app redirects everyone failing it out of every
non-public admin route. Agents deliberately keep full write access to `research`,
`holdings` and the rest — an agent that cannot edit a thesis is useless. The boundary being
defended is identity and credentials, not data.

`access.read` on `users` is no longer "any authenticated user". The owner and the agent see
every row; anybody else sees only their own (`privilegedOrSelf` in `src/access/owner.ts`).
Before public signup that rule was harmless; afterwards it was a directory of every address
in the system. `apiKey` and `enableAPIKey` keep their field-level read access (`selfField`),
so even the agent's listing shows the owner's row with those fields stripped.

#### Suspending somebody

Open the user in the admin, set **Status** to Suspended, save. `stampSuspension` stamps
`suspendedAt`, every session ends in the same write, and the daily purge deletes the account
12 months later. Nobody is mailed. Setting the status back to Active clears `suspendedAt`.

**Provisioning follows usability, not a decision.** The `afterChange` hook
`provisionWhenUsable` calls `provisionAccount` in `src/auth/provision.ts` the first time an
account is verified, active and not the agent: from the signup link, or when an owner
creates an account already confirmed. It creates the `user-settings` row with the defaults
from `DEFAULT_USER_SETTINGS` in `@portfolio/shared`, the methodology policy and the starter
checklists. It writes with `overrideAccess` because `user-settings.create` is owner-only —
provisioning is a server-side act, not something a member performs — and each step checks for
an existing row first, so suspending and reactivating an account does not pile up rows. A
failure is logged (`{"msg":"provisioning failed"}`) and never undoes the save.

#### Passwords and lockout

`auth.maxLoginAttempts: 5` and `auth.lockTime: 600000` are written out rather than
inherited: they are Payload's current defaults, and stating them means an upstream change
cannot silently loosen the lockout. `auth.cookies.secure` is `true` — Payload defaults it
to `false`, which is simply wrong for an https-only admin, and it does not touch `apps/web`
(which never lets a browser see a CMS cookie).

The password floor is **12 characters**, and it takes two hooks to cover the two shapes
Payload hands a plaintext password in. Payload's own floor is three (`minLength = 3` in
`fields/validations.js`), set back when nobody could register.

- `beforeValidate` catches create and update, where the plaintext sits in `data.password`.
- `beforeOperation` catches `reset-password`. This used to read "it does **not** cover
  reset-password … the `/reset-password` screen in `apps/web` … is the only way in to that
  operation", and that second clause was simply false: `POST /api/users/reset-password` is
  a public endpoint and a valid token plus a two-character password went straight through.
  The hook is real now. `resetPasswordOperation` hashes before it runs `beforeValidate` and
  passes it the *user document* rather than the request body, which is why the first hook
  cannot see the password — but it calls `buildBeforeOperation` with
  `operation: 'resetPassword'` **first**, and that hook receives `args.data`, which is the
  request body: `{ token, password }`. That is where the floor is enforced, and it is
  enforced identically whichever client asks.

**Sessions do not accumulate.** `useSessions: true` appends a row to the user's `sessions`
array on every login, which looked like unbounded growth in a JSON column. It is not:
`addSessionToUser` runs `removeExpiredSessions` over the array before pushing
(`payload/dist/auth/sessions.js`), so every login also garbage-collects. Logout removes its
own entry; deleting the array by hand signs the user out everywhere.

**A reset now evicts every other session.** The same `beforeOperation` hook marks
`req.context.resettingPassword`, and a `beforeValidate` hook empties `sessions` on the
document Payload is about to write when it sees that mark. The ordering inside
`resetPasswordOperation` is what makes this work and is worth stating, because it is not
obvious: `beforeValidate` runs *before* `payload.db.updateOne`, and `addSessionToUser` runs
*after* it. Emptying the array in the hook therefore persists as empty and the new session
is then pushed onto it — the person completing the reset stays signed in, and everyone else
holding a token for that account is out. Without it, someone who reset a password because
an intruder had it would have handed the intruder a session that outlived the change.

#### Resending a confirmation link

`POST /api/users/resend-verification` is a custom endpoint in `src/auth/signup.ts`. It mints
a fresh `_verificationToken`, stamps `verificationRequestedAt` and mails it with the same
template and the same code path registration uses. A link expires after 24 hours, so a member
who waited too long needs a new one. No second mail goes to one address within 10 minutes.

Three properties, all deliberate:

- **It is not an oracle.** Unknown address, already-confirmed address, send failure: all
  three answer `{"message":"Success"}`, exactly as `forgot-password` does.
- **It is behind `X-Signup-Secret`**, like registration, so it is not a second anonymous
  mail trigger on a public hostname. `apps/web` rate-limits it on the way in.
- **It reads and writes through `payload.db` directly**, not `payload.find`/`payload.update`.
  `payload.find` runs `afterRead` field hooks, which *decrypt* `apiKey`; writing that
  document back through `db.updateOne` — which does not run the `beforeChange` hook that
  re-encrypts it — would store the key in plaintext. The raw adapter round-trips the row
  unchanged.

The full permission matrix, how to generate and rotate a key, and the authentication header
are in [`docs/api.md`](../../docs/api.md#roles-and-statuses).

`scripts/seed.ts` provisions the `agent` user and writes `AGENT_EMAIL`, `AGENT_PASSWORD`
and `AGENT_API_KEY` into `.admin-credentials.local` alongside the owner's; `apps/prices`
runs as that identity.

## The admin wears the app's clothes

`/admin` is a Portofoliu screen, not a Payload screen. Only owners can reach it
(`access.admin` is `isOwner`), and a member who lands there should be told where to go
rather than shown a stock CMS login. Four pieces do that, all of them in
`admin` in `payload.config.ts` plus `src/components/`:

| Piece | Where | What it is |
| --- | --- | --- |
| `graphics.Logo` | `components/Logo.tsx` | The `Portofoliu.` wordmark on `/login`. |
| `graphics.Icon` | `components/Icon.tsx` | The `P.` mark in the step-nav. |
| `beforeLogin` / `afterLogin` | `components/*Login.tsx` | The lede that names this as admin and points a member at the app, and the colophon under the form. |
| `beforeDashboard` | `components/BeforeDashboard.tsx` | The same orientation, once past the door. |

**The theme is one file: `src/app/(payload)/custom.scss`.** Payload wraps every one of its
own rules in `@layer payload-default`, and an unlayered rule beats a layered one *whatever*
its specificity — so nothing in that file needs `!important` and nothing in it should grow
one. A rule that is not landing has the wrong selector, not too little weight.

**That cuts both ways, and it is the one trap in the file.** An unlayered declaration also
outranks Payload's layered `:hover`, `:focus-visible` and `--disabled` variants of the same
property. Payload carries the whole disabled treatment of a primary button in the same four
custom properties it uses for the enabled one, so an unqualified `.btn--style-primary`
override leaves a disabled Save indistinguishable from a live one; the same happened to the
sidebar group headers' hover colour. Every override here that touches a property Payload
varies by state either opts out of the state (`:not(.btn--disabled)`) or restates it. A
Payload upgrade that adds a new state rule will fall into this silently — it is worth a
look after one.

Colour is restated rather than re-invented. `--color-base-0 … 1000` is a single warm-neutral
ramp; Payload maps it to `--theme-elevation-*` straight through in light mode and
**inverted** in dark (elevation-0 = base-900, elevation-800 = base-100), so one ramp has to
read from both ends. The anchors are the app's own tokens: base-0 / base-900 are
`--color-surface` light and dark, base-150 / base-750 are `--color-hairline`. `--theme-bg`,
`--theme-input-bg`, `--theme-text` and `--theme-border-color` are then pinned outright,
which is what produces the app's *paper under surface* layering. The success, error and
warning ramps are re-hued to the app's `accent`/`up`, `down` and `flag`.

Both schemes are written out in full, and that is not redundancy: because these rules are
unlayered they also outrank Payload's layered `html[data-theme='dark']` block, so light
values alone in `:root` would leak into dark mode.

The fonts are the app's — Fraunces, Spline Sans, Spline Sans Mono, self-hosted from
`@fontsource-variable/*` and imported by `src/app/(payload)/layout.tsx`. That file carries
Payload's "generated, do not modify" banner; the three imports at the top are deliberate.
SCSS cannot take their place — Sass turns `@import` of a `.css` path into a runtime
`@import url(…)` rather than inlining it, so the import has to sit in a module Next handles.

`defaultOGImageType: 'off'` is the one `admin.meta` setting that changes behaviour rather
than wording. With the default (`'dynamic'`), Payload stamps every admin page with an
`og:image` pointing at a card it renders itself, Payload-branded. Turning it off drops the
tag; `/api/og` still exists and still costs the same bytes — it just answers 400 — so this
is about what the pages claim, not about the bundle. `robots: 'noindex, nofollow'` is
**not** set here, because Payload already defaults to exactly that; the `(frontend)` route
does set it, since Next does not.

`public/favicon.svg` is the same mark with fixed colours and a `prefers-color-scheme`
switch, since a favicon gets no CSS variables. The public page at `/` — the one screen this
worker serves under its own origin — restates the tokens in plain CSS in
`src/app/(frontend)/styles.css`; it is neither the admin nor the app, and imports neither
one's stylesheet.

**One thing is deliberately left alone.** Payload resolves its light/dark theme from a
cookie and defaults to light, while the public page at `/` follows the OS through
`light-dark()`. A visitor on a dark desktop therefore gets a dark `/` and a light `/admin`
until they set the theme once in Payload's account screen. Closing that gap means a
pre-paint script writing `data-theme` on `<html>` before hydration, in the generated
layout, against a value Payload has already server-rendered — a hydration hazard for a
one-time annoyance on a panel with one or two users.

## Local development

`PAYLOAD_SECRET` has to exist twice, with the **same value** in both files. `SIGNUP_SECRET`
has to exist four times — twice here, and once each in `apps/web/.dev.vars` and
`apps/mcp/dev/.dev.vars`. The MCP consent baton needs two more values, and they are **not** the
same everywhere: a symmetric `MCP_CONSENT_REQUEST_SECRET` shared by `apps/web` and
`apps/mcp` only, and an Ed25519 keypair whose private half goes to `apps/web` alone:

```bash
cp .env.example .env
cp .dev.vars.example .dev.vars
openssl rand -hex 32     # PAYLOAD_SECRET: paste the SAME value into both files
openssl rand -hex 32     # SIGNUP_SECRET: both files here, apps/web and apps/mcp
openssl rand -hex 32     # MCP_CONSENT_REQUEST_SECRET: apps/web and apps/mcp only
bun ../../scripts/mcp-grant-keypair.ts
#   MCP_GRANT_SIGNING_KEY -> apps/web/.dev.vars ONLY
#   MCP_GRANT_PUBLIC_KEY  -> .env and .dev.vars here, and apps/mcp/dev/.dev.vars
pnpm dev
```

`.env` is read by Node (Next dev server, `payload` CLI); `.dev.vars` is injected into the
Workers runtime. If the two disagree, sessions signed on one side are rejected by the
other and the local admin logs you out with spurious "invalid token" errors.
`payload.config.ts` throws outright if the secret is missing. Neither file is committed.

This is the only place the secret procedure is documented — the `.example` files just
point back here.

### The first account

`stampSignupDefaults` turns every create it does not recognise as the owner's own act into
a member, and an empty database has no owner to be recognised as. Payload's own
`/admin/create-first-user` screen cannot get past it either — the hook is `beforeChange`,
so `overrideAccess` does not skip it, and the account it makes is an unverified member.
`scripts/create-first-owner.ts` is the bootstrap out of that: it creates the member,
promotes it to a verified owner, provisions it, mints an API key and writes
`.admin-credentials.local`, which
`../../scripts/seed.ts` reads.

```bash
OWNER_EMAIL=... OWNER_PASSWORD=... pnpm run payload run scripts/create-first-owner.ts
```

It goes through the Payload local API, so the server need not be up — but the migrations
must already be applied, and it refuses a database that holds any account at all. CI runs
it on every pull request; see the `e2e` job in `.github/workflows/ci.yml`.

## Deploying

The deployed worker does not read `.dev.vars`; its secrets are set once, directly on the
worker:

```bash
wrangler secret put PAYLOAD_SECRET    --name portfolio-cms  # one time only
wrangler secret put SIGNUP_SECRET     --name portfolio-cms  # same as portfolio-web and -mcp
wrangler secret put MCP_GRANT_PUBLIC_KEY --name portfolio-cms  # public half; also on -mcp
pnpm run deploy
```

`deploy` runs `scripts/deploy-guard.ts`, then `deploy:worker`. `deploy:worker` =
`deploy:database` then `ship:app`, and it runs its own builds — there is no need to
`pnpm build` first. `deploy:app` runs the guard, then `ship:app`, and skips the database.

- `deploy:database` runs `backup:database` first, then `payload migrate` with
  `NODE_ENV=production CLOUDFLARE_ENV=remote`. `CLOUDFLARE_ENV=remote` is what flips
  `getPlatformProxy()` to remote bindings and binds it to the real D1; it then runs
  `PRAGMA optimize` against it. This is the only code path that touches production data.
- `backup:database` is `scripts/backup-database.ts`, run with Bun. It exports the remote D1
  only when a migration is actually pending, and it is chained with `&&`, so **if the export
  fails the migration never starts.**
- `ship:app` runs `opennextjs-cloudflare build && opennextjs-cloudflare deploy`. The deploy
  step passes `--var DEPLOYED_COMMIT:<HEAD>` through to `wrangler deploy`. `GET /version`
  (`src/app/(frontend)/version/route.ts`) returns it as `{ commit }`.

**The migration rules are not optional and they are not obvious** — D1 does not implement
`PRAGMA foreign_keys=OFF`, so a drizzle-generated table rebuild passes locally under
miniflare and dies half-applied against production. Read
[`docs/operations.md#migration-rules`](../../docs/operations.md#migration-rules) **before**
committing a generated migration, and
[`docs/operations.md#backups-and-restore`](../../docs/operations.md#backups-and-restore) for
the backup gate, the 10-file retention and how to restore.

Create new migrations with `pnpm run payload migrate:create`; they are committed under
`src/migrations` and are the source of truth for both the local and remote schema.

## Origins, CORS and CSRF

`payload.config.ts` pins three things to the deployed host:

| Key         | Value                                                                        |
| ----------- | ---------------------------------------------------------------------------- |
| `serverURL` | `CMS_ORIGIN` from `@portfolio/shared` — `https://cms.portofoliu.app`          |
| `cors`      | that origin plus `https://portofoliu.app`                                    |
| `csrf`      | the web origin (Payload appends `serverURL` itself during sanitisation)       |

`serverURL` is what Payload builds the upload `url` field, the admin panel's absolute
asset URLs and the password-reset link in outgoing mail from. It has to equal `CMS_ORIGIN`
exactly: `apps/web`'s artifact proxy compares the URL the CMS hands back against that
constant and refuses anything from a foreign origin, so a drifted value turns every
document download into a silent 404. Override it with `CMS_SERVER_URL` when running a
local `next dev`, which is also when `csrf` picks up `http://localhost:3000`.

Setting these has one non-obvious consequence. A **non-empty** `csrf` switches on the
Origin check in `payload/dist/auth/extractJWT.js`, which then rejects any cookie-bearing
request that carries neither an allowlisted `Origin` nor a browser `Sec-Fetch-Site`.
Service-binding calls from `apps/web` have neither, so `apps/web/app/lib/cms.server.ts`
sets `Origin` explicitly on every call. Removing that header 401s the whole front end.

`auth.cookies.domain` is deliberately **left unset** on `users`. `web` is on the
`portofoliu.app` apex and `cms` on a subdomain of it; a `Domain` attribute would widen the
CMS session cookie across the entire registrable domain, and nothing needs that — the
browser never receives a CMS cookie at all, because `apps/web` holds the token behind its
own host-locked `__Host-payload-token` and forwards it over the binding. This is the
rationale that used to sit as a comment in `payload.config.ts`; it lives here because the
repo's comment-stripping hook eats prose in `.ts` files.

## Email

`wrangler.jsonc` declares a `send_email` binding named `EMAIL`, backed by Cloudflare Email
Sending on `portofoliu.app` (DKIM selector `cf-bounce`, DMARC `p=reject`).

Deliverability is checked end to end: a password-reset link sent from
`no-reply@portofoliu.app` must reach a Gmail address **in the inbox, not the spam folder**,
and inbound mail to `privacy@portofoliu.app` must arrive through Email Routing. "It was
delivered" is not the same claim as "it was not filtered", and only the second one means a
member can actually recover an account. Run both after any change to the zone's DNS, its
routing rules, or the sending domain. On `portofoliu.app` both checks are still open after the
2026-12-03 cutover; gate 3 in `docs/legal-copy.md` tracks them (ADR-005).
Payload sends through `src/email/cloudflare.ts`, a local adapter: there is no first-party
`@payloadcms/email-cloudflare`, and the community packages that exist are weeks old and
single-maintainer, which is not what should stand between the owner and account recovery.
Payload's adapter interface is four fields wide, so the file is short.

Mail goes out as **Portofoliu &lt;no-reply@portofoliu.app&gt;**. The binding
is read lazily, at send time, through the same `getCloudflareContext()` result the D1 and
R2 bindings come from — resolving it eagerly would break `payload migrate` and
`next build`, neither of which has a binding at all. Outside a deployed Worker the adapter
throws a named error rather than failing silently.

Three templates live in `src/email/templates.ts`, all plain inline-styled HTML:

| Template            | Sent by                              | Links to                              |
| ------------------- | ------------------------------------ | ------------------------------------- |
| Confirm your email  | `auth.verify.generateEmailHTML`      | `<web>/verify?token=…`                |
| Reset your password | `auth.forgotPassword.generateEmailHTML` | `<web>/reset-password?token=…`     |
| New account (to every owner) | `complete-signup`, once per account when the link sets the password | `<cms>/admin/collections/users/:id` |

The first two **must** be overridden. Payload's defaults point at the admin panel
(`serverURL` + `/admin/users/verify/<token>` and `/admin/reset/<token>`), and members never
reach the admin. The web origin comes from `WEB_ORIGIN` in `@portfolio/shared`, not from
`req`: mail is sent while handling a call that arrived over a service binding, so the
request carries the CMS's own origin and nothing about where the human is.

**Signup needs the `EMAIL` binding to exist.** Payload sends the verification mail *inside*
the create request, and this adapter throws by name when the binding is absent — so a
`next dev` signup writes the user row and then fails the request. That is deployed-Worker
behaviour by design; it just means the signup flow cannot be exercised end to end against a
local CMS.

**Reserved domains are dropped, not sent.** Anything addressed to `.invalid`, `.test`,
`.example`, `.localhost` or `example.com/net/org` (RFC 2606 and 6761) is logged and
skipped. Nothing behind those names can receive mail, so a send is a guaranteed bounce,
and a bounce on a domain publishing `DMARC p=reject` is reputation spent for nothing. The
check runs *before* the binding is resolved, which is what lets the e2e tenancy suite
create throwaway `@e2e.invalid` tenants against a local CMS that has no mail binding at
all — and, more importantly, means a throwaway address cannot fail a create halfway,
leaving a user row Payload has already written and can never confirm.

To check the wiring end to end:

```bash
curl -sX POST https://cms.portofoliu.app/api/users/forgot-password \
  -H 'Content-Type: application/json' \
  -H "X-Signup-Secret: $SIGNUP_SECRET" \
  -d '{"email":"<the owner address>"}'
# {"message":"Success"} — and `wrangler tail portfolio-cms` shows
# {"msg":"email sent","template":"reset-password","recipients":1}
```

The header is now required: without it that endpoint answers `403` on the public
hostname. That is the guard working, not a broken deploy.

## Notes

- **Workers Logs keep the lines this worker writes, for seven days, and no record per request**
  (`observability.logs.invocation_logs` is off). That record would hold the visitor's network
  address and the request path, and Payload's own `POST /api/users/verify/<token>` route
  carries a confirmation token as a **path segment**. The product does not call it:
  `complete-signup` takes the token in the request *body*, as reset does, and a body is never
  logged. `wrangler tail` still shows requests live.
- **The email log lines name a template, never a subject.** `emailTemplateName` in
  `src/email/templates.ts` maps a built subject back to a stable identifier
  (`verify-email`, `reset-password`, else `unnamed`), and `src/email/cloudflare.ts` logs
  that plus a recipient count. The removed new-signup notice carried the applicant's address
  in its subject, so logging subjects put an address into Workers Logs for seven days. `test/emailLog.test.ts` pins that neither log line
  carries a subject or an address; the mail binding still receives the real subject.
- **TypeScript stays on 5.9.x here** while the rest of the repo is on 7.x: Next 16 and
  Payload 3 are not yet validated on TS 7, which reports TS2882 on their side-effect
  imports. The pin lives in the `cms` catalog in `pnpm-workspace.yaml`. Revisit when both
  upstreams ship TS 7 support.
- `experimental.cpus: 1` in `next.config.ts` is required, not cosmetic: parallel page-data
  workers each boot their own miniflare and fight over the same local D1 file. Removing it
  fails the build 3 times out of 3.
- `r2Storage` keeps `clientUploads` off — see the comment in `src/payload.config.ts`
  (payloadcms/payload#15910, silent upload failures on R2).
- `compatibility_date` is pinned by the upstream Payload template and is intentionally
  not kept in sync with `apps/web` / `apps/prices`.
- `src/payload-types.ts` and `src/app/(payload)/**` are generated. `pnpm run types` now
  regenerates **all** of them — `types:cloudflare`, `types:payload` and
  `generate:importmap` — because CI's drift gate runs exactly that one script and then a
  bare `git diff --exit-code`. While `generate:importmap` sat outside the chain,
  `importMap.js` was a committed generated file that nothing in CI ever regenerated, so
  drift in it could not be detected. `generate:importmap` rewrites the file whenever its
  content differs, not only when a new import appears, so the gate is real.
- `types:cloudflare` passes `--env-file typegen.env` — an intentionally empty, committed
  file. Left to itself `wrangler types` discovers `.dev.vars`, folds `PAYLOAD_SECRET`
  into the bindings interface, and stamps a hash **of the secret's value** into the
  header comment. The committed `cloudflare-env.d.ts` then differed on every machine and
  CI's drift gate could never reproduce it. Nothing reads `PAYLOAD_SECRET` off the
  bindings — `payload.config.ts` takes it from `process.env` — so dropping it from the
  generated type costs nothing.
