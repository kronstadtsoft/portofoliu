# Authentication and multi-tenancy plan

Status: plan only — nothing in this document is implemented. Written August 2026 against
Payload 3.87.0 (verified from `apps/cms/node_modules/payload`), the live repo, and
current Cloudflare/provider documentation. Every claim marked **[verified]** was checked
against source code or vendor docs while writing; where something could not be verified
it says so.

> **The approval gate in this plan was removed on 2026-10-17** by
> [ADR-003](adr/003-open-registration.md). Statuses are now `active | suspended`, signup takes
> an address and the link sets the password, and `/awaiting-approval` is `/account-suspended`.
> The section "Open registration (replaces the approval gate)" below describes what runs; the
> rest of the plan keeps its original wording as the record of how the system was first built.

> **Two of this plan's prerequisites have since been met**, which invalidates some of the
> "verified" statements below. They are left in place because the reasoning around them is
> still the record of how the decision was reached.
>
> - **The sender domain exists.** The apps moved off `*.workers.dev` onto
>   `portofoliu.app`: `portfolio-web` serves <https://portofoliu.app> and
>   `portfolio-cms` serves <https://cms.portofoliu.app>, both Workers Custom
>   Domains on that zone. Only `portfolio-prices` is still on workers.dev, reached solely
>   through a service binding. Everything below that reads "the repo has no domain" or
>   "these workers are on workers.dev with no zone" is out of date. The WAF rate-limiting
>   rules dismissed below are now *reachable* — there is a zone — but still not **usable**
>   for the hourly cap they were wanted for: the counting period is plan-gated and the Free
>   plan stops at 10 seconds. See `README.md` and `apps/web/README.md`.
> - **Outbound email works, and it is Cloudflare's, not Resend's.** Cloudflare Email
>   Sending was enabled on the product's zone and, since the 2026-12-03 rename, runs on
>   `portofoliu.app` (DKIM selector `cf-bounce`, DMARC `p=reject`; see ADR-005).
>   `apps/cms` holds the `send_email` binding and Payload
>   sends through `apps/cms/src/email/cloudflare.ts`, a ~110-line local adapter written
>   because there is still no official `@payloadcms/email-cloudflare` and the community
>   packages are too young to trust with account recovery. The "no official Payload
>   adapter" objection to Email Service below therefore stands as stated but has been
>   answered rather than avoided. Sender: **Portofoliu &lt;no-reply@portofoliu.app&gt;**.
>   Only delivery is wired — no signup, no reset screens, no change to auth behaviour.
>
> A third detail changed too: the plan below asks for a `WEB_ORIGIN` env var on the CMS
> worker. It exists now as a plain exported constant in `@portfolio/shared`, next to
> `CMS_ORIGIN`, and `payload.config.ts` already imports it for `cors`/`csrf`.
>
> And a credential this plan never contemplated now exists. It assumes two — the session
> cookie and Payload's built-in per-user API key — where there are three: members mint their
> own **personal API keys** (`Authorization: Bearer pat_…`, scope `read` or `read-write`,
> stored only as a SHA-256 hash) from `/settings`. They are the weakest credential in the
> system: one tenant, no operator power, no `users` write, the owner's own key included.
> Nothing below accounts for them — see
> [`docs/api.md` § Personal API keys](./api.md#personal-api-keys) and
> [`apps/cms/README.md` § Personal API keys](../apps/cms/README.md#personal-api-keys).

The owner's decision, which this plan is built around: **true multi-tenancy** — each
approved user gets their own portfolio (accounts, holdings, research, artifacts, tags,
events, snapshots, settings) and never sees anyone else's. Market data (prices, fx-rates)
stays shared. Signup is public but **approval-gated**: a new user is inert until the
owner approves them in the CMS admin.

- [Recommendation summary](#recommendation-summary)
- [Ground truth: Payload 3.87 auth surface](#ground-truth-payload-387-auth-surface)
- [Email: the 2026 landscape and the decision](#email-the-2026-landscape-and-the-decision)
- [The approval gate](#the-approval-gate)
- [Roles and the status field](#roles-and-the-status-field)
- [Multi-tenancy: ownership model](#multi-tenancy-ownership-model)
- [Row-level access design](#row-level-access-design)
- [Replacing the settings global](#replacing-the-settings-global)
- [The D1 migration](#the-d1-migration)
- [The prices worker under multi-tenancy](#the-prices-worker-under-multi-tenancy)
- [Web app changes](#web-app-changes)
- [Email templates](#email-templates)
- [Abuse surface and hardening](#abuse-surface-and-hardening)
- [Cloudflare Access verdict](#cloudflare-access-verdict)
- [Phased implementation plan](#phased-implementation-plan)
- [Testing strategy](#testing-strategy)
- [What could go wrong on D1/Workers specifically](#what-could-go-wrong-on-d1workers-specifically)
- [Open questions for the owner](#open-questions-for-the-owner)

## Recommendation summary

**Build:**

1. **Payload-native auth flows** — registration via public `create` on `users`, email
   verification via `auth.verify`, forgot/reset via the built-in endpoints. All of it
   exists in Payload 3.87 and runs on Workers; nothing needs to be hand-rolled except the
   web screens and the email content.
2. **A `status` field (`pending | approved | rejected | suspended`) enforced in the
   access layer**, not only at login. A pending user holds a verified account and can do
   nothing with it: every tenant access function requires `approved`. The `beforeLogin`
   hook throw is the friendly error message; the access layer is the enforcement.
3. **Email through Resend** with the official `@payloadcms/email-resend` adapter.
   Cloudflare *does* now offer outbound email (Email Service, public beta April 2026, a
   native `send_email` Worker binding, 3,000 sends/month included on Workers Paid) — it
   is the close second and the answer to the owner's question, but it is beta and has no
   official Payload adapter. Both options require a sender domain on Cloudflare DNS /
   verified with Resend; **the repo has none today** (everything is `*.workers.dev`,
   verified in both wrangler configs and `CMS_ORIGIN`). Buying one domain is a hard
   prerequisite of any real email flow.
4. **True multi-tenancy**: an `owner` relationship on accounts, holdings, snapshots,
   tags, research, artifacts, events, plus a per-user settings collection replacing the
   `settings` global. `prices`, `fx-rates` and `price-fetch-log` stay shared. Row-level
   access via Where-returning access functions; cross-tenant reference attacks closed
   with `filterOptions` (enforced server-side — verified).
5. **Turnstile on signup and forgot-password**, the GA Workers rate-limiting binding on
   both actions, per-tenant quotas on artifacts and document counts.

**Skip:**

- Cloudflare Access as the auth layer (verdict [below](#cloudflare-access-verdict): no).
- OAuth/social login, magic links, 2FA — nothing here needs them yet; all are additive
  later.
- SMTP/nodemailer anywhere — SMTP transports are not usable from Workers (see email
  section).

**Honest cost statement:** the auth screens are the small half. The tenancy refactor —
owner columns on seven tables plus two version tables, a rewritten access layer, the
settings global replaced, the prices worker made per-tenant, and one careful D1
migration — is the dominant cost and the only part carrying real risk. Rough shape:
five phases, of which Phase 3 (tenancy) is bigger than the other four combined.

## Ground truth: Payload 3.87 auth surface

All checked against `apps/cms/node_modules/payload/dist` (v3.87.0). These run on the
Workers runtime today — the same code paths already serve `/api/users/login` and
`/api/users/me` in production.

### REST endpoints on an auth collection **[verified: `dist/auth/endpoints/index.js`]**

| Endpoint | Method | Notes |
| --- | --- | --- |
| `/api/users/login` | POST | in use today |
| `/api/users/logout` | POST | in use today |
| `/api/users/me` | GET | in use today |
| `/api/users/refresh-token` | POST | |
| `/api/users/forgot-password` | POST | `{email}` |
| `/api/users/reset-password` | POST | `{token, password}` |
| `/api/users/verify/:token` | POST | path segment is the token (`verify/:id` in source, handler passes `id` as token) |
| `/api/users/unlock` | POST | owner-only unlock of a locked account |
| `/api/users/first-register` | POST | only when the collection is empty; irrelevant here |

Registration is not a special endpoint: it is `POST /api/users` — the ordinary `create`
operation — gated by `users.access.create`. Today that is `owner`; public signup means
opening it (with the traps below closed).

### Behaviour verified in source

| Fact | Where verified |
| --- | --- |
| `beforeLogin` hooks run **before** `jwtSign`; a hook that throws prevents token issuance, and the catch block revokes the session row that was just created | `dist/auth/operations/login.js` (hooks at ~L244, `jwtSign` at ~L254, `revokeSession` in catch) |
| With `auth.verify` on, `_verified === false` fails login with `UnverifiedEmail` (HTTP 403) **before** `beforeLogin` runs | `login.js` L184 |
| Order of login failures a user can see: bad credentials → locked → unverified → (custom `beforeLogin` throw) | `login.js` |
| `maxLoginAttempts`/`lockTime` lockout is already active: defaults are applied to every `auth: true` collection — **5 attempts, 10-minute lock, 7200 s token expiration, cookies `SameSite=Lax; secure:false`, `useSessions: true`** | `dist/collections/config/defaults.js` `addDefaultsToAuthConfig` |
| `create` on an auth collection generates `_verificationToken` (`crypto.randomBytes(20).hex`) and sends the verification email after the row is written | `dist/collections/operations/create.js` L184, L231 |
| `auth.verify.generateEmailHTML({req, token, user})` and `generateEmailSubject` override the default email; the default link points at the **admin panel** (`/admin/users/verify/<token>`), so we must override it to point at the web app | `dist/auth/sendVerificationEmail.js` |
| Verification tokens **do not expire** — the verify operation matches on token equality only | `dist/auth/operations/verifyEmail.js` (where clause has no expiration) |
| `forgot-password` **fails silently for unknown emails** — the source comments this explicitly as enumeration protection; the endpoint returns success either way | `dist/auth/operations/forgotPassword.js` L71–77 |
| Reset tokens expire after **1 hour** by default; configurable via `auth.forgotPassword.expiration` (ms) | `forgotPassword.js` L78 |
| `auth.forgotPassword.generateEmailHTML/Subject({req, token, user})` override the reset email | `forgotPassword.js` L101–115 |
| `reset-password` writes the new password (`db.updateOne`) **before** running `beforeLogin` and issuing a token — relevant to the approval gate, see below | `dist/auth/operations/resetPassword.js` L86 vs L116 |
| The JWT strategy **re-reads the user from the DB on every request**; a status flip (approve, suspend) takes effect on the next request even with a live token. Unverified users resolve to `user: null`. Sessions are checked against the stored `sessions` array, so deleting them logs a user out everywhere | `dist/auth/strategies/jwt.js` |
| Access functions may return a `Where` object; it is merged into the query with `combineQueries` — this is the row-level access mechanism | `dist/auth/executeAccess.js`, `dist/collections/operations/find.js` L74 |
| Populated relationships (depth ≥ 1) go through the related collection's read access (the `overrideAccess: false` of the request propagates into the dataloader); a doc the requester cannot read populates as the **bare id**, not the document | `dist/fields/hooks/afterRead/relationshipPopulationPromise.js` (comment "ids are visible regardless of access controls") |
| `filterOptions` on relationship fields is **enforced server-side at validation**, not just in the admin picker: values are re-queried with the filter and anything outside it is rejected | `dist/fields/validations.js` `validateFilterOptions` |
| **The defaultValue trap:** when field-level access denies a write, Payload deletes the incoming value and then applies the field's `defaultValue`. `users.role` currently has `defaultValue: 'owner'` — with public signup enabled unchanged, **every anonymous signup would be created as an owner.** | `dist/fields/hooks/beforeValidate/promise.js` L217–236 + `getFallbackValue.js` |
| `access.admin` on the users collection produces `canAccessAdmin`; the admin app redirects any user failing it out of every non-public admin route | `dist/auth/getAccessResults.js` L12; `@payloadcms/next` `dist/views/Root/index.js` L118 |
| With no email adapter configured, Payload uses a console adapter that logs `Email attempted without being configured` and sends nothing — which is why forgot-password today would silently do nothing | `dist/email/consoleEmailAdapter.js` |
| There is **no built-in resend-verification endpoint** — the endpoint list above is exhaustive. If the verification email is lost, either the owner re-triggers it or we add a small custom endpoint | `dist/auth/endpoints/index.js` |
| Compound unique indexes are supported at collection level (`indexes: [{ fields, unique }]`) — needed for `snapshots (owner, date)` | `dist/collections/config/defaults.js` (`collection.indexes`), Payload docs |

## Email: the 2026 landscape and the decision

The current facts, because most of what is written about email-from-Workers is stale:

- **Cloudflare Email Routing is inbound-only.** It forwards mail arriving at a custom
  domain; it does not send. **[verified: Cloudflare docs + community]**
- **MailChannels' free Workers relay is dead** — terminated 30 June 2024. Their
  replacement is a standalone paid Email API with a 100/day free tier; not re-verified
  for 2026 and not recommended here. **[verified for the EOL: MailChannels blog/support]**
- **Cloudflare Email Service now exists** — this is the direct answer to "does
  Cloudflare provide services for this". Public beta since 16 April 2026. Outbound
  transactional email via a native `send_email` Worker binding (`env.EMAIL.send()`),
  REST API, or SMTP. Requires **Workers Paid** (already paid for — the CMS needs it for
  bundle size). **3,000 emails/month included, $0.35 per 1,000 after.** Sender addresses
  must be on a domain onboarded to the account (Cloudflare DNS); DKIM/SPF are configured
  automatically at onboarding. Without an onboarded domain you can only send to up to
  200 pre-verified destination addresses (free, doesn't count against quota).
  **[verified: developers.cloudflare.com/email-service pricing + limits pages, changelog 2026-04-16]**
- **SMTP/nodemailer does not belong on Workers.** Payload's own docs recommend the
  Resend adapter over nodemailer for serverless platforms; nodemailer's SMTP transport
  needs Node `net`/`tls` behaviour that `nodejs_compat` does not fully provide. Not
  verified by an actual test on workerd — treat SMTP adapters as unavailable and use
  HTTP APIs only. **[Payload docs verified; workerd incompatibility asserted, not tested]**

Providers with an HTTP API usable from a Worker, free tiers as of mid-2026:

| Provider | Free tier | Works from Workers | Payload adapter | Custom domain needed |
| --- | --- | --- | --- | --- |
| **Resend** | 3,000/mo, 100/day, 1 domain | yes (HTTP) | `@payloadcms/email-resend` (official) | yes, to send to arbitrary recipients |
| **Cloudflare Email Service** | 3,000/mo included on Workers Paid, then $0.35/1k | yes (native binding) | none official; community `WLF-Studios/payload-cloudflare-email-adapter` (tested w/ 3.84) or a ~40-line custom adapter | yes — domain must be a Cloudflare zone |
| Brevo | 300/day | yes (HTTP) | none — custom adapter | yes for DKIM |
| Amazon SES | 3,000/mo for 12 months, then $0.10/1k | yes (SigV4 HTTP, more work) | none — custom adapter | yes |
| Postmark | 100/mo | yes (HTTP) | none | yes |
| SendGrid | free plan retired 2025; 60-day trial then $19.95/mo | yes | none | yes |

**[free tiers verified via provider pages / 2026 comparisons; Payload adapter list
verified against payloadcms.com/docs/email/overview]**

**Decision: Resend.** Reasons, in order: the adapter is official and maintained in the
Payload monorepo; the service is GA, not beta; 3,000/month is ~30× this system's
conceivable volume (a handful of users generating signup/reset mail measures in tens per
month); the HTTP API is a plain `fetch`, no binding or wrangler change on the CMS worker
beyond a secret. **Fallback:** Cloudflare Email Service once it leaves beta — the switch
is contained entirely in `payload.config.ts` (swap the adapter) plus a wrangler binding,
so choosing Resend now forecloses nothing. If the owner strongly prefers zero third
parties today, Email Service works; accept beta limits ("new accounts start with
conservative limits that scale with sending behaviour" — their words) and the community
adapter.

**Prerequisite either way: a sender domain.** Nothing in the repo has one — the CMS,
web and prices workers are all `*.workers.dev` **[verified: both wrangler configs,
`CMS_ORIGIN`, `PRICES_ORIGIN`]** and neither Resend nor Cloudflare will relay from a
domain you don't control. Buy one (~$10/year), add it as a Cloudflare zone, verify it
with Resend (DKIM/SPF records on that zone). The web app does **not** have to move to
the domain for email to work — the `From:` domain and the app hostname are independent.
Interim fallback with no domain at all: none worth building. Resend's sandbox sender
(`onboarding@resend.dev`) only delivers to the account owner's own address — usable for
development, not for real signups.

## Open registration (replaces the approval gate)

The approval gate this section used to describe was removed on 2026-10-17 by
[ADR-003](adr/003-open-registration.md); git history holds the old text. What runs now:

1. **Signup takes an address only.** `POST /api/users/register` (front door only) creates an
   `active` member with an unusable random password and stamps `verificationRequestedAt`.
   Payload's verify mail goes out with the link. An address that already exists gets a fresh
   link if it is unconfirmed and the last one is older than 10 minutes, and nothing otherwise;
   the answer is the same either way. At `MEMBER_CAP` confirmed active members it answers `409
   registration-full` and creates nothing.
2. **The link sets the password.** `/verify?token=` moves the token into a short-lived
   `__Host-signup-token` cookie and shows a password form. `POST /api/users/complete-signup`
   refuses a token older than 24 hours (`410 link-expired`) or unknown (`400 link-invalid`),
   then sets the password, `_verified` and clears the token in one update. The web signs the
   member in straight after.
3. **The owner hears of each new account.** The save that completes sign-up runs the `afterChange`
   hook `announceNewAccount`, which calls `notifyOwnersOfNewAccount`, which mails every owner once, even when the
   sign-out that follows the save fails. A spent link cannot reach it again, and neither an account an
   owner creates nor a suspended account made active again sends a notice.
4. **Provisioning follows usability.** The `afterChange` hook `provisionWhenUsable` seeds the
   settings row, the methodology document and the starter checklists the first time an
   account is verified, active and not an agent — by the link, or by an owner creating one
   already confirmed.
5. **Status is `active` or `suspended`.** A suspended account is refused at login
   (`account-suspended`), loses every session at once, is refused by every access rule, key and
   MCP grant, and is deleted 12 months after `suspendedAt`.
6. **Retention.** `POST /api/account-retention/purge`, called daily by `portfolio-prices`,
   deletes never-verified members older than 7 days in one statement (they own no row), and
   erases suspended members past 12 months, ten a call, through the normal erasure chain.

Why the password is not taken at signup: with no gate, a password chosen at signup lets an
attacker register a victim's address with the attacker's password and own the account the
moment the victim clicks the link. Taking the password from the link closes that.

## Roles and the status field

`packages/shared/src/types.ts`:

```
USER_ROLES = ['owner', 'agent', 'member']
USER_STATUSES = ['pending', 'approved', 'rejected', 'suspended']
```

| Role | Meaning | Tenancy scope |
| --- | --- | --- |
| `owner` | The human administrator. | Cross-tenant everything, `/admin`, user management. |
| `agent` | Machine identity (prices worker). | Cross-tenant **read** everywhere it needs (holdings, users, settings); cross-tenant **write** on machine collections only (prices, fx-rates, snapshots, price-fetch-log). Loses its current write access to research/holdings/etc. — under multi-tenancy a machine that edits tenant content would need a tenant, and the prices worker doesn't edit content. If a future research agent needs write access, it runs as a member inside a tenant or as the owner. |
| `member` | A signed-up, approved user. | Own rows only. No `/admin`. |

`users` field changes (`apps/cms/src/collections/Users.ts`):

- `role`: options from the new vocabulary; **`defaultValue: 'member'`** — this closes
  the verified defaultValue-trap above and is the single most important line of the
  whole auth phase. Field access stays owner-only for create/update.
- `status`: select, required, `defaultValue: 'pending'`, `index: true`, field access
  create/update owner-only (same trap applies: denied write → defaultValue `pending`,
  which is exactly what we want for signups).
- `enableAPIKey`, `apiKey`: add `create`/`update` field access = owner-only (read is
  already self-only).
- A collection `beforeChange` hook stamps `role: 'member', status: 'pending'` on any
  create where `req.user?.role !== 'owner'` — redundant with field access + defaults,
  kept because this is the one place a mistake mints an owner.
- `access.create`: `() => true` (public signup — rate-limited and Turnstiled at the web
  layer, see hardening).
- `access.read`: owner/agent → `true`; else `{ id: { equals: req.user.id } }` — today
  any authenticated user can list all users **[verified: `access/authenticated.ts` +
  Users.ts]**, which becomes an email leak the moment strangers can sign up.
- `access.admin`: owner only.
- `auth.verify: { generateEmailHTML, generateEmailSubject }` pointing the link at
  `https://<web>/verify?token=${token}`.
- `auth.forgotPassword: { generateEmailHTML, generateEmailSubject }` pointing at
  `https://<web>/reset-password?token=${token}`; keep the 1 h default expiration.
- `auth.maxLoginAttempts: 5, lockTime: 600000` — write the current defaults explicitly
  so they survive an upstream default change.
- `auth.cookies: { secure: true }` — the admin's own cookie currently ships
  `secure: false` (verified default). Irrelevant to the web app (which sets its own
  `__Host-` cookie) but wrong for `/admin` on https.
- `hooks.beforeLogin`: the status check. `hooks.afterChange`: approval email + settings
  provisioning + new-signup notice to owner.

Existing users backfill: owner and agent rows get `status: 'approved'` in the migration.

## Multi-tenancy: ownership model

The split that must not be gotten wrong:

| Collection | Tenant-scoped? | Why |
| --- | --- | --- |
| `accounts` | **yes** | user's custody structure |
| `holdings` | **yes** | user's positions (versioned — version table too) |
| `snapshots` | **yes** | one net-worth series *per user*; unique becomes `(owner, date)` |
| `research` | **yes** | user's theses (versioned — version table too) |
| `artifacts` | **yes** | user's uploads (R2 objects are already keyed by doc) |
| `tags` | **yes** | `name` uniqueness becomes per-tenant in practice (see migration) |
| `events` | **yes** | user's calendar |
| `user-settings` (new) | **yes** | replaces the `settings` global, one row per user |
| `prices` | **no — shared** | market data; identical for everyone; keyed by symbol. Duplicating it per user would multiply the largest, fastest-growing table by the user count for zero information. Members: read-only. |
| `fx-rates` | **no — shared** | same argument | 
| `price-fetch-log` | **no — shared** | machine diagnostics; contains symbols across all tenants, so members get **no read** — owner/agent only. Not worth an owner column. |
| `users` | n/a | self-read for members, as above |

`owner` field on each tenant-scoped collection: `relationship` → `users`, `index: true`,
**`required` enforced at the Payload validation layer, not in DDL** (nullable column in
SQLite — this is what keeps the migration ALTER-only, and it matches the repo's existing
"Payload-level constraint over DDL" rule in `docs/operations.md`). Immutability after
create: field access `update: () => false` for everyone below owner-role, plus the
stamping hook below. `admin.hidden` for members is automatic (they never see the admin);
in the owner's admin the column is useful — leave it visible, read-only.

## Row-level access design

One new module, `apps/cms/src/access/tenant.ts`, replacing `authenticatedAccess` on the
seven tenant collections, exporting:

```
tenantAccess: {
  create: approvedMemberOrAbove,            // boolean
  read:   ownRowsUnlessPrivileged,          // true | Where
  update: ownRowsUnlessPrivileged,
  delete: ownRowsUnlessPrivileged,
}
```

- `ownRowsUnlessPrivileged({req})`: no user → `false`; owner → `true`; agent → `true`
  for read (and for write only on the collections in its scope — snapshots); member with
  `status === 'approved'` → `{ owner: { equals: req.user.id } }`; any other status →
  `false`. The Where-return path is verified above.
- **Create stamping:** a shared `beforeChange` hook `stampOwner` sets
  `data.owner = req.user.id` whenever `req.user.role === 'member'`, discarding any
  client-supplied value; owner/agent may set it explicitly (the prices worker writing a
  member's snapshot needs to). Field access alone is not enough here because the agent
  must be able to write *other* tenants' `owner` on snapshots.
- `prices`/`fx-rates`: read = any approved authenticated user; create/update/delete =
  owner/agent only (today any authenticated user can write prices — that has to close
  before strangers hold accounts).
- `price-fetch-log`: all four operations owner/agent only.

**The traps, each with its closure:**

| Trap | Closure |
| --- | --- |
| Member attaches someone else's tag/account/research to their doc (`research.tags`, `holdings.account`, `artifacts.research`, `events.holding`, `events.research`) | `filterOptions: ({relationTo, user}) => user.role === 'member' ? { owner: { equals: user.id } } : true` on every tenant-to-tenant relationship field. Enforced server-side at validation — **verified** in `validateFilterOptions`, which re-queries the referenced ids with the filter and rejects mismatches. This also scopes the admin pickers for free. |
| Populate leaking a foreign doc at `depth ≥ 1` | Non-issue by construction: population runs under the requester's access (verified), and after row-scoping a member cannot read a foreign doc, so it would populate as a bare id. And because `filterOptions` prevents cross-tenant references from existing, the case never arises in well-formed data. Residual leak: the numeric id itself, which is harmless. |
| `research.artifacts` join field | The join resolves through `artifacts` read access — row-scoped, same tenant by construction. No extra work. |
| Upload file route `/api/artifacts/file/:filename` | Payload applies the collection's read access to static file reads (`executeAccess` takes `isReadingStaticFile`); row-scoping covers it. The web proxy (`apps/web/app/routes/artifacts.$id.file.ts`) already forwards the user's own token, so nothing changes there. |
| Admin panel queries | The admin runs as the owner (only owners reach it), whose access is `true`. Nothing leaks because nobody else gets in. |
| API-key auth skipping `beforeLogin` | Approval enforced in access functions; members cannot hold keys. Covered above. |
| Anonymous signup body injecting `role`/`status`/`owner` | defaultValue fix + field access + `beforeChange` stamp. Covered above. |

## Replacing the settings global

A Payload global is a single document by definition — per-user `baseCurrency` and
staleness thresholds cannot live there. Replacement: a **`user-settings` collection**
(one row per user; `owner` relationship with a unique index), same four fields as the
global today (`baseCurrency`, `priceStaleAfterMinutes`, `fxStaleAfterHours`,
`manualValueStaleAfterDays`) plus `notes`. Chosen over fields-on-`users` because (a) the
users table is Payload's auth surface and every added column rides along on auth
queries, (b) access control stays the uniform tenant pattern, (c) the prices worker
wants to list all settings rows in one query, which is awkward against `users` where
field-level access rules apply.

- Provisioned by the `users.afterChange` hook on approval (`payload.create` with
  `overrideAccess: true`), with defaults matching today's global.
- The global itself is removed from `payload.config.ts`. Its D1 table stays (dropping it
  is optional cleanup; leaving it is free and avoids DDL).
- **Callers to change:** `apps/web/app/lib/cms-docs.server.ts:90` (`getSettings` reads
  `/api/globals/settings` → becomes `GET /api/user-settings?limit=1` under the user's
  token — row access returns only their row); `apps/prices/src/cms.ts` `getSettings` →
  `listUserSettings()` returning all rows (agent reads all); `docs/api.md` settings
  section rewritten.

## The D1 migration

One migration, written to the repo's rules (`docs/operations.md#migration-rules`:
ALTER-only, no table rebuilds — D1 ignores `PRAGMA foreign_keys=OFF` and a rebuild dies
half-applied in production while passing under miniflare). Sequence inside the single
migration file, all statements individually safe:

1. **Add nullable owner columns** — `ALTER TABLE <t> ADD COLUMN owner_id integer REFERENCES users(id)`
   for `accounts`, `holdings`, `snapshots`, `research`, `artifacts`, `tags`, `events`,
   **and the version tables `_holdings_v`, `_research_v`** (drizzle names the column
   `version_owner_id` there — copy the generated spelling). SQLite allows ADD COLUMN
   with a REFERENCES clause when the column is nullable with NULL default. No rebuild.
2. **Users columns** — enabling `auth.verify` adds `_verified` (boolean) and
   `_verification_token` (text); the `status` select adds one text column. All additive.
   `loginAttempts`/`lockUntil`/`sessions` already exist (auth defaults were always on).
3. **Backfill** — plain UPDATEs assigning every existing row to the current owner
   (user id 1; **confirm the id against production before the migration ships** — the
   seed script creates the agent second, but verify, don't assume):
   `UPDATE accounts SET owner_id = 1; ...` for all seven tables and both version tables;
   `UPDATE users SET status = 'approved', _verified = 1;` (existing owner + agent).
   Today's row counts make this trivial: 6 accounts, 7 holdings, 2 research, 2 events,
   5 tags, 1 snapshot.
4. **Indexes** — `CREATE INDEX` on each `owner_id`; for snapshots:
   `DROP INDEX <the existing unique index on date>` and
   `CREATE UNIQUE INDEX snapshots_owner_date_idx ON snapshots (owner_id, date)`.
   Index DDL touches no rows and is D1-safe. Payload side: remove `unique: true` from
   the `date` field (keep `index: true` off — the compound covers it) and declare
   `indexes: [{ fields: ['owner', 'date'], unique: true }]` on the collection.
5. **`user-settings` table** — `CREATE TABLE` (new tables are safe), plus one seeded row
   for user 1 copied from the global's current values, plus its unique owner index.

Payload-side `required` on `owner` stays validation-level only (step 1 keeps the column
nullable), exactly like the existing `NOT NULL`-tightening precedent documented in
operations.md. `migrate:create` will *want* to generate rebuilds for the
required-relationship and the uniqueness change — **expect to rewrite the generated SQL
by hand**, as the repo has done twice before, and diff the `.json` snapshot to keep the
drift gate honest.

`tags.name` is globally unique today (DDL). Per-tenant uniqueness would need a rebuild
to drop the old unique index — instead: keep the global unique index (harmless
inter-tenant collision on tag *names*, which would otherwise be invisible anyway) or
drop just the unique index (`DROP INDEX`) and enforce per-tenant uniqueness with a
`beforeValidate` hook. Recommended: drop the index, hook-enforce `(owner, name)` — a
member being told "tag name taken" by a stranger's invisible tag is a tenant leak, small
but real.

## The prices worker under multi-tenancy

Current shape (verified in `apps/prices/src/run.ts`): one settings read, one open-
holdings list, one symbol set, one `computeNetWorth`, one snapshot upsert per day.

New shape:

1. **Gather (unchanged cost):** list approved users' settings rows; list all open
   holdings (agent reads cross-tenant, one paged query as today). Symbols to quote =
   union across all tenants — the `prices` table stays exactly as is, one row per
   `(symbol, fetchedAt)` regardless of how many tenants hold it.
2. **FX:** wanted pairs become the union over per-tenant `(baseCurrency, currencies in
   that tenant's play)`. One provider call still covers it (frankfurter returns full
   tables per base; one call per distinct base). Distinct bases will realistically be
   1–3.
3. **Compute + snapshot (the per-tenant loop):** group holdings by `owner`, run
   `computeNetWorth` per tenant with that tenant's thresholds/base (pure in-memory —
   cost is microseconds per tenant), upsert one snapshot per `(owner, date)` with
   `owner` in the body. `getSnapshotForDate` gains an owner filter. The degraded-run
   guard stays per tenant. Tenants with zero open holdings are skipped (no zero-value
   noise rows).
4. **Run summary** becomes per-tenant in its totals section (or reports the owner's
   tenant plus a per-tenant table; decide when writing it — the `/refresh` response
   shape is only consumed by the dashboard toast).

**Cost shape:** fixed part unchanged (quotes + FX). Variable part: ~2 CMS subrequests
per tenant per run (snapshot read + write) + 1 settings list. At U tenants: ~2U + ~15.
Workers paid allows 1,000 subrequests per invocation and the run deadline is 60 s of a
much larger allowance — **the 15-minute cron holds comfortably to ~100+ tenants**, far
beyond "a handful". No change recommended. If tenant count ever grows past that, the
lever is batching snapshot upserts through a custom CMS endpoint, not a shorter cron.

Files: `run.ts` (the loop), `cms.ts` (`listUserSettings`, owner-filtered snapshot
get/create/update), `cmsTypes.ts`, `snapshot.ts` (owner passthrough), `mapping.ts`
(group-by-owner helper), plus its tests.

## Web app changes

Routes (`apps/web/app/routes.ts`), all outside the authed layout except where noted:

| Route | File | Behaviour |
| --- | --- | --- |
| `/signup` | `routes/signup.tsx` | Form: name, email, password. Action: rate-limit check → Turnstile `siteverify` → `POST /api/users` (anonymous, over the service binding). On duplicate email (400) show the same neutral "check your inbox" screen as success — no enumeration. Success screen: "verify your email, then wait for approval". |
| `/verify` | `routes/verify.tsx` | Loader takes `?token=`, calls `POST /api/users/verify/:token`. Success → "verified — your account awaits approval" with a login link. Invalid token (403) → plain error, offer to contact the owner (no resend endpoint exists natively — see open questions). |
| `/forgot-password` | `routes/forgot-password.tsx` | Form: email. Action: rate-limit → Turnstile → `POST /api/users/forgot-password`. Always the same confirmation regardless of outcome (the CMS is already silent on unknown emails — verified — so the web layer just must not add its own tell). |
| `/reset-password` | `routes/reset-password.tsx` | Form: new password ×2, hidden token from `?token=`. Action: `POST /api/users/reset-password`. Success with token → set session cookie, redirect in. 403 "invalid or expired" → error with link back to forgot. 403 awaiting-approval → "password saved; account still awaiting approval" (the reset landed before the gate — verified above). |
| `/awaiting-approval` | `routes/awaiting-approval.tsx` | Static screen naming the account status (pending/suspended/rejected phrased plainly), logout button. Rendered by `requireApprovedUser` instead of redirect-looping through `/login`. |
| `/login` | existing | Action stops flattening every failure to "Wrong email or password." — map the CMS response: 401 → wrong credentials; 403 + UnverifiedEmail message → "verify your email first"; 403 + locked → "too many attempts, try again in a few minutes"; 403 + our approval message → redirect to `/awaiting-approval`. Match on our own known strings/status only (the API deliberately conflates unknown credentials — keep that). Add links to `/signup` and `/forgot-password`. |

Library changes: `cms.server.ts` — `CmsUser` gains `status` (and `member` in
`USER_ROLES` via shared); `signup()`, `verifyEmail()`, `forgotPassword()`,
`resetPassword()` thin fetch wrappers; `session.server.ts` — `requireUser` becomes
`requireApprovedUser` (authed layout) with the awaiting-approval branch. The dashboard,
holdings, research, calendar loaders need **no query changes** — they already run under
the user's own token, so row-level access scopes everything server-side. Two
single-tenant assumptions to touch: `cms-docs.server.ts` `getSettings` (global → own
settings row, above) and the dashboard's refresh button, which triggers a *global*
price run — keep it working for members (the run is idempotent and shared) but
rate-limit it, or restrict to owner; default: keep, it costs nothing extra.

## Email templates

Four, all defined next to the Users collection (`apps/cms/src/email/`), plain HTML
matching the app's register, each a `generateEmailHTML`-shaped function:

1. **Verify your email** — link to `https://<web>/verify?token=…`. (Must override the
   default, which links to the admin panel — verified.)
2. **Reset your password** — link to `https://<web>/reset-password?token=…`, states the
   1-hour expiry.
3. **Account approved** — sent by the `afterChange` status hook; links to `/login`.
4. **New signup notice to the owner** — sent by the `afterChange` create hook to the
   owner's address; names the email and links to the admin users list.

The web origin comes from config (`CMS` side needs to know the web URL — one env var on
the CMS worker, e.g. `WEB_ORIGIN`), not from `req` (requests arrive over the service
binding with the CMS's own origin).

## Abuse surface and hardening

| Concern | Measure | Status of facts |
| --- | --- | --- |
| Bot signups / reset spam | **Cloudflare Turnstile** on `/signup` and `/forgot-password`. Free (up to 20 widgets), widget on the form, server-side `siteverify` from the web action (tokens single-use, 300 s). workers.dev hostnames are registrable in the widget config. | **[verified: Turnstile docs]** |
| Brute force on login | Payload lockout already active (5 attempts / 10 min — verified defaults), made explicit in config. `unlock` endpoint is owner-only. | verified |
| Request flooding | **Workers rate-limiting binding** (GA since 2025-09-19) on `portfolio-web`: key = client IP, e.g. 5/min on signup, 5/min on forgot-password, 10/min on login. WAF rate-limiting rules are *not* available here — they attach to a zone, and these workers are on workers.dev with no zone. If the sender domain later fronts the web app, WAF rules become an additional option. | **[verified: CF changelog/docs]** |
| Email enumeration | forgot-password is silent server-side (verified); web signup collapses duplicate-email into the neutral success screen; login keeps credential conflation. | designed above |
| Token lifetimes | Reset: 1 h default — keep. Session: 7200 s — keep. Verification: **never expires** (verified) — accept (the account it unlocks is still approval-gated and the token is 160-bit random), note as residual. | verified |
| Cookie posture | `__Host-payload-token` already HttpOnly/Secure/SameSite=Lax/Path=/ with no Domain — the `__Host-` prefix guarantees exactly that contract. Add `auth.cookies.secure: true` for the CMS admin's own cookie. | verified in `cms.server.ts` |
| Per-tenant storage growth (R2) | `artifacts`: cap upload size via Payload upload `limits` (check exact option name at implementation) and a `beforeChange` hook enforcing per-tenant caps: default **50 artifacts / 200 MB total** per member (count + sum query on the tenant's rows). | hook design; option name unverified |
| Per-tenant row growth (D1) | `beforeValidate` count-caps for members: 20 accounts, 300 holdings, 200 research, 100 tags, 500 events. Generous for real use, fatal for a loop. | design |
| Prices cost scaling with tenants | Symbol cap per tenant (e.g. 50 distinct price-feed symbols) enforced in the holdings hook; keeps the quote fan-out bounded. Union dedupe means popular symbols are free. | design |
| A pending user creating data | impossible by access design (status check in every access function), which is the point of enforcing approval below the login layer. | designed above |

## Cloudflare Access verdict

**Do not use it for this.** What it is: Zero Trust gating at the edge with Cloudflare's
own identity (free up to 50 users; one-click protection for workers.dev subdomains
exists — both verified). What it is not: an application user system. There is no in-CMS
approval queue, no `users` row, no role, no tenant — the app behind it still sees
anonymous requests unless it parses the Access JWT, and Payload's data model would still
need everything this plan builds. It would also break the public REST API workflow
(`docs/api.md` is built on API keys against the public CMS URL; Access would 302 those
calls to a login page unless every consumer adopts Access service tokens).

**Alongside?** Technically possible as an extra moat in front of `/admin` only, at the
cost of a second login for the owner and service-token churn for scripts. Not worth it
while the admin is already owner-gated and lockout-protected. Revisit only if the admin
URL starts drawing real attack traffic.

**Not at all** is the verdict for the app itself: the entire point of this work is
users who exist *inside* the system, approval-gated by the owner, owning rows. Access
cannot express any of that.

## Phased implementation plan

Phases 1–2 (auth) and 3–4 (tenancy) are deliberately separable: 1–2 ship a working
approval-gated signup while the system is still single-tenant-in-practice (a freshly
approved member would see an empty-but-shared world — which is why 2 and 3 should ship
close together, or approval simply be withheld until 3 lands). **Phase 3 carries the
risk** — it is the one with a production D1 migration touching nine tables.

### Phase 1 — email plumbing (small; ~0.5–1 day)

- Buy/onboard the sender domain (owner action; Cloudflare zone + Resend verification).
- `apps/cms`: add `@payloadcms/email-resend`; `email: resendAdapter({...})` in
  `payload.config.ts`; `RESEND_API_KEY` as a worker secret + `.dev.vars`; `WEB_ORIGIN`
  env var. Dev keeps the console fallback via a tiny dev-only adapter that logs full
  message bodies (tokens included) — see testing.
- Files: `payload.config.ts`, `wrangler.jsonc` (vars), `.dev.vars.example`, `README.md`.

### Phase 2 — auth surface + approval gate (medium; ~2–4 days)

- `packages/shared`: `USER_ROLES` + `member`, `USER_STATUSES` + labels.
- `apps/cms`: `Users.ts` as specified (role default **member**, status field, verify
  config, forgotPassword config, beforeLogin gate, afterChange hooks, access rewrite,
  field-access on API-key fields, explicit lockout, secure cookies);
  `src/email/*.ts` templates; migration for the users columns (`_verified`,
  `_verification_token`, `status`) + approved backfill — additive, low risk.
- `apps/web`: 5 new routes (`signup`, `verify`, `forgot-password`, `reset-password`,
  `awaiting-approval`), `routes.ts`, `cms.server.ts` (status + 4 wrappers),
  `session.server.ts` (`requireApprovedUser`), `login.tsx` error mapping + links.
- `docs/api.md`: users section update.

### Phase 3 — tenancy refactor (large; the risk phase; ~4–7 days)

- `apps/cms`: `access/tenant.ts`; `owner` field + `stampOwner` hook on 7 collections;
  `filterOptions` on 5 relationship fields; `prices`/`fx-rates`/`price-fetch-log`
  access tightening; `user-settings` collection + provisioning hook; remove `settings`
  global; snapshots compound unique; tags uniqueness hook; **the hand-rewritten
  ALTER-only migration + backfill** (the section above is the spec); regenerate types.
- `apps/web`: `cms-docs.server.ts` settings read; anything the type regen flags.
- Docs: `apps/cms/README.md` data-model section, `docs/api.md` throughout (access
  matrix, settings, snapshots uniqueness), `docs/operations.md` retention note.
- Ship order within the phase: migration verified against a **copy** of the production
  dump locally first (`backup:database` output restored into miniflare), then deploy.

### Phase 4 — prices worker per-tenant (medium; ~2–3 days)

- `apps/prices`: per-tenant loop as specified (`run.ts`, `cms.ts`, `cmsTypes.ts`,
  `snapshot.ts`, `mapping.ts`) + test updates. Deploy after Phase 3's migration is live
  (it writes `owner` on snapshots; a pre-migration worker version keeps working against
  the nullable column in the interim — the backfilled unique index tolerates one
  owner-1 row per day either way).

### Phase 5 — hardening + quotas + e2e (medium; ~2–3 days)

- Turnstile widget + secret, rate-limit bindings on `portfolio-web`, per-tenant quota
  hooks, `apps/web/e2e/` coverage for the five new screens and the two-tenant isolation
  matrix, `docs/` security notes.

Total: roughly **2–3 weeks of focused work**; Phase 3 is over a third of it and the only
part with a non-reversible production step.

## Testing strategy

- **Email without spamming anyone:** dev/local uses a custom console adapter that logs
  the full HTML (the built-in console adapter logs only To/Subject — verified — which
  hides the token links). Verification/reset tokens in e2e are read straight from local
  D1 (`wrangler d1 execute --local` against `_verification_token` /
  `reset_password_token`) rather than from any inbox — deterministic and offline.
  Payload's local operations also accept `disableEmail` where needed. Staging sends via
  Resend to owner-controlled addresses only; Resend's dashboard shows delivered bodies
  for manual checks. Nothing in CI ever sends real mail.
- **Approval-gate matrix (e2e, two seeded users + owner):** pending user: login → 403
  awaiting-approval; verified-but-pending: same; direct API with a stolen-shape token:
  no rows from any tenant collection; owner flips to approved: login works, settings
  row exists; suspend mid-session: next navigation lands on `/awaiting-approval`.
- **Tenant isolation matrix (the one that matters):** as member A — list every tenant
  collection and see only A's rows; read B's doc by id → 404-shaped denial; create a
  research note referencing B's tag id → 400 (filterOptions); upload artifact against
  B's research id → 400; fetch B's artifact file → 403; PATCH a holding's `owner` →
  value ignored. As agent: read-all holdings works, write research → 403.
- **Migration rehearsal:** restore the latest production dump locally, run the Phase 3
  migration against it, assert row counts and owner backfill, run the full e2e suite
  against the migrated copy — before the production `deploy:database`.
- **Prices worker:** unit tests for group-by-owner and per-tenant snapshot upsert;
  one integration run against local CMS with two tenants asserting two snapshot rows
  per day and a shared prices table.

## What could go wrong on D1/Workers specifically

- **The table rebuild trap** (the big one): drizzle will try to rebuild nine tables for
  the owner columns/uniqueness changes; a rebuild passes under miniflare and dies
  half-applied on production D1 (`PRAGMA foreign_keys=OFF` unsupported, no transaction).
  Mitigation is procedural and already house style: hand-rewrite to ALTER-only, read
  every generated line, rehearse against a restored dump. Documented precedent:
  `20260801_001515_schema_v2` failed exactly this way once.
- **No real transactions:** multi-statement backfills apply statement-by-statement; a
  mid-migration failure leaves a partial state with no unwind. Order the statements so
  every prefix is harmless (add columns → backfill → index) — the sequence above is
  written to that rule. Same property affects `reset-password` (password lands even if
  the gate throws after it — handled in UX).
- **Unique-violation = HTTP 500:** the snapshots `(owner, date)` index inherits the
  existing D1-driver behaviour where violations surface as bare 500s; the prices
  worker's read-first upsert pattern already absorbs this, but the per-tenant loop must
  keep it per tenant (one tenant's conflict must not abort the loop).
- **Verification emails are sent inside the create request:** a Resend outage makes
  signup slow or (if the send throws) fails the request *after* the user row exists —
  leaving an account that can never receive its link, with **no native resend
  endpoint** (verified). Mitigation: catch-and-log around the send is not available
  (Payload owns that code path), so accept the rare stuck account; the owner deletes
  the row and the user retries, or a small custom `resend-verification` endpoint is
  added in Phase 5 (`payload.sendEmail` + stored token — trivial, just not free).
- **Workers Paid limits:** subrequests (1,000/invocation) bound the per-tenant loop at
  ~450 tenants in theory; the 60 s run deadline in `run.ts` binds earlier. Fine at this
  scale; noted so nobody is surprised at three orders of magnitude more users.
- **Email Service beta caveats (if chosen over Resend):** new accounts start with
  unpublished "conservative" send limits that scale with reputation; sender domain must
  be a Cloudflare zone; the community Payload adapter is third-party code tested against
  3.84, not 3.87.
- **Sessions accumulation:** `useSessions: true` appends a session per login to the
  user row (JSON in D1). Whether Payload prunes expired sessions on login was **not
  verified**; at this user count it is noise, flagged for a look during Phase 2.
- **`compatibility_date` skew:** the CMS worker is pinned to 2025-08-15 by the Payload
  template; the rate-limit binding and Turnstile need nothing newer, and the Resend
  adapter is plain fetch — no compat change required anywhere in this plan.

## Open questions for the owner

| # | Question | Recommended default |
| --- | --- | --- |
| 1 | Buy a sender domain now? Which name? (Hard prerequisite for any email flow.) | Yes — any cheap name, added as a Cloudflare zone; used for `From:` only, app URLs unchanged. |
| 2 | Resend or Cloudflare Email Service? | Resend now (GA + official adapter); revisit Email Service at GA — the swap is one adapter + one binding. |
| 3 | What does approval grant? An empty portfolio immediately, or does the owner also assign anything? | Empty portfolio + default settings row auto-provisioned on approval; nothing else. |
| 4 | Do member holdings drive the shared price fetcher? | Yes (union of symbols), with the 50-symbol per-tenant cap. |
| 5 | Quota numbers per member (accounts/holdings/research/artifacts/storage). | 20 / 300 / 200 / 50 / 200 MB as starting values; all hook-enforced, changeable without migration. |
| 6 | Does `agent` lose tenant-content write access (research etc.) as planned? Anything currently depending on it besides the prices worker? | Yes, restrict to machine collections; prices worker is the only agent consumer in the repo (verified: `AGENT_API_KEY` referenced only by `apps/prices`). |
| 7 | May members trigger the global price refresh from the dashboard? | Yes, keep (idempotent, shared), rate-limited. |
| 8 | Should signups notify the owner by email (template 4)? | Yes — approvals shouldn't depend on remembering to check the admin. |
| 9 | Keep `rejected` users' rows, or delete? | Keep (status `rejected`) — cheap, auditable, and blocks re-signup with the same email. |
| 10 | Add the custom resend-verification endpoint in Phase 5, or live with owner-deletes-row? | Live without it until a real user hits it once; then add. |

## Sources

Vendor facts verified while writing (August 2026): Cloudflare Email Service
[docs](https://developers.cloudflare.com/email-service/) /
[pricing](https://developers.cloudflare.com/email-service/platform/pricing/) /
[limits](https://developers.cloudflare.com/email-service/platform/limits/) /
[public-beta changelog](https://developers.cloudflare.com/changelog/post/2026-04-16-email-sending-public-beta/);
[MailChannels EOL notice](https://support.mailchannels.com/hc/en-us/articles/26814255454093-End-of-Life-Notice-Cloudflare-Workers);
[Email Routing (inbound-only)](https://developers.cloudflare.com/email-routing/);
[Payload email docs](https://payloadcms.com/docs/email/overview);
[Resend free tier](https://resend.com/blog/new-free-tier);
[community Payload↔Cloudflare adapter](https://github.com/WLF-Studios/payload-cloudflare-email-adapter);
[Turnstile](https://developers.cloudflare.com/turnstile/);
[Workers rate-limiting GA](https://developers.cloudflare.com/changelog/2025-09-19-ratelimit-workers-ga/);
[Zero Trust plans](https://www.cloudflare.com/plans/). Payload behaviour verified against
`apps/cms/node_modules/payload/dist` (3.87.0) at the file/line references given inline.
