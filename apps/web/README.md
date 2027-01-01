# web (`portfolio-web`)

The member-facing app: React Router v8 with SSR, built and deployed by `@cloudflare/vite-plugin`,
styled with Tailwind v4.

It holds **no D1 or R2 bindings**. Every read and write goes to the CMS worker over the `CMS`
service binding, and the member's own session authorises it, so the CMS's tenancy rules are the
enforcement and this app adds none of its own.

## Bindings and secrets

| Binding | What it is |
| --- | --- |
| `CMS` | Service binding to `portfolio-cms`. All data. |
| `PRICES` | Service binding to `portfolio-prices`. Write-side only: the Refresh button asks for a price pass. Nothing is read through it. |
| `SIGNUP_LIMITER`, `SIGNUP_ALL_LIMITER`, `RECOVERY_LIMITER`, `LOGIN_LIMITER`, `LOGIN_ACCOUNT_LIMITER`, `EXPORT_LIMITER`, `REFRESH_LIMITER`, `SEARCH_LIMITER` | Rate limits, see [Rate limiting](#rate-limiting) and [Dashboard (`/`)](#dashboard-) |
| `SIGNUP_SECRET` | The front-door header value, sent to the CMS on every call |
| `MCP_CONSENT_REQUEST_SECRET` | HMAC key of the MCP consent request, shared with `portfolio-mcp` |
| `MCP_GRANT_SIGNING_KEY` | Ed25519 **private** key that signs the MCP consent grant. This worker only. |
| `REFRESH_TOKEN` | Authorises `POST /refresh` on `portfolio-prices` |
| `PUSH_PLATFORMS` | Optional. Where the phone app offers price alerts as notifications: `ios`, `android` or both with a comma |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | The Turnstile widget key and the `siteverify` secret |

How to generate and install them: [`docs/architecture.md`](../../docs/architecture.md#secrets).

## Talking to the CMS

`cmsFetch` in `app/lib/cms.server.ts` is the only way this app reaches the CMS. It sets three
headers on every call, and each one is load-bearing.

- **`Origin: <the CMS origin>`.** Payload accepts a `payload-token` cookie only when the request
  carries an `Origin` in its `csrf` allowlist or a browser-set `Sec-Fetch-Site`. A
  service-binding fetch has neither. Payload adds `serverURL` to `csrf` by itself, so the CMS's
  own origin is accepted. Drop the header and every read answers 401 and every page bounces to
  `/login`. The e2e `cms` fixture sets it for the same reason.
- **`X-Signup-Secret` (the front-door header).** It marks a request that came through this app
  rather than off the public internet. The CMS refuses its anonymous-only auth endpoints
  (`register`, `complete-signup`, `request-reset`, `reset-password`, `verify/*`,
  `resend-verification`) without it, so it goes on every call, not only on signup. The value must
  be identical on both workers; while it is not, signup and password recovery fail. See
  [The public CMS origin](../../docs/architecture.md#the-public-cms-origin) and
  [The front door](../cms/README.md#the-front-door).
- **The app-surface header (`member`).** It tells the CMS this is the app, not the admin, so even
  the owner is scoped to their own rows here.

A member never sees the CMS: no link, no address and no copy names it. The sidebar's `Admin ↗`
link renders only for `role === 'owner'`; `routes/authed.tsx` decides that on the server, so the
link is absent from a member's HTML rather than hidden. `e2e/admin-door.spec.ts` holds that line.

## The anonymous auth surface

### One door

Every anonymous POST opens with `guardPublicForm(env, request, …)` in `app/lib/guard.server.ts`.
It is the only thing in this app that hands a route the `FormData` of an anonymous request:

```ts
const guard = await guardPublicForm(env, request, {
  action: 'resend-verification',
  binding: 'RECOVERY_LIMITER',
  challenge: true,
})
if (!guard.ok) {
  return data({ error: guard.error }, { status: guard.status })
}
```

One `action` name keys both the rate-limit bucket and the Turnstile action, so the two cannot
drift apart. `challenge` has **no default**: a new form must answer `true`, `false` or
`'busy-address'` in the same breath as its rate limit, and the type accepts a challenge only for
an action that `TurnstileAction` in `lib/turnstile.ts` knows. A route that skips the guard loses
its rate limit as well as its challenge, which makes the omission obvious. Route middleware cannot
do this job: the Turnstile token is in the body, and middleware that read the body would leave
the action nothing to parse.

### Origin check

`rejectCrossOrigin` runs in `workers/app.ts` before any route, on every request that is not
`GET`, `HEAD` or `OPTIONS`. It answers `403` when:

- `Sec-Fetch-Site` is present and is anything but `same-origin` or `none` (so `same-site`, which
  covers the CMS's own host under the same domain, is refused too);
- `Origin` is present and is not this app's origin;
- **neither header is present.**

`/login` and `/reset-password` answer with `Set-Cookie`, so a cross-site POST would mean session
fixation. React Router's own CSRF check looks only at `Origin`; this one also covers a request
that declares `Sec-Fetch-Site: cross-site` without an `Origin`.

### Human check (Turnstile)

| Action | Challenge |
| --- | --- |
| `POST /signup` | Always |
| `POST /forgot-password` | Always |
| `POST /verify` (resend the link) | Always |
| `POST /login` | Only after repeated tries on one address (`'busy-address'`) |
| `POST /api/mobile/auth/login` | The same, with the token in `humanCheck` |
| `POST /verify/complete`, `POST /reset-password` | Never: both need a token this app put in an HttpOnly cookie |

The three actions that send an email are always challenged, because each reaches
`payload.sendEmail` and a per-minute rate limit alone does not stop a patient loop from draining
the email quota.

Sign-in is challenged only when the address typed into the form passes `LOGIN_ACCOUNT_LIMITER`
(10 a minute). The key is an HMAC of the normalised address under `SIGNUP_SECRET`
(`addressLimitKey` in `packages/shared/src/secrets.ts`), so the limiter never sees the address.
Past the limit the form asks for the human check instead of refusing. Nobody is ever refused for
it, so nobody can keep another person out by trying their address, and the answer is the same
whether or not the address belongs to anyone. There is no account lockout.

How the pieces fit:

- `lib/turnstile.ts` states the contract once: the field name and the action names. It has no
  `.server` suffix so the client component can import it.
- `components/turnstile.tsx` renders the widget **explicitly** from a `useEffect` into a container
  React leaves empty, and writes the token into a React-controlled hidden input
  (`response-field: false` stops Turnstile adding a second one). The declarative
  `<div class="cf-turnstile">` does not survive SSR here: Turnstile mutates the form during
  hydration, React regenerates the tree and throws away the input holding the token.
- `/human-check` (`lib/human-check.server.ts`) is the widget alone, for the mobile app's web view. It
  posts the token to the app, which sends it with the sign-in
  ([ADR-012](../../docs/adr/012-human-check-inside-the-app.md)).
- The widget resets after any submission that does not navigate away. The token is verified
  before the route reads its own fields, so a rejected submission has already spent it.
- `lib/turnstile.server.ts` verifies with `siteverify`: `success` must be true, the action must
  match, and the hostname must be in `TURNSTILE_HOSTNAMES` (default: the `WEB_ORIGIN` host, plus
  localhost under dev). **It fails closed**: no token, an oversized token, a network error, a
  non-2xx, a body that is not JSON, or an unset `TURNSTILE_SECRET` all refuse the submission.
- A result carrying `metadata.result_with_testing_key` skips the action and hostname checks,
  because Cloudflare's testing keys return `example.com` and no action. The branch is guarded by
  `import.meta.env.DEV`, which is statically false in the built bundle.

**Keep the widget at `clearance_level: no_clearance`.** This is a constraint, not a default. With
clearance enabled, Cloudflare sets a `cf_clearance` cookie, which would make the cookie section of
the published privacy notice (`app/routes/privacy.tsx`, served at `/privacy`) false. Raising it
means rewriting that notice in the same change. Keep localhost off the production widget's domain
list; local development uses Cloudflare's published testing keys.

To check the production widget's domain allowlist after a domain change, compare error codes, not
tokens. A real `managed` widget never issues a token to an automated browser; it just stalls. A
hostname outside the allowlist fires `error-callback` with `110200` within a second, and an
allowlisted one fires nothing.

### Rate limiting

Each anonymous action consults a Workers rate-limiting binding before it does anything expensive.

| Action | Binding | Budget | Key |
| --- | --- | --- | --- |
| `POST /signup` | `SIGNUP_LIMITER` | 2 a minute | client network |
| `POST /signup`, every caller | `SIGNUP_ALL_LIMITER` | 10 a minute | `signup:all` |
| `POST /forgot-password`, `POST /verify`, `POST /verify/complete`, `POST /reset-password` | `RECOVERY_LIMITER` | 3 a minute each | client network |
| `POST /login` | `LOGIN_LIMITER` | 8 a minute | client network |
| `POST /login`, per address | `LOGIN_ACCOUNT_LIMITER` | 10 a minute, then the human check | HMAC of the address |
| `GET /settings/export`, the Refresh button | `EXPORT_LIMITER` | 2 a minute each | the member |
| Creating or replacing the calendar link | `EXPORT_LIMITER` | 2 a minute, since each one sends an email | the member |
| `GET /holdings/find`, `GET /api/mobile/instruments` | `SEARCH_LIMITER` | 20 a minute, both together | the member |
| “Find symbols by ISIN” in the imports | `SEARCH_LIMITER` | 20 codes a minute, apart from the searches above | the member |

- **The client network** is `clientBucketOf` in `packages/shared/src/clientAddress.ts`, read from
  `CF-Connecting-IP`. An IPv4 client is its address. An IPv6 client is its **/64**, because one
  subscriber is routinely given a whole /64 and could otherwise rotate through it for an
  unlimited budget. An IPv4-mapped IPv6 address counts as its IPv4. Addresses that do not parse
  share one bucket.
- Buckets are keyed by action name, so the four actions on `RECOVERY_LIMITER` each get their own
  count.
- `SIGNUP_ALL_LIMITER` is checked **after** Turnstile, so only requests that passed the human
  check count, and a bot flood cannot use up the shared budget. The CMS sends at most one confirmation link
  per address in 10 minutes.
- A form posted before its human check finished is answered before the rate limit, so it does not
  spend one of the person's attempts.
- A missing or failing limiter **fails open** (`withinRateLimit` in
  `packages/shared/src/rateLimits.ts`) and logs an error: a broken limiter must not take sign-in
  down.
- A refusal answers `429` with a plain sentence and does not say which limit it hit.

**The windows are a minute because the platform offers nothing longer.** The binding's `period`
accepts `10` or `60` seconds only, so no config here expresses an hourly cap; do not describe one
as such. The limiter is also per Cloudflare location and eventually consistent, so treat the
numbers as a ceiling on sustained abuse. A patient attacker who stays under the per-minute
ceiling is not stopped. WAF rate-limiting rules could count over longer periods, but only on
paid Cloudflare plans (an hour needs Enterprise), so on the Free plan this is an accepted residual
risk. [`docs/architecture.md`](../../docs/architecture.md#what-this-does-not-close) records the
same conclusion; change both together.

### Link tokens never stay in the address bar

The emailed links carry `?token=`; nothing else survives an email client. The loader of
`/reset-password` and of `/verify` moves the token into a cookie (`__Host-reset-token`, one hour;
`__Host-signup-token`, as long as the link lives) and redirects to the bare path. The form posts
no token; the action reads the cookie and clears it. So a reload, a back-button press or a mail
scanner that opens the link first spends nothing, and the token reaches a request URL once.
Workers Logs keep no per-request record (`invocation_logs: false`) and redact query strings
(`wrangler.jsonc`), so not even that one is stored.

Before it shows the form, each loader asks the CMS which address the link belongs to
(`POST /api/users/link-address`, which spends nothing). A live link shows the address above the
password fields; an expired or unknown link shows the dead-link screen at once. If the CMS cannot
answer, the form shows without the address.

### Auth screens

- **No account oracle.** `/signup`, `/forgot-password` and the resend answer the same whether or
  not the address exists. `/signup` checks the shape of the address before calling the CMS, so a
  typo is reported as a typo instead of disappearing into the neutral "check your inbox" screen.
- **Login failures are mapped, not flattened** (`lib/cms-auth.server.ts`). Only a `401` reads as
  wrong email or password. A suspended account goes to `/account-suspended`. Anything else (a 5xx,
  an unreadable body, a fetch that threw) reads as *unavailable* and answers `502`, so an outage
  never looks like a typo.
- **The suspended refusal survives a one-sided deploy.** The CMS refuses a suspended account with
  `data: { code: 'account-suspended' }`, and `refusedAsSuspended` reads that code. The constant
  lives in `@portfolio/shared`.
- **Every confirmation is a GET** (post/redirect/get): `/signup?outcome=sent`,
  `/forgot-password?sent=1`, `/verify?resent=1`, `/reset-password?saved=<status>`. A reload never
  drops the person back onto an empty form. A reset on a suspended account saves the password but
  cannot sign in, so it lands on `?saved=suspended`.
- **Every auth route exports an `ErrorBoundary`** (`AuthErrorBoundary` in
  `components/auth-layout.tsx`), so a CMS outage gets a sentence a person can act on.
- **Password managers.** `/verify` and `/reset-password` carry `AddressField`, a read-only
  `autocomplete="username"` input with the address, so a password manager files the new password
  under the right username. When the address lookup fails it falls back to an empty text input
  hidden with `sr-only`, not `type="hidden"`, which Chrome's autofill skips. The change-password
  form in `/settings` carries `HiddenUsername` for the same reason.
- **Fields.** `Field` in `components/ui.tsx` links its label with `htmlFor` and the hint with
  `aria-describedby`, so a screen reader does not read the hint as part of the name. A rejected
  field gets `aria-invalid`, and `FormAlert` moves focus to the error.

## Sessions and the authed layout

Everything that needs a session sits under the `routes/authed.tsx` layout in `app/routes.ts`; a
route placed outside it gets no session check. Outside it: `/welcome`, the auth screens
(`/login`, `/logout`, `/signup`, `/verify`, `/verify/complete`, `/forgot-password`,
`/reset-password`, `/account-suspended`, `/farewell`), the public pages (`/privacy`, `/terms`,
`/assistants`), the crawler files (`/robots.txt`, `/sitemap.xml`, `/llms.txt`,
`/.well-known/openai-apps-challenge`), `/human-check`, `/version` and `/dev-login`.

Resource routes inside the layout (`/settings/export`, `/artifacts/:id/file`) run no parent
loader, so each does its own session check.

`workers/app.ts` adds `X-Robots-Tag: noindex, nofollow` to every response outside the public
pages and crawler files (`lib/indexing.ts`).

The check is `requireActiveUser` in `lib/session.server.ts`. Its three refusals must stay
distinct:

- **No cookie.** A request for `/` goes to `/welcome`; any other path goes to `/login` with the
  destination kept.
- **A cookie the CMS no longer accepts.** Redirect to `/login?ended=expired`, *clear the dead
  cookie*, and say the session ended. The copy does not guess why: expiry, a password change and
  a suspension look the same from here.
- **A valid session on a suspended account.** Redirect to `/account-suspended`. Sending it to
  `/login` would loop, because the login loader would send a valid session straight back.

Payload re-reads the user on every request, so a suspension takes effect on the next navigation.
`slideSession` refreshes the token once less than half of the session is left, once per request
and before any loader runs, so every loader reads with the new token.

**A password change is verified before it is written.** Payload would change a password on the
strength of the session cookie alone. `changePassword` in `lib/settings-write.server.ts` signs in
with the current password first and only then writes the new one. The CMS ends every session on
a password change, so the action clears the cookie and redirects to `/login?reset=done`.
Passwords are read with `rawOf`, never the trimming `textOf`.

## MCP consent (`/connect`)

This app is where a member approves an MCP connection, because the session cookie is bound to
this host and the MCP worker can never see it. `apps/mcp` redirects the member here with a sealed
consent *request*; `/connect` shows the client's claimed name, where the answer goes, the scope
asked and the signed-in address, and offers: allow, allow reading only (when writing was asked),
or decline. On approval it **signs** a consent *grant* naming the member; the browser carries it
back to the MCP worker, which asks the CMS to mint a `pat_` key. The key goes from the CMS to
`apps/mcp` over a service binding and never passes through this worker or a URL.

The two legs are signed differently, and that difference is the security property:

- The **request** is HMAC-SHA256 under `MCP_CONSENT_REQUEST_SECRET`, shared with `portfolio-mcp`.
  A forged request only produces a screen the member must still approve by hand.
- The **grant** is an Ed25519 signature under `MCP_GRANT_SIGNING_KEY`, which **only this worker
  holds**. `portfolio-cms` and `portfolio-mcp` hold the public half and can verify a grant but not
  produce one, so a compromised MCP worker cannot mint a key for a member who approved nothing.

Before an approval, the CMS (`/api/api-keys/approval`) says whether to ask for the password again
and whether the approval replaces an existing connection of the same client. The approval it
returns is sealed to this user, this sign-in and this request, so a grant outlives neither a
password change nor a sign-out. Approve and decline each end on their own page before the
browser moves on, so a client that hands the callback to a native app still leaves the member
an answer on screen.

`app/lib/connect.server.ts` is the only module that touches either key. The signer lives at
`@portfolio/shared/consent-signing`; the package barrel does not re-export it, and `biome.jsonc`
bans the import under `apps/mcp/src/**`.

**Rotating.** While `MCP_CONSENT_REQUEST_SECRET` differs between the two workers, `/connect` says
"This request cannot be read", which is also the answer to a forged request. When you rotate the
keypair, install the new public half on `portfolio-cms` and `portfolio-mcp` **before** the new
private half here; otherwise the member approves and the CMS then refuses the grant.

## Screens

### Dashboard (`/`)

`app/lib/portfolio.server.ts` reads the settings row, holdings (closed ones included), accounts
and daily totals in one round of requests, then prices and exchange rates in a second, and hands
them to `computeNetWorth` from `@portfolio/shared`, the same pure module the prices worker uses
for the nightly total. The page and the stored total therefore cannot disagree about what a
holding is worth; the exclusion rules live in that module.

From the top: net worth in whole units with its valuation stamp; Day, Holdings (valued, unvalued,
stale), and Gross assets and Owed only when something is owed; the alert inbox; the category donut
beside the Trend card; the distance from the member's targets, or a link to `/targets` to set
them; the largest ten holdings with one row for the rest; a link to the
methodology. An empty ledger shows the onboarding card instead.

- **Weight is a share of gross assets, not of net worth.** Every weight and every donut slice
  divides by `grossAssets`, so the asset weights sum to 100%. A `liability` holding keeps its
  positive balance and reads `owed` (`OWED_WEIGHT` in `lib/formats.ts`) where a weight would be;
  the caption under the donut says what was subtracted. The holdings page uses the same basis.
- **Trend** draws the daily totals for 30 days, the year to date, one year or everything
  (`?range=`, `lib/history.ts`). The line starts at the first non-zero day; days stored in
  another base currency are left out rather than plotted, and the card says how many days are
  missing or excluded.
- **Format in the loader.** Every number and date is formatted on the server and sent as a
  string. Formatting in the component runs again at hydration with another clock and locale, and
  React reports a mismatch.
- **Never drop a holding that cannot be valued.** It renders with its reason. Valued holdings
  with non-blocking issues (`suspended` → "trading suspended", `undated-manual-value` →
  "undated manual value") keep their value and surface the warning directly under the row.
  Pending stock splits also surface a banner linking to `/holdings` until the member adjusts or
  keeps the holding's quantity.
- The stale flag is dated by `lastConfirmedAt` (`lib/last-confirmed.ts`); the thresholds are in
  [Staleness thresholds](../../docs/operations.md#staleness-thresholds).

`refreshPrices` posts through `env.PRICES`, metered by `REFRESH_LIMITER` (`2 / 60 s`) under
separate per-member keys: `refresh-manual:<owner>` for the Dashboard Refresh button and
`refresh-auto:<owner>` for background `refreshAfterSave` calls triggered when creating a
price-feed holding, reopening a closed price-feed holding (`shouldRefreshHoldingReopen`), or
editing a holding in a way that introduces or revives pricing (`shouldRefreshHoldingEdit`). Separate keys ensure automatic post-save refreshes never consume
the member's manual Refresh button allowance. Under `vite dev` there is no second worker for
the binding, so it calls `PRICES_DEV_URL` if set and otherwise says Refresh does nothing in dev.

### Holdings (`/holdings`)

`lib/holdings-data.ts` groups the open holdings by account or by category. Each group keeps
`gross` (assets) and `owed` (liability balances), and its subtotal is `gross - owed`, so a loan in
a bank account reduces that account's subtotal. The page total is net worth and equals the sum of
the group subtotals; `e2e/holdings.spec.ts` asserts that identity. A group that holds only debt
shows a positive balance marked `owed`. Row and group weights are shares of the ledger's gross
assets, the same basis as the dashboard.

A holding's account is optional: `account: null` is "Held directly", and there is no sentinel
account row. Deleting an account releases its holdings to held directly (`ON DELETE SET NULL`);
archiving it closes its open holdings, a CMS rule explained in
[`apps/cms/README.md`](../cms/README.md#archiving-an-account-closes-its-positions). Holdings
have no hard delete: closed keeps the history and leaves net worth.

**Stock split notices** (`lib/split-notices.ts`) offer one-click apply, keep, and undo actions
when a price-feed holding predates a symbol's reported split. Before offering or executing
`split-undo`, `inspectAppliedSplit` walks the holding's Payload version history and fails closed:
undo is only permitted when version history explicitly verifies the pre-split quantity transition
and confirms no later quantity edit occurred. If the member edited the quantity separately, or if
version history is unavailable, malformed, or evicted past CMS retention, undo is hidden and any
stale-tab undo POST is refused with guidance to edit the quantity manually. Reverse splits that
would round a positive share count down to `0` are also refused.

**Find a share or fund** (`components/instrument-finder.tsx`, on `/holdings/new`) reads
`GET /holdings/find?q=`, which asks Yahoo's search for a name, ticker or ISIN and returns up to eight
listings whose symbol the price feed can read. A listing in a currency that the app does not hold,
such as `0700.HK`, is refused on save. The phone reads the same through
`GET /api/mobile/instruments`. The answer has no currency, so the form shows the exchange. An ISIN
with a wrong check digit is refused before anything is sent. Bucharest bonds are not in Yahoo's search.

### Transactions (`/transactions`, `/holdings/:id/transactions`)

A transaction belongs to a holding and never replaces it
([ADR-010](../../docs/adr/010-transactions-beside-the-holding.md)). `performanceOf` in
`packages/shared/src/transactions.ts` states a return only when the transactions explain the
holding: one currency, quantities that add up, no unanswered split, and a current value. Otherwise
the page says which of these is missing (`GAP_LINES`). Income is converted at today's stored rates,
and the page says so, because no rate of the day it was received is kept.

### Research (`/research`)

The loader reads every note in one request and filters, searches and sorts from the URL
(`status`, `tag`, `q`, `sort`), so a filtered view can be bookmarked and the filter form works
without JavaScript. Prices are looked up by `research.quoteSymbol`, never `ticker` (see
[Words](#words)).

- **Margin of safety** is computed only when the price and the recorded value share a currency;
  otherwise it shows a dash. Across currencies without an exchange rate it would be a confident,
  wrong number. The detail page (`/research/:id`) also shows a stale-quote flag whenever the
  stored price's `checkedAt` exceeds `priceStaleAfterMinutes`. The value it compares against is
  the member's choice (`user-settings.ledgerUpsideBasis`): the point estimate, or the
  probability-weighted value of the scenarios, which falls back to the point estimate so both
  settings rank the same notes. Rows where the basis changed the figure carry an `EV` mark.
- **Scenario arithmetic** (`lib/research-scenarios.ts`) normalises the expected value by the
  actual probability sum, `Σ(value×p)/Σp`, and the detail page says when the sum is not 100.
  Scenarios without a value are left out, not counted as zero. Derived numbers are computed here
  from stored facts, never stored.
- **The valuation timeline** on a note's page (`lib/research-revisions.ts`) is built from the
  note's Payload versions: consecutive equal valuations collapse, so prose edits do not draw fake
  revisions. The price series is one point per UTC day, read newest-first and paged, and dropped
  entirely when its currency differs from the note's. When a paging cap bites, the section says
  so. A revision saved without a reason reads "No reason given", and the reason box is never
  prefilled.
- **The anchoring flag** counts back from the latest revision while each one moved the same way
  the price moved in the 30 days before it. A flat move, a gap or a change of basis breaks the
  streak. At `anchoringStreakThreshold` it shows one line. The only way to dismiss it is the
  settings toggle; a per-note dismissal would turn it into a checkbox to clear.

### Editing

Create and edit are routes (`/x/new`, `/x/:id/edit`), not modals. Every `:id` route opens with
`requireRowId` and `requireRow` (`lib/row.server.ts`), which answer one undifferentiated
`Not found` for a malformed id, a deleted row and another member's row. Do not widen that into a
tell.

- **Payload errors are parsed in one place**, `lib/payload-errors.ts`, into a per-field map plus
  a fallback. Input names follow Payload's error paths (`manualValue.amount`), so an error lands
  on its control without a mapping table. `draftOf(form)` hands back what was typed, so a refusal
  never loses input.
- **Every successful write redirects** with `?saved=<what>&id=<row>`, and the destination writes
  one line about it. The id travels, not the name, so ledger contents stay out of browser
  history.
- **Prose is plain text until it is not.** This app has no Lexical editor. `lib/lexical-text.ts`
  shows a document made only of paragraphs, plain text, line breaks and h2/h3 headings (written
  `## ` and `### `) as a textarea, and round-trips it losslessly. Anything else renders read-only
  through `components/richtext.tsx` and is left out of the save; the action recomputes that from
  the stored document rather than trusting the form.
- **Holding form.** Both valuation branches are in the document and the inactive one is hidden
  after hydration, so nothing inside a branch is `required` (Chrome refuses to submit a hidden
  required control without saying why). The branches use different quantity names, and
  `holdingBody` nulls the other branch's fields on every write.
- **Checklists copy, not link.** A note copies a template's items; `attachTemplate`
  (`lib/checklist-items.ts`) keeps the tick and note of each item whose `key` survives a template
  change. Attaching a template with no items changes nothing.
- **Deletes** sit behind a `<details>` with a second submit, not a `confirm()` dialog, so they
  work without JavaScript.
- **Uploads** go through the route's own action, rebuilt into Payload's upload shape with the
  research id set server-side. `/artifacts/:id/file` streams private files back with `no-store`,
  `nosniff` and a sandbox CSP, and answers one 404 for anything it will not serve.
- **Policy versions** are read through the parent first, so another member's document is a 404
  before the versions query runs. The boundary is still the CMS's `access.readVersions`.

## Testing

### Unit tests

`test/**/*.test.ts` runs under Vitest in a node environment (`pnpm --filter web test`, part of
the root `pnpm test`). It covers the pure modules under `app/lib`: form parsing, the Lexical
round trip, scenario arithmetic, checklist rules. The directory sits inside
`tsconfig.cloudflare.json` rather than its own project, because a separate composite project
would need declaration output that the repo-wide `noEmit` forbids.

### Playwright

`e2e/` drives the app in Chromium. CI runs it on every pull request and every push to `main`
against a throwaway stack (the `e2e` job in `.github/workflows/ci.yml`, which is also the
shortest complete statement of what it needs).

To run it locally, first start a **local** CMS seeded with an owner, as in
[Run it locally](../../README.md#run-it-locally), then:

```bash
pnpm --filter web test:e2e          # or pnpm test:e2e from the root
pnpm --filter web test:e2e:ui       # pick and re-run single specs
pnpm --filter web test:e2e:report   # the last HTML report
```

- Playwright starts `vite dev` on port 5199 itself, or reuses one already listening there. A
  hard production-origin refusal guard (`e2e/support/origin-guard.ts`) runs at Playwright config
  load (`e2e/support/paths.ts`), in `global-setup.ts`, when reading `.dev.vars`, and before
  every CMS API write helper — throwing immediately if any configured web, CMS, prices, or MCP
  URL resolves to `portofoliu.app` or `*.portofoliu.app`. Never point the suite at a deployed
  site: `/dev-login` exists only under `import.meta.env.DEV`, and the suite creates and erases
  memberships.
- It reads `apps/web/.dev.vars`: `CMS_DEV_URL` (a local CMS), `SIGNUP_SECRET`,
  `DEV_LOGIN_EMAIL` and `DEV_LOGIN_PASSWORD` are required.
- **The MCP specs need `MCP_DEV_URL`**, the origin of a running MCP worker. CI starts it with
  `wrangler dev -c dev/wrangler.jsonc -c dev/cms-proxy/wrangler.jsonc --port 8787` in `apps/mcp`.
  Without it, `mcp.spec.ts` and the MCP cases of `account-deletion.spec.ts` skip.
- The global setup signs in once through `/dev-login` and saves the session to
  `e2e/.auth/session.local`; credentials never appear in a spec.
- **Every spec that writes uses a scratch member** (`createTenant` / `tenantPage` in
  `e2e/support/tenants.ts`) and erases it in `afterAll`. Specs that seed global market data
  (`prices`, `fx-rates`, `price-fetch-log`) track every created row ID through
  `createMarketFixtures` (`e2e/support/market-fixtures.ts`) and delete them reliably in
  `runTeardown` (including partial `beforeAll` failures), so zero `E2E-*` rows are left behind.
  No spec writes the owner's seeded rows. Sign-ins are done once per file, because `/login`
  allows eight a minute.
- Assert shapes and relationships (a total equals another total, percentages close on 100),
  never literal amounts, which move with every price refresh.
- `tenancy.spec.ts` is the guard nothing else provides: two members, and every read, update,
  delete, forged `owner` and cross-member reference is refused, versions endpoints included.
  A new tenant collection, or a new versioned one, belongs in it.
- `turnstile.spec.ts` pins what the privacy notice promises: the widget sets no cookie, and
  Cloudflare is the only other host the challenged pages contact.

## Notes

- `pnpm run types` runs `wrangler types --env-file typegen.env`. That file is empty on purpose:
  without it, wrangler reads `.dev.vars` and writes local names and value hashes into
  `worker-configuration.d.ts`, which CI regenerates and diffs. Local-only variables are declared
  by hand in `app/env.d.ts`.
- `workers/app.ts` resolves the request handler once in production. Handing
  `createRequestHandler` a build *function* re-derives the route tree on every request; dev keeps
  the function form so HMR works.
- `isbot` looks unused but is not removable: with no custom `entry.server`, React Router's default
  one imports it.
- `tsconfig.cloudflare.json` pins `module: ES2022`, matching what the Cloudflare Vite plugin
  emits.

## Local development

Setup (secret files, first owner, seed, dev servers) is in
[Run it locally](../../README.md#run-it-locally). `apps/web/.dev.vars` holds:

| Variable | What it is |
| --- | --- |
| `CMS_DEV_URL` | The CMS origin under `vite dev`, which has no service binding: `http://localhost:3000` for a local `next dev` |
| `SIGNUP_SECRET` | The value the CMS checks, or local signup answers 403 |
| `MCP_CONSENT_REQUEST_SECRET` | The value the MCP worker holds, or `/connect` refuses every request |
| `MCP_GRANT_SIGNING_KEY` | The private half from `bun scripts/mcp-grant-keypair.ts`; the public half goes to the CMS and MCP workers |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET` | Cloudflare's always-pass testing keys, `1x00000000000000000000AA` and `1x0000000000000000000000000000000AA` |
| `DEV_LOGIN_EMAIL`, `DEV_LOGIN_PASSWORD` | The owner the `/dev-login` shortcut and the e2e suite sign in as |
| `MCP_DEV_URL` | Optional: a running MCP worker, for the MCP e2e specs |
| `REFRESH_TOKEN`, `PRICES_DEV_URL` | Optional: make the Refresh button reach a running prices worker |

```bash
pnpm dev          # vite dev server with HMR
pnpm build        # react-router build
pnpm preview      # build, then serve the worker locally
pnpm types        # wrangler types + react-router typegen; run after changing routes or wrangler.jsonc
pnpm typecheck
```

Deploys go through the root scripts; see [`docs/architecture.md`](../../docs/architecture.md).

## Words

Member-facing text uses only the words in the "Word to use" column.

| Thing | Word to use | Words not to use | One-sentence definition |
| --- | --- | --- | --- |
| An asset or a debt the member records | holding | position, line, row | One asset or one debt in the ledger, priced by the feed or valued by hand. |
| The broker or bank where holdings sit | account | container, custodian, institution (for the account itself) | A broker, a bank or another place that holds one or more holdings; "Held directly" is a holding with no account. |
| The sign-in and everything behind it | membership | account, profile, user account | The email, the password and the ledger that one member keeps; a member deletes a membership from Settings. |
| Something bought, sold, received or paid on a holding | transaction | trade, order, operation | A dated purchase, sale, dividend, interest or fee that already happened. |
| The person who signs in | member | user, keeper, account holder, tenant | The person who holds a membership. |
| Everything one member records | ledger | record, portfolio, account | All accounts, holdings, research notes, calendar entries, alerts, tags and settings of one member. |
| The holdings table on a page | holdings, the list | ledger, Holdings ledger | The table of holdings on the Net worth page or the Holdings page. |
| The settings section for base currency and thresholds | Valuation | Ledger | The base currency, the stale thresholds, the margin of safety basis and the anchoring flag. |
| A save that did not go through | "was not saved" | "The ledger refused" | The change did not reach the store; the message names the change, never an actor. |
| A figure that no refresh has confirmed within the threshold | stale | quiet, gone quiet | A price, an exchange rate or a hand-entered value that no refresh has confirmed within the threshold in Valuation settings. |
| The latest traded figure from the feed | price | quote | The figure the price feed last fetched for a symbol, with its currency. |
| The code the price feed knows | symbol | quote symbol | The code the feed prices, such as `VWRA.L` or `ASML.AS`. |
| The short name on a research note | ticker | symbol | The name the member uses for a company on a note, such as `ASML`; it is not sent to the feed. |
| The scheduled or manual fetch of prices and rates | price refresh | worker, prices worker, run | The job that fetches prices and exchange rates every 15 minutes and when the member presses Refresh. |
| The net-worth figure written once a night | daily total | snapshot | The total net worth written each night in the base currency; the trend line is made of these. |
| Taking an API key, a connection, a tag or a list item out | remove | revoke, delete | The item leaves the list at once; a removed key stops working at once. |
| Erasing a record with its own page, or the membership | delete | remove, erase, revoke | The record is gone for good: an account, a calendar event, a methodology version, a template, an alert rule, or the membership. |
| One saved item | record | row, document (for data) | One saved item in the ledger. |

Kept on purpose: "Held directly", "Priced by feed", "Valued by hand", "Archive" and "Close" keep their current meaning. "The quiet ledger of everything you own" on the sign-in page uses "quiet" as a description of the product, not of a price; it stays. "Workers", "Workers KV" and "Workers Logs" in the privacy notice are Cloudflare product names; they stay. "Erasure" in the privacy notice is the GDPR Art. 17 term. "Institution" is the name of the bank field on an account. "Refused" names a permission refusal, not a failed save. The methodology is a written document, so its pages say "document". Messages shown only under `vite dev` are for developers and may name the prices worker.

## Related documentation

- [`docs/architecture.md`](../../docs/architecture.md): workers, bindings, deploy order, secrets
- [`docs/api.md`](../../docs/api.md): the CMS API this app reads through
- [`docs/operations.md`](../../docs/operations.md): cron, staleness thresholds, limits
- [`apps/cms/README.md`](../cms/README.md): the data model behind every screen
- [`apps/mcp/README.md`](../mcp/README.md): the other side of `/connect`
