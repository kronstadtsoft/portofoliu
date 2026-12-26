# Signup, verification and recovery

How a person becomes a member, proves their address, sets and changes a password, and gets
back in after losing it. This document describes the code as it runs: the screens in
`apps/web/app/routes/` (`signup`, `verify`, `verify/complete`, `forgot-password`,
`reset-password`, `login`, `account-suspended`) and the CMS side in `apps/cms/src/auth/` and
`apps/cms/src/collections/Users.ts`.

Registration is open to anyone 18 or older; a confirmed address is the only gate. There is
no approval step. [ADR-003](adr/003-open-registration.md) records that decision. What the
service promises members about their data is the published privacy notice
(`apps/web/app/routes/privacy.tsx`, served at `/privacy`).

- [Who signs in where](#who-signs-in-where)
- [Open registration (replaces the approval gate)](#open-registration-replaces-the-approval-gate)
- [Setting the password from the link](#setting-the-password-from-the-link)
- [Resending a confirmation link](#resending-a-confirmation-link)
- [Recovering a lost password](#recovering-a-lost-password)
- [Changing a password or an address](#changing-a-password-or-an-address)
- [Roles and statuses](#roles-and-statuses)
- [Suspension and retention](#suspension-and-retention)
- [Credentials other than the session](#credentials-other-than-the-session)
- [Abuse surface](#abuse-surface)
- [Email delivery](#email-delivery)
- [Why Cloudflare Access is not the user system](#why-cloudflare-access-is-not-the-user-system)
- [Traps](#traps)

## Who signs in where

Members sign in at `portofoliu.app` (`apps/web`). The web worker calls the CMS over a service
binding and proves itself with the front-door header (`x-signup-secret`, value
`SIGNUP_SECRET`). Every signup and recovery endpoint answers only to that header; see
[`docs/api.md` § Registration and the auth endpoints](api.md#registration-and-the-auth-endpoints).

The CMS's own `POST /api/users/login` on `cms.portofoliu.app` serves the owner's admin panel
and nothing else. A member's address is refused there with the same `401` as a wrong
password, after the same password hash a real check costs, so the timing does not show which
addresses hold a membership (`refusePublicMemberLogin` in `auth/credentialGuards.ts`). On the
hosted service, Cloudflare Access also guards `/admin` and `/api/users/login`, and the CMS
honours a session on its public origin only next to a valid Access token for that
application (`auth/accessGate.ts`). A self-hosted copy that leaves `ACCESS_TEAM_DOMAIN` and
`ACCESS_AUD` unset runs without that check.

Scripts do not sign in with a password. They use an API key; see
[`docs/api.md`](api.md#authenticating).

## Open registration (replaces the approval gate)

[ADR-003](adr/003-open-registration.md) replaced the earlier owner-approval gate with open
registration. The flow:

1. **Signup takes an address only.** `/signup` (Turnstile, rate limits, origin check, and a
   statement that the person is 18 or older) calls `POST /api/users/register`. The CMS
   answers `{"message":"Success"}` at once and does the rest after the response, so the
   answer and its timing are the same for a new address, an unconfirmed one and a member's.
   In the background:
   - an unknown address becomes an `active` `member` with a random unusable password,
     `_verified: false`, and a confirmation link;
   - an unconfirmed address gets a fresh link;
   - a confirmed member's address gets a "you already have a membership" message instead.

   One signup mail goes to an address at most every 10 minutes, whichever kind it is
   (`verificationRequestedAt`). A malformed or undeliverable address answers `400`.
2. **Registration has a ceiling.** At `MEMBER_CAP` confirmed, active members (a wrangler var
   in `apps/cms/wrangler.jsonc`) `register` answers `409` with `data.code:
   "registration-full"` and creates nothing. Unconfirmed signups do not count, so junk
   signups cannot close registration.
3. **The link sets the password.** See the next section.
4. **The owners hear of each new membership.** The save that completes signup runs
   `announceNewAccount` (`hooks/newAccountNotice.ts`), which mails every active owner (up to 10).
   Suspended owners receive nothing. An account an owner creates, or a suspended account made
   active again, sends no notice.
5. **Provisioning follows usability.** `provisionWhenUsable` in `Users.ts` seeds the settings
   row, the methodology document and the starter checklists the first time an account is
   verified, active and not an agent: by the signup link, or when an owner creates an account
   already confirmed (`auth/provision.ts`). A failure is logged and never undoes the save.

Why the password is not taken at signup: with no approval gate, a password chosen at signup
would let an attacker register someone else's address with the attacker's password and own
the account the moment the real holder clicks the link. Taking the password from the link
closes that.

## Setting the password from the link

The confirmation mail links to `/verify?token=…`.

- The loader moves the token into the `__Host-signup-token` cookie (lifetime: the link's 24
  hours) and redirects to `/verify` without it, so the token does not stay in the address
  bar or in the history.
- The page asks `POST /api/users/link-address` (`purpose: "signup"`) for the address the link
  belongs to and shows it, so a password manager saves the new password under the right
  address. That endpoint changes nothing.
- The form posts to `/verify/complete`, which calls `POST /api/users/complete-signup` with the
  token, the password and an optional name. The CMS refuses a link older than 24 hours
  (`410`, `link-expired`) or one that is unknown or already used (`400`, `link-invalid`),
  checks the password rules, then sets the password, `_verified: true` and clears the token
  in one update.
- The web app then signs the member in and clears the signup cookie.

Verification tokens are 20 random bytes. Payload's own verification mail is turned off
(`silencePayloadVerificationMail`); the CMS sends its own, with a plain-text part and the
cooldown above. Payload's `POST /api/users/verify/:token` stays front-door-only and the web
app does not call it.

## Resending a confirmation link

`/verify` without a valid link offers a resend form, which calls
`POST /api/users/resend-verification`. It answers `{"message":"Success"}` for every address
and, in the background, sends a fresh link only to an unconfirmed address outside the
10-minute cooldown.

## Recovering a lost password

1. `/forgot-password` (Turnstile, rate limits) calls `POST /api/users/request-reset` and always
   shows the same confirmation.
2. In the background (`sendResetLink` in `auth/signup.ts`):
   - an unknown address gets nothing;
   - an unconfirmed address gets a confirmation link instead, because a password can be
     reset only on a confirmed account;
   - a confirmed member gets a reset link valid for 60 minutes. Asking again while the link
     still has 15 minutes or more left sends the same link with the minutes remaining, so a
     second request never kills the first mail's link. At most one reset mail goes out per
     10 minutes.
3. The link opens `/reset-password?token=…`. As with signup, the token moves into the
   `__Host-reset-token` cookie (one hour) and leaves the address bar; the page shows the
   address from `link-address` (`purpose: "reset"`).
4. The form calls Payload's `POST /api/users/reset-password` with the front-door header. The
   CMS, before writing anything:
   - refuses a suspended account (`account-suspended`);
   - applies the password rules against the link's address and name;
   - refuses an unconfirmed account (`403`).

   It then ends every API key and assistant connection on the account, writes the password,
   ends every session, and signs the holder in. The answer carries `access` (`ended` or
   `keys-only`), so the confirmation the member reads is the true one. A notice goes to the
   address in every case.

Payload's own `POST /api/users/forgot-password` is not served at all, on either door
(`requireFrontDoorForRecovery`): it sends an HTML-only mail and knows nothing of an
unconfirmed signup. A reset link ends in the same write as a new password, a new address or a
suspension (`endResetLink`).

## Changing a password or an address

- **Password.** Settings calls `POST /api/users/change-password` with `currentPassword`,
  `newPassword` and `disconnect` (whether to also end API keys and assistant connections;
  required, never assumed). Only a signed-in person with a session may call it: a key, the
  agent or a suspended account is refused before the password is checked. Every session ends
  with the password; the web app signs the member's own browser back in.
- **A plain `PATCH` cannot set a password.** For a member it answers `403` and points to
  `change-password` or the reset link. The owner may set another account's password from the
  admin, but not their own: that also answers `403` and points to Settings in the app
  (`refuseMemberCredentialWrites`). A stolen session therefore cannot set a password without
  knowing the current one.
- **Address.** Only the owner may change an account's email address. A member's address is
  where recovery mail goes, so letting a session change it would hand over the account.

Checking the current password (for a password change, minting a key and deleting the
membership) is limited to 5 attempts a minute per account, counted before the hash; past that
the answer is `429` with `Retry-After: 60` (`auth/currentPassword.ts`).

Password rules (`packages/shared/src/password.ts`): 12 to 128 characters, not built from the
address or the name, and not one of the common passwords that lead breach lists. The same
rules apply at signup, reset and change.

## Roles and statuses

`role` is `owner`, `agent` or `member`; `status` is `active` or `suspended`
(`packages/shared/src/types.ts`). Only an owner writes either field, and never on their own
account (`refuseSelfPrivilegeWrites`), so nobody lifts their own suspension or promotes
themselves.

- `owner` administers the deployment from `/admin`. In the web app the owner is a member like
  any other, scoped to their own rows.
- `agent` is the machine identity `portfolio-prices` uses. It reads across tenants and writes
  market data and snapshots, but no tenant content.
- `member` is a person who signed up. Own rows only, no `/admin`.

`role` defaults to `member` and `status` to `active`, and a non-owner create is re-stamped
`member`/`active` by `stampSignupDefaults`. This default matters: when field access denies a
write, Payload drops the value and applies the field's `defaultValue`, so a default of
`owner` would make every anonymous create an owner.

The full access matrix is in [`docs/api.md`](api.md#roles-and-statuses).

## Suspension and retention

- A suspended account is refused at login (`account-suspended`; the web app shows
  `/account-suspended`), loses every session at once, and is refused by every access rule,
  key and MCP grant. `suspendedAt` records when.
- `POST /api/account-retention/purge`, called daily by `portfolio-prices`, deletes members
  whose address was never confirmed 7 days after signup (they own no row), and erases
  suspended members 12 months after `suspendedAt`, ten a call, through the normal erasure
  chain.
- A member deletes their own membership from Settings, which calls
  `POST /api/users/delete-membership` with the current password. That erases the whole
  ledger; see [`docs/api.md`](api.md#deleting-a-user-erases-everything-it-owns).

## Credentials other than the session

- **Personal API keys** (`Authorization: Bearer pat_…`) are minted by a member from Settings,
  with the current password, scoped `read` or `read-write`, and stored only as a SHA-256 hash.
  They reach one tenant and never act on credentials or the membership. See
  [`docs/api.md` § Personal API keys](./api.md#personal-api-keys) and
  [`apps/cms/README.md` § Personal API keys](../apps/cms/README.md#personal-api-keys).
- **Payload's built-in key** (`Authorization: users API-Key …`) is set only by an owner and is
  what the `agent` identity uses.
- **MCP connections** mint a personal key through a consent screen; see
  [`docs/api.md` § The MCP server](api.md#the-mcp-server).

## Abuse surface

| Concern | Measure |
| --- | --- |
| Bot signups, mail spam | Every anonymous form goes through `guardPublicForm` (`apps/web/app/lib/guard.server.ts`): origin check, rate limits, Turnstile. The CMS endpoints answer only to the front-door header, so nothing else can make the service send mail. One mail per address per 10 minutes. |
| Address enumeration | `register`, `resend-verification` and `request-reset` answer the same, at the same speed, for every address; the work happens after the response. The public login spends a hash on every refused address. |
| Password guessing | Rate limits on the web login (per client address and per account) and on the CMS's public login (per client address, and per address tried). Payload's lockout is off (`maxLoginAttempts: 0`), so a guesser cannot lock a member out; the rate limits do that job. Rate-limit windows are 10 or 60 seconds; see [`apps/web/README.md`](../apps/web/README.md#rate-limiting). |
| A stolen session | Changing the password, minting a key or deleting the membership asks for the current password. Changing the address is owner-only. Every new key or assistant connection mails the member. |
| Token lifetimes | Signup link 24 hours, reset link 60 minutes, session 8 hours (`SESSION_SECONDS`). |
| Cookies | The web app sets three cookies, all its own and all `HttpOnly; Secure; SameSite=Lax; Path=/` with the `__Host-` prefix: `__Host-payload-token` (session), `__Host-signup-token`, `__Host-reset-token` (`apps/web/app/lib/cookies.server.ts`). |
| Growth per member | Per-member quotas on every tenant collection and on upload storage; see [`docs/api.md`](api.md#responses-and-errors). |

## Email delivery

The CMS sends mail through Cloudflare Email Sending: the `send_email` binding `EMAIL` in
`apps/cms/wrangler.jsonc`, and a small local Payload adapter in `apps/cms/src/email/cloudflare.ts`,
because Payload has no official Cloudflare adapter. The sender is `no-reply@portofoliu.app`.
SMTP adapters are not used: they need socket behaviour the Workers runtime does not fully
provide. The binding exists only on the deployed worker, so local development does not send
mail; see [`README.md`](../README.md#run-it-locally).

Templates are in `apps/cms/src/email/templates.ts`: confirmation, already a member, reset,
password changed, new key or connection, membership deleted, and the owners' new-account
notice.

## Why Cloudflare Access is not the user system

Access gates requests at the edge with Cloudflare's identity. It has no `users` row, no role
and no tenant, and the application behind it would still need everything above. It would
also turn every public API call into a redirect to a login page. So members are Payload users,
and Access guards only the owner's admin and the CMS's public login on the hosted service.

## Traps

- **Payload's local API defaults to `overrideAccess: true`.** The signup and recovery code
  uses it on purpose for acts that belong to no member (creating the row, setting the first
  password). Do not copy that pattern into code that serves a member's request.
- **Payload's `resetPassword` signs the holder in when it finishes.** Without
  `refuseUnverifiedReset`, an unconfirmed signup could get in through a reset, past
  confirmation, provisioning, the member cap and the owners' notice.
- **A reset runs no `afterChange` hooks.** The patched reset writes through `db.updateOne`, so
  the password-changed notice runs from an `afterOperation` hook (`noticeOfReset`).
- **Session writes go through `auth/sessionStore.ts`.** Payload's own session code rewrote the
  whole user row, so a sign-in overlapping a password change could restore the old hash. The
  patched payload in `patches/` routes every session write through the store.
- **Unlock is closed.** No account is ever locked, so `access.unlock` is `false`. Left out,
  Payload's default would open the operation to every signed-in caller.
