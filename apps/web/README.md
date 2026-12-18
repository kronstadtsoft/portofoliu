# web (`portfolio-web`)

The public front end: React Router v8 with SSR, built and deployed by
`@cloudflare/vite-plugin`. Styling is Tailwind v4.

It holds **no D1 or R2 bindings** — all data comes from the CMS worker through the `CMS`
service binding, so the database stays private to `apps/cms`.

## Bindings

| Binding            | Resource                                     |
| ------------------ | -------------------------------------------- |
| `CMS`              | Service → `portfolio-cms`                    |
| `PRICES`           | Service → `portfolio-prices`                 |
| `SIGNUP_LIMITER`   | Rate limit, 2 per 60s (see [Rate limiting](#rate-limiting)) |
| `SIGNUP_ALL_LIMITER` | Rate limit, 10 per 60s, one key for every signup |
| `RECOVERY_LIMITER` | Rate limit, 3 per 60s                        |
| `LOGIN_LIMITER`    | Rate limit, 8 per 60s                        |
| `SIGNUP_SECRET`    | Worker secret, sent to the CMS on **every** call (see below) |
| `MCP_CONSENT_REQUEST_SECRET` | Worker secret, opens the MCP consent request (see [`/connect`](#routes)) |
| `MCP_GRANT_SIGNING_KEY` | Worker secret, the **private** key that signs the MCP consent grant. **This worker only** |
| `TURNSTILE_SITE_KEY` | Worker secret, the widget's public key           |
| `TURNSTILE_SECRET` | Worker secret, for server-side `siteverify`     |

`PRICES` is write-side only: the dashboard's refresh button asks that worker to run a
price pass. Nothing is ever *read* through it — every number on the page comes from the
CMS. It needs the `REFRESH_TOKEN` secret, which is the same value `portfolio-prices`
checks:

```bash
wrangler secret put REFRESH_TOKEN --name portfolio-web   # paste, never echo
```

### Why `cmsFetch` sets an `Origin` header

`app/lib/cms.server.ts` puts `Origin: <the CMS origin>` on every call it makes, and that
line is load-bearing. Payload only accepts a `payload-token` **cookie** when the request
either carries an `Origin` that appears in its `csrf` allowlist or a browser-set
`Sec-Fetch-Site` (`payload/dist/auth/extractJWT.js`). A service-binding fetch is not a
browser request and has neither.

The allowlist used to be empty, which switched the check off entirely. It is no longer:
`apps/cms/src/payload.config.ts` sets `serverURL`, and Payload's config sanitiser appends
`serverURL` to `csrf` by itself. Drop the header and every read here comes back 401 and
every page bounces to `/login`. The origin claimed is the CMS's own, which is exactly what
these requests are — one worker calling another over a private binding.

The e2e suite's `cms` fixture talks to the CMS directly and sets the same header for the
same reason.

### `X-Signup-Secret` — the front-door header

`cmsFetch` puts `X-Signup-Secret` on **every** call this app makes, not only on
registration. It used to be set by the signup call alone; it is now the marker that says
*this request came through the front door*, over the private service binding, rather than off
the public internet. The CMS refuses its anonymous-only auth endpoints (`register`,
`complete-signup`, `forgot-password`, `reset-password`, `verify/*`, `resend-verification`) to
anything that
does not carry it — see [The public CMS origin](../../docs/architecture.md#the-public-cms-origin) and
[The signup secret](../cms/README.md#the-signup-secret) for how to set and rotate it.

That widening is why the header moved into `cmsFetch`. Had it stayed on the signup call, this
app's own `/forgot-password`, `/verify` and `/reset-password` calls would have been
refused by the CMS along with everybody else's. The value has to be identical on both
workers; while it is not, signup answers "Something went wrong on our side" and password
recovery stops working.

### `MCP_GRANT_SIGNING_KEY` — the consent baton, and why this worker alone signs it

This app is where an MCP connection is approved, because it is the only place the member's
session exists: `__Host-payload-token` is bound to `portofoliu.app`, so
`mcp.portofoliu.app` can never see it. `apps/mcp` redirects a member here with a sealed
consent *request*; `/connect` verifies that HMAC, shows what is being asked, and on approval
**signs** a consent *grant* naming the signed-in user, which the browser carries back to
`mcp.portofoliu.app/callback` and which the CMS spends to mint a `pat_` key.

The two legs are not signed the same way, and the difference is the security property:

- The **request** is HMAC-SHA256 under `MCP_CONSENT_REQUEST_SECRET`, held here and on
  `portfolio-mcp`. Symmetric is enough: forging a request produces nothing but a consent
  screen the member must still approve by hand.
- The **grant** is an Ed25519 signature under `MCP_GRANT_SIGNING_KEY`, a private key **only
  this worker holds**. `portfolio-cms` and `portfolio-mcp` hold `MCP_GRANT_PUBLIC_KEY`, the
  public half, and can verify a grant but cannot produce one. That is what makes it true —
  rather than merely hoped — that a compromise of `portfolio-mcp` cannot mint a key for an
  account whose owner approved nothing. This worker is the only one that ever sees the
  member's session, so it is the only one entitled to say a member consented.

**What `/connect` asks and answers.** The screen shows the client's claimed name, the address
the answer goes to, the scope asked, and the signed-in address. It offers three buttons:
allow what was asked, allow reading only when writing was asked, and decline. The loader asks
the CMS `GET /api/api-keys/approval?client=…` for two facts. The first is whether this sign-in
is more than an hour old, in which case the screen asks for the password before an approval.
The second is whether the member already holds a connection of this client, in which case the
screen says that approving replaces it. Approving first asks the CMS for an approval with
`POST /api/api-keys/approval` (the `txn`, and the password when asked). The CMS seals it to
this user, this sign-in and this request, and the grant carries it, so a grant outlives
neither a password change nor a sign-out. A wrong password stays on the page against the
field. Declining seals the `txn` under `MCP_CONSENT_REQUEST_SECRET`, and `apps/mcp` sends the
client `access_denied`. Either answer renders as its own page ("Connection approved" or
"Connection declined") before the browser moves on to the client. A client that hands the
callback to a native app and loads nothing still leaves the member with an answer on screen.

`app/lib/connect.server.ts` is the only module here that touches either value. The signing
function lives at `@portfolio/shared/consent-signing`, imported from nowhere else in the
repo but this file, the tests and `scripts/mcp-grant-keypair.ts`; the package barrel does
not re-export it and `biome.jsonc` bans the import outright under `apps/mcp/src/**`.

While `MCP_CONSENT_REQUEST_SECRET` disagrees with `portfolio-mcp`, `/connect` cannot verify
a request and says "This request cannot be read" — which is also the correct message for a
genuinely forged or lapsed one, so a half-rotated secret and an attack look identical from
the screen. While the keypair is half-rotated, the request still verifies and the member
gets as far as approving, and then the CMS refuses the grant: install the public half on
`portfolio-cms` and `portfolio-mcp` **before** putting the new private half here.

The screen never sees a key. Approving does not mint anything here: the grant travels to
`apps/mcp`, which asks the CMS to mint, and the plaintext key goes straight from the CMS to
`apps/mcp` over a service binding without ever entering a URL or this worker.

### Turnstile

The three actions that cause an email to be sent — `POST /signup`,
`POST /forgot-password` and `POST /verify` (the resend) — carry a Cloudflare Turnstile
challenge. Sign-in deliberately does not: it is already covered by `LOGIN_LIMITER` and by
Payload's per-account `maxLoginAttempts`, and a challenge on every sign-in is friction the
owner pays daily for very little. `/reset-password` does not either: it cannot be reached
without a token this app already put in an HttpOnly cookie, and it sends nothing.

Which routes carry a challenge is **not a per-route decision any more**. `guardPublicForm`
takes it as a required field, so a new anonymous form has to answer the question in the
same breath as its rate limit — see [The anonymous auth surface](#the-anonymous-auth-surface).

Because the challenge is verified before a route inspects its own fields, a submission
this app rejects for any reason — a malformed address, a short password, a CMS outage —
has already spent its Turnstile token. `TurnstileField` therefore resets the widget
whenever a submission completes without navigating away, so the retry carries a fresh
token instead of replaying a burnt one and being told the human check failed.

`components/turnstile.tsx` renders the widget **explicitly**, from a `useEffect`, into a
container React leaves empty, and puts the token in a React-controlled hidden input. The
obvious implementation — the declarative `<div class="cf-turnstile">` plus an auto-loading
script — does not survive SSR here: Turnstile mutates the form during hydration, React
reports "Hydration failed … this tree will be regenerated", regenerates it, and throws
away the very input holding the token. The form then posts an empty token and the user is
told the check failed. `response-field: false` stops Turnstile injecting a second field
with the same name as the controlled one.

The contract between those two halves — the field name the widget writes and the verifier
reads, and the set of action names either may use — is stated **once**, in
`lib/turnstile.ts`. It has no `.server` suffix precisely so the client component can
import it; a `.server.ts` module cannot be, which is why the field name used to be
declared twice, once on each side of the wire.

`lib/turnstile.server.ts` does the verification, and it is the half that matters — a
widget with no backend check is decoration. It posts to `siteverify`, and requires
`success === true`, the action to equal the one the screen declares, and the returned
hostname to be in the allowlist (`TURNSTILE_HOSTNAMES`, defaulting to the `WEB_ORIGIN`
host plus localhost under dev). **Everything fails closed**: no token, an oversized token,
a network error, a non-2xx, a body that is not JSON, or an unset `TURNSTILE_SECRET` all
refuse the submission. With the secret unset the screen says so plainly rather than
quietly letting bots through.

### The production widget

The live widget keeps its original sitekey (mode `managed`, `clearance_level:
no_clearance`). For the rename (ADR-005) the existing widget was renamed from `patrimoniu` to
`portofoliu` and its domain allowlist set to `portofoliu.app` only — updating in place
keeps the sitekey and secret unchanged. Its `clearance_level` is **`no_clearance`**, and
that is a constraint rather than a default: with clearance enabled Cloudflare sets a
`cf_clearance` cookie on the zone, which would falsify both the Turnstile sentence and the
"exactly two cookies" claim in `docs/legal-copy.md`. Anyone tempted to raise it in the
dashboard has to rewrite the privacy notice in the same change. Localhost is deliberately
absent from the domain list — local dev uses Cloudflare's published testing keys instead,
so a development mistake can never be solved by the production widget.

**To check the allowlist after a domain change**, compare error codes rather than tokens. A
real `managed` widget cannot be solved by an automated browser — it neither issues a token
nor raises an error, it just stalls — so "no token in headless Chromium" proves nothing.
But a hostname *outside* the allowlist fires `error-callback` with **`110200`** within a
second, and an allowlisted one fires nothing. Render the production sitekey on both and
compare. Cloudflare's public demo page is not a valid control: it uses the always-pass
testing key.

The one relaxation: a result carrying `metadata.result_with_testing_key` skips the action
and hostname checks, because Cloudflare's testing keys return `hostname: "example.com"`
and no action at all. It is guarded by `import.meta.env.DEV`, which is statically false in
the built bundle, so the branch does not exist in the deployed worker.

## The anonymous auth surface

Five routes here can be reached without a session, three of them cause an email to be sent
and two check a credential, and all five are one `curl` loop away from being someone
else's problem. The guards sit in `app/lib/guard.server.ts`.

### One door, not five

Every one of those actions opens with `guardPublicForm(env, request, …)`, which is the
only thing in this app that hands a route the `FormData` of an anonymous POST:

```ts
const guard = await guardPublicForm(env, request, {
  action: 'resend-verification',
  limiter: env.RECOVERY_LIMITER,
  challenge: true,
})
if (!guard.ok) {
  return data({ error: guard.error }, { status: guard.status })
}
```

It runs the origin check, then the rate limit, then reads the body, then the Turnstile
verification — and the one `action` name keys both the limiter bucket and the challenge,
so the two cannot drift apart. `challenge` has **no default**: a route must say `true` or
`false`, and the type only accepts `true` for an action `TurnstileAction` knows about.

This shape exists because the previous one was opt-in and had already failed. Turnstile
was added to `/signup` and `/forgot-password` and the union in `lib/turnstile.ts` was
written to match, which made it look like a list of every screen that needed one. It was
a list of the screens that had remembered. `POST /verify` — an anonymous form that reaches
`payload.sendEmail`, and so the cheapest way to burn the Cloudflare email quota — sat
outside it with only a rate limit for a guard. A route that now skips the guard does not
quietly lose its challenge; it loses its CSRF check and its rate limit too, and reads as
obviously wrong.

Route middleware cannot do this job: the Turnstile token arrives in the request body, and
middleware that consumed the body would leave the action nothing to parse.

### Rate limiting

Every anonymous auth action consults a Workers rate-limiting binding, keyed on
`CF-Connecting-IP`, before it does anything expensive:

| Action                       | Binding            | Budget       |
| ---------------------------- | ------------------ | ------------ |
| `POST /signup`               | `SIGNUP_LIMITER`   | 2 per minute |
| `POST /signup` (all callers) | `SIGNUP_ALL_LIMITER` | 10 per minute, key `signup:all` |
| `POST /forgot-password`      | `RECOVERY_LIMITER` | 3 per minute |
| `POST /verify` (resend)      | `RECOVERY_LIMITER` | 3 per minute |
| `POST /verify/complete`      | `RECOVERY_LIMITER` | 3 per minute |
| `POST /reset-password`       | `RECOVERY_LIMITER` | 3 per minute |
| `POST /login`                | `LOGIN_LIMITER`    | 8 per minute |

The buckets are keyed by action name, not by binding, so the four sharing
`RECOVERY_LIMITER` each get their own count rather than competing for one.
`SIGNUP_ALL_LIMITER` is the exception: one key for every caller, so a signup flood from many
addresses stops at ten a minute. `guardPublicForm` takes it as `everyone` and checks it after
Turnstile, so only requests that passed the bot check count and a flood cannot lock real people
out. The CMS adds a 10-minute cooldown per address on top.

**The windows are a minute because a minute is the longest the platform offers.** The
binding's `period` accepts `10` or `60` seconds and nothing else — `wrangler`'s own config
schema enumerates exactly those two values — so the "5 per hour" this was specified as
cannot be expressed with it. What is shipped is a per-minute ceiling, which is what stops a
loop, and is deliberately *not* described anywhere as an hourly cap. The limiter is also
per-Cloudflare-location and eventually consistent by design, so treat the numbers as a
ceiling on sustained abuse rather than an exact accounting.

The gap that leaves — a patient attacker pacing themselves under the per-minute ceiling —
**is not closed anywhere, and cannot be on the current plan.** WAF rate-limiting rules are
the usual answer, but their counting period is plan-gated: Free offers one rule at a
10-second period and nothing longer, Pro reaches one minute, Business ten. An hour needs
Enterprise. `portofoliu.app` is on the Free plan, so a WAF rule could not express a longer
window than the binding already does, and buying one is the only thing that would change
that. Recorded as an accepted residual risk rather than a queued follow-up. The root
`README.md` states the same conclusion; if you change one, change both.

A refused request answers `429` with a plain sentence and never says which limit it hit.

### Origin checks

`/login` and `/reset-password` both answer with `Set-Cookie`, which is exactly what a
cross-site POST wants: session fixation on the way in, an unwanted session on the way out.
Two layers refuse one.

React Router 8 already checks this itself. `throwIfPotentialCSRFAttack`
(`react-router/dist/*/lib/actions.js`) runs before any action, on both the document and
the single-fetch path, and answers a bare `400 Bad Request` when an `Origin` header is
present and its host is not this app's. That is the layer a real browser hits, because
browsers always send `Origin` on a cross-origin form post.

`assertSameOrigin` in `guard.server.ts` adds the dimension that check does not look at:
**`Sec-Fetch-Site`**. A request declaring `cross-site` — or `same-site`, i.e. another
host under `portofoliu.app`, which is where the CMS lives — is refused with `403`
whether or not it carries an `Origin`. Verified against production (on `patrimoniu.app`, 2026): `Sec-Fetch-Site:
cross-site` with no `Origin` gets `403` from this guard, where the framework check passes
it through. `Origin` is checked here too, so the rule is stated in one place rather than
inferred from the framework's defaults.

Requests carrying neither header are allowed through. That is `curl`, not a browser, and a
browser is the only thing that can be tricked into a cross-site form post; refusing them
would break the e2e suite and every legitimate scripted call without closing anything.

### The reset token never sits in an address bar twice

The emailed link is still `…/reset-password?token=…`; there is nowhere else to put a token
that survives an email client. What changed is that the **loader consumes it on arrival**:
it moves the token into a short-lived `__Host-reset-token` cookie (HttpOnly, Secure,
15 minutes) and redirects to a bare `/reset-password`. The form posts no token at all; the
action reads the cookie and clears it on the way out.

That token is a one-hour full-account-takeover primitive, and Workers Logs ingest request
URLs. Before this, every navigation, reload and back-button press on that page re-logged
it. Now it reaches a logged URL exactly once, on the first GET — stated plainly because it
cannot be reduced to zero without a JavaScript-only fragment hand-off, which would make
account recovery depend on JavaScript. Workers Logs keep no record per request
(`observability.logs.invocation_logs` is off) and redact query strings, so not even that one is stored. `/verify` is handled the
same way: the loader consumes `?token=` and redirects to a token-free URL, which also means
a reload or a back-button press no longer burns a fresh token.

## Development

```bash
pnpm dev        # vite dev server with HMR
pnpm build      # react-router build
pnpm preview    # build, then serve the worker locally
pnpm types      # wrangler types + react-router typegen
pnpm typecheck  # tsc -b
pnpm test:e2e   # playwright, against a local dev server (see Testing)
```

Route types (`./+types/*`) and `worker-configuration.d.ts` are generated; run
`pnpm run types` after changing routes or `wrangler.jsonc`. `typecheck` no longer
regenerates them itself — CI runs `types` as its own step so drift is caught rather than
silently papered over.

## Deploying

```bash
pnpm run deploy   # react-router build && wrangler deploy
```

Deploy `apps/cms` first — this worker's service binding targets it.

## Testing

### The vitest suite

`test/` holds plain vitest specs (`pnpm --filter web test`, and part of the root
`pnpm test`), configured exactly like the CMS's: node environment, `test/**/*.test.ts`.
It exists for the pure modules under `app/lib` where a browser adds nothing —
`lexical-text.ts` is the first, because the plain-vs-formatted rule decides whether a
member's paragraphs survive a save, and that is worth pinning at the unit level rather
than inferring from a rendered page. `event-fields.ts` and `settings-fields.ts` joined it
in Phase 3: the subject rule, the `holding:12` / `research:7` encoding, the threshold
guards and the password checks are all decisions with no pixels in them.

The directory sits inside `tsconfig.cloudflare.json` rather than a project of its own: a
separate composite project importing across the boundary would need a project reference,
and a reference needs declaration output that the repo-wide `noEmit` will not produce.
The tests are node-only, so the worker lib set is a superset of what they need.

### The Playwright suite

`e2e/` holds a Playwright suite covering the paths a unit test cannot reach: the login
redirect, the four views, an upload round trip, and the two cross-page invariants that
have already broken once (the holdings total against the dashboard's net worth, and a
group's subtotals against its total).

```bash
pnpm --filter web test:e2e            # or: pnpm run test:e2e from the root
pnpm --filter web test:e2e -- --ui    # pick and re-run individual specs
pnpm --filter web test:e2e:report     # last HTML report
```

Three things about how it is wired:

- **It always drives a local `vite dev` server**, launched by `playwright.config.ts` on
  port 5199 and reused if one is already listening there. It is never pointed at the
  deployed site: `/dev-login` only exists under `import.meta.env.DEV`, and the suite
  creates and erases accounts, which production data should not absorb.
- **The data behind it is whatever `CMS_DEV_URL` names**, read exactly as `pnpm dev` does,
  and it must be a local CMS: the suite creates and deletes tenants, and
  `account-deletion.spec.ts` erases one on purpose. The `e2e` job in
  `.github/workflows/ci.yml` builds one from nothing on every pull request and is the
  shortest statement of what the suite needs. Assertions stay about *shapes and relationships* — a total equalling
  another total, percentages closing on 100, a count matching its footnote — never literal
  euro amounts, which move with every price run.
- **Everything it writes goes into a scratch tenant.** A spec that writes creates its own
  member with `createTenant` and erases it in `afterAll`. No spec writes the owner's seeded
  accounts, holdings, research or events, and price rows use a symbol unique to the run, so
  files can run on more than one worker. Each worker signs its tenants in from its own
  `CF-Connecting-IP`, because `/login` allows 8 sign-ins a minute per address. Run the suite
  twice back to back; the second run must be as green as the first.

### The two suites added in Phase 5

`tenancy.spec.ts` is the one that guards the thing nothing else guards. It creates **two
member tenants** through the CMS as the owner, signs in as each, furnishes both with an
account, a tag, a research note, a holding, a calendar entry and an uploaded document, and
then asserts the isolation matrix: a list request never returns or even *mentions* the
other tenant at `depth=2` (it greps the raw response body for the other tenant's marker
and address); reading another tenant's document by id is a 404; update and delete change
nothing and the row survives; a forged `owner` is discarded on create **and** on update;
a reference to another tenant's tag is refused at write time by `filterOptions`; and the
other tenant's artifact file is refused while the owner's own is served. Everything it
creates, it removes in `afterAll`, holdings before accounts.

It found one real leak while being written. `Accounts.blockDeleteWhileReferenced` — the
hook that used to refuse deleting an account that still had holdings — counted them through
the local API, whose `overrideAccess` defaults to **true**, so a stranger deleting somebody
else's account got `400 This account still has 1 holding(s)` — a 400 that confirms the row
exists and has holdings — instead of a 404. Fixing it meant pinning `overrideAccess: false`;
the hook itself is gone now that a holding's account is optional and deleting an account
simply releases its positions to held directly, which removes the disclosure surface
altogether.

`turnstile.spec.ts` pins the properties the privacy notice depends on, over all three
challenged screens (`/signup`, `/forgot-password`, `/verify`): the widget renders, issues
a token, and **sets no cookie**; Cloudflare is the only other host any of them talks to; a
submission with no token is refused with a fail-closed status and no redirect to the
confirmation screen; and a submission that solved the challenge is accepted. That last one
runs against `/forgot-password` and `/verify` only, never `/signup` — both of those are
silent and create nothing for an address that does not exist, whereas a signup submission
creates a user row. (It did, once, during development; the row was deleted.)

Both suites talk to whatever `CMS_DEV_URL` names. Point it at a local `next dev` CMS
rather than the deployed one before running them: they write, and the tenancy suite in
particular creates and deletes user accounts.

`editing.spec.ts` covers the in-app write paths, and it cannot use the saved session: that
one belongs to the owner, whose real ledger must not absorb test rows. It creates a scratch
member through the CMS as the owner, opens its **own** browser context with no stored
state, and signs in through `/login` — once for the whole file, in `beforeAll`, because
`LOGIN_LIMITER` allows eight attempts a minute and a per-test sign-in would spend them.
`tenantPage` in `e2e/support/tenants.ts` is that helper; `destroyTenant` sweeps the rows
afterwards, holdings before accounts.

`research-authoring.spec.ts` uses the same scratch-tenant pattern for the research forms,
and it is the only spec that builds a Lexical document by hand: it creates a note whose
bull case carries a bold run, through the tenant's own API context, to prove that the
editor shows such a section read-only and still saves everything around it.

`policy.spec.ts` follows it for the methodology document: it proves that provisioning seeds a
current document, that deleting it exposes the empty state, that the skeleton button writes a
readable current policy, that the textarea preserves `##` headings across a save, that saving a
second document as current archives the first, and that history and compare render — plus a
tenancy case, because the versions endpoint is a second read path onto the same rows: a
second scratch tenant gets a 404 on the document and no rows at all from
`/api/policies/versions`. `tenancy.spec.ts` sweeps the same endpoint for every versioned
collection — `holdings`, `research`, `policies` — the way it already sweeps the base ones,
because `readVersions` is a separate access function from `read` and forgetting it on a new
collection is silent.

`calendar-events.spec.ts` and `settings.spec.ts` follow the same pattern for Phase 3.
The calendar spec works in a fixed future month so no seeded row can collide with it, and
walks the whole life of one event: opened from a day cell, refused without a subject,
saved once linked, marked done, deleted. `settings.spec.ts` ends by changing the tenant's
password, so its two sign-ins — the `beforeAll` one and the one that proves the new
password works — are both inside `LOGIN_LIMITER`'s eight a minute. It is deliberately the
last thing that file does: after it, the context holds no session at all.

Credentials never appear in a spec. `e2e/support/global-setup.ts` hits `/dev-login` once,
saves the session to `e2e/.auth/session.local` (ignored by the repo's `*.local` rule), and
every test replays that cookie — including the CMS cleanup calls, which run as the same
user the browser is.

### Enabling it in CI

The `e2e` job in `.github/workflows/ci.yml` needs the same three values `.dev.vars`
carries, which it writes into `apps/web/.dev.vars` at runtime. Add them as **repository
secrets** (Settings → Secrets and variables → Actions):

| Secret               | Value                                                          |
| -------------------- | -------------------------------------------------------------- |
| `CMS_URL`            | the CMS origin, no trailing slash (`https://cms.portofoliu.app`) |
| `DEV_LOGIN_EMAIL`    | the CMS owner account the suite signs in as                    |
| `DEV_LOGIN_PASSWORD` | that account's password                                        |

Until all three are set the job logs `::warning::e2e skipped — no CMS credentials` and
passes, so the workflow is green either way and enabling it is a one-time settings change
rather than a code change.

## The dashboard's data path

`app/lib/portfolio.server.ts` is the only place the net-worth page talks to the CMS. It
reads with the **signed-in user's own token** — `tokenFromCookie(request)` replayed as a
`Cookie: payload-token=…` header — rather than an API key, so Payload's access rules
apply to the browser session exactly as they would in the admin. The CMS cookie name
differs from the session cookie this app sets (`__Host-payload-token`), and it is
repeated as a local constant here because `cms.server.ts` keeps it private.

`computePortfolio` reads the signed-in account's settings row (`GET /api/user-settings/mine`),
its holdings, accounts and snapshots in one round of
parallel requests, then prices and FX in a second (both need `baseCurrency` and
the symbol list), and hands the rows to `computeNetWorth` from `@portfolio/shared` — the
same pure module the prices worker runs, so the page and the stored snapshot can never
disagree about what a holding is worth. Holdings are fetched **including closed ones**
and the exclusion is left to that module, which owns the rule.

Two deliberate choices in `routes/dashboard.tsx`:

- Every number and date is formatted **in the loader**, on the server, and sent as a
  string. Formatting in the component would run again during hydration against a
  different clock and locale, and React would report a mismatch on a page whose entire
  point is stable figures.
- A holding that cannot be valued is rendered as a row with its reason, never dropped.
  Silently omitting it would make the weights add up and the total look complete when it
  is not.
- Net worth stands alone under the heading, in whole units (`Money` with `whole` and
  `display`). Gross assets and owed show beside Day and Positions only when something is owed.
- The headline figure is `netWorth` — gross assets less liabilities — but the **Weight**
  column and the donut divide by `grossAssets`, so the slices are what the account owns and
  they still sum to 100%. A `liability` holding is in the ledger with its positive balance
  and reads `owed` in place of a weight; it is not a slice of a pie of assets, and the
  caption under the donut says what was subtracted. `kind: liability` and the refusal of
  negative amounts are the CMS's rules — `apps/cms/README.md` § *What is owed is a holding*.
- The price cell shows the day the quote traded. The stale flag in the name cell is dated by
  `lastConfirmedAt` (`app/lib/last-confirmed.ts`); the rule is in
  [Staleness thresholds](../../docs/operations.md#staleness-thresholds). Below the `sm`
  breakpoint the flag shows only the day, so it fits a narrow name cell. Its title keeps
  the full stamp.

`refreshPrices` posts to the prices worker through `env.PRICES.fetch`. Under `vite dev`
there is no second worker in the session for the service binding to reach, so the dev
branch uses a plain `fetch` to the same public URL with the same token; `import.meta.env
.DEV` is statically false in the built bundle, so that branch is not shipped.

## Notes

- **`pnpm run types` picks up `.dev.vars`.** With that file present, `wrangler types`
  writes the local variable names (and a hash of their values) into
  `worker-configuration.d.ts` — a file CI regenerates and diffs, and which must therefore
  describe only what `wrangler.jsonc` declares. Move `.dev.vars` aside while running it,
  or check the diff before committing. Local-only variables are declared by hand in
  `app/env.d.ts` instead, which is why `CMS_DEV_URL`, `DEV_FAKE_USER` and `REFRESH_TOKEN`
  live there as optional fields.
- `tsconfig.cloudflare.json` pins `module: ES2022` rather than inheriting the base's
  `ESNext`, matching what the Cloudflare Vite plugin emits.
- `workers/app.ts` casts the `virtual:react-router/server-build` import; the comment
  there explains why (`exactOptionalPropertyTypes` vs React Router's generated module
  declaration). It also memoises the request handler in production — handing
  `createRequestHandler` a build *function* makes it re-derive the whole route tree on
  every request — while keeping the function form under dev so HMR still works.
- `isbot` looks unused but is **not** removable: this app has no custom `entry.server`,
  so React Router injects its own default (`@react-router/dev/config/defaults/
  entry.server.web.tsx`), which imports `isbot`. Dropping it makes `react-router
  typegen` reinstall it on the next run.

## Research views

`routes/research.tsx` reads every note in one request (`?depth=1&limit=100`) and does the
filtering, searching and sorting **in the loader**, from the URL search params
(`status`, `tag`, `q`, `sort`). The whole state of the page is therefore in its address:
a filtered ledger can be bookmarked and shared, the back button works, and the filter
form is a plain `GET` form that needs no JavaScript. Prices for the Price and
margin-of-safety columns are fetched once for all **quote symbols**
(`where[symbol][in][]=…`, newest first, first hit per symbol wins) rather than once per
row. The lookup key is `research.quoteSymbol`, never `ticker`: `ticker` is how you refer
to the company, `quoteSymbol` is what the price worker fetches, and a note that leaves it
empty simply shows a dash whose tooltip says so — a note that *does* carry a symbol the
feed has not answered for yet gets a different one naming the symbol, because those two
dashes ask for opposite actions. The cell shows the day the quote traded. Staleness is
decided in the loader with `ageInMinutes` against `prices.checkedAt` and puts the same
`StaleFlag` the holdings ledger uses in the name cell (see
[Staleness thresholds](../../docs/operations.md#staleness-thresholds)). The Price column is
not sortable —
raw prices in mixed currencies do not order meaningfully; `margin` is the sort that
answers "how far from my number is it". Below `sm` the table hides four columns and their
sort links, so the filter form carries a `sort` select there. It submits on change when
JavaScript runs, and with Apply when it does not. From `sm` the select is hidden but still
submits, so the column headers and the form agree.

Margin of safety is only computed when the latest price and the recorded value per share
are quoted in the **same currency**. Comparing across currencies without an FX rate would
produce a confident, wrong number; the column shows a dash instead and the detail page
says why.

Which value that margin is measured against is an account preference,
`user-settings.ledgerUpsideBasis` (`point` | `ev`). On `point` it is
`intrinsicValue.valuePerShare`. On `ev` it is the probability-weighted value of the note's
scenarios, and a note carrying no valued scenarios falls back to the point estimate rather
than dropping out of the column — so the two settings always rank the same set of notes,
they just rank them by a different number. The header stays "Margin of safety" in both
cases; the cell grows a quiet `EV` suffix and a tooltip on the rows where the basis
actually changed the figure, because a column that silently means two things is worse than
one that says which it means.

All of the scenario arithmetic is in `app/lib/research-scenarios.ts`, a pure module, for
the same reason `marginFor` lives in `research-list.ts`: derived numbers are computed
web-side from the stored facts, never stored. The expected value is **normalised by the
actual probability sum** — `Σ(value×p)/Σp`, not `Σ(value×p)` — so a distribution summing to
80 or 115 still yields a real value per share instead of a number silently scaled by the
member's arithmetic slip. The detail page then says the sum was not 100 (tolerance half a
point) rather than hiding the figure. Rows with no `valuePerShare` are excluded from the
weighting, from the sum that normalises it, and from the extremes — an unwritten scenario
is not a zero-value one. Downside-at-bear is the move from the live price to the
lowest-valued scenario, and the up/down ratio is `(highest − price) / (price − lowest)`,
both `null` without a price. The ratio is a number only while the price sits *between* the
extremes: at or under the bear case it reads "all upside" (the denominator would be zero or
negative), and above the bull case it reads "all downside" rather than printing the negative
figure the formula yields — a single valued scenario the price has passed would otherwise
always print `-1.00×`, which looks like a measurement.

Both the scenario values and the point estimate are denominated in
`intrinsicValue.currency`; `researchBody` therefore writes that currency whenever *either*
carries a value. Nulling it on a blank point estimate would leave a fully written
distribution with no unit, and every currency-matched comparison — the ledger margin, the
downside, the ratio — would silently fall to a dash.

`components/scenario-ui.tsx` holds both halves of the screen work — the read-only panel on
the detail page and the editor on the form — because they are one feature and splitting
them along the read/write line would have put two halves of the same vocabulary in two
files that are already at the line limit. The editor is the app's first dynamic row
editor: a `useState` list of row seeds posting flat indexed fields
(`scenarios.N.valuePerShare`), parsed back by `scenarioRowsOf` in the same module as the
math. Flat indexed names rather than JSON in a hidden input keeps the form working the way
every other form here does — a plain `POST`, no client state to lose — and keeps the parse
testable without a DOM. Fully empty rows are dropped on the way in, and a note whose rows
are all removed writes an empty array, which is how the array gets cleared at all.

Dropping empty rows means the form's row index and the array index the CMS validates are
not the same number, so each seed carries the `errorPrefix` it will be judged under
(`scenarios.N`, counted over the written rows only) and the row renders
`errors['scenarios.N.probabilityPct']` against that. Without it a per-row rejection would
be invisible: `payloadErrors` returns `message: null` as soon as it has any field errors,
so `FormNotice` renders nothing and an unrendered field error is a save that fails in
silence. The Probability % input also carries `max={100}` to match the CMS bound, so the
browser refuses the out-of-range value before the round trip.

### The valuation timeline

The detail page draws a "Valuation timeline" section under Scenarios: how the note's own
number has moved, plotted against what the market was doing while it moved. Nothing about
it is stored. `lib/research-revisions.ts` is a pure module that takes the note's Payload
versions oldest-first and reduces them to a revision series — each version's effective
valuation is `intrinsicValue.valuePerShare`, falling back to the expected value of its
scenarios where there is no point estimate, and a version whose value matches the previous
one is not a revision at all. Consecutive equal values collapse, which is what keeps a
week of prose edits from drawing a flat line of fake revisions, and it is also what stops
a `revisionReason` written during one of those edits from being attached to the last real
move. `lib/research-revisions.server.ts` does the two reads — the versions list on the
`policies` idiom (tenant-scoped by `where[version.owner][equals]`), and the price series —
and composes them; the route only asks for the shape it renders.

The price series is downsampled to **one point per UTC day**, the last row of each day.
`prices` is never pruned and a busy symbol has many rows per day; drawing them all would
be a denser line saying the same thing and a payload the loader has no reason to carry.
The window runs from 30 days before the first revision to now, capped at 365 days back —
enough context to see the move a revision followed, bounded so an old note does not fetch
its whole history.

**Both reads are paged, and the price read is paged newest-first.** `prices` gains a row per
symbol per refresh — the cron runs every fifteen minutes — so a year-wide window holds
thousands of rows and one ascending page would have returned the *oldest* few days of it and
silently dropped the rest: the chart's price line would stop in the first few percent of the
x-axis, and worse, both ends of every `priceDirection` lookup would land past the end of the
array and read the same stale price, so the anchoring streak could never form. The versions
read pages the same way for the same class of reason — every write to a note makes a version,
not just a valuation edit, so a busy note outruns a single page. Where a paging cap does bite,
the section says so (`TRUNCATED`, and the count reads "N recent revisions"): a history that
begins mid-life is only honest if it admits it, and the "has not moved yet" line would
otherwise be a flat contradiction of the record.

**A price series in another currency is dropped, not plotted.** `priceSeriesFor` keeps the
series only when every row's `currency` equals the note's `intrinsicValue.currency` — the
same comparability test `shapeResearchDetail` applies before it will compare a price to a
valuation. A note valued in EUR against a USD-quoting symbol, or a London symbol quoting in
pence, would otherwise put two units on one shared y-scale, flatten the step line against a
number a hundred times its size, and label every tooltip with the wrong code. It would also
feed the detector direction that comes partly from the exchange rate, so the flag could fire
on a valuation that never followed the quote. Dropping the series leaves the revision list
rendering alone, which is the same state as a note with no `quoteSymbol`.

`StepLine` in `components/charts.tsx` is the same hand-rolled SVG as `Sparkline`: a viewBox,
two path strings, `var(--color-*)` tokens, no chart library. The price is an ordinary line
in the faint ink; the valuation is a **step** line in the accent, because an intrinsic value
does not drift between revisions — it is one number until somebody changes it, and drawing
it as a slope would claim a continuity that never happened. Both share one y-scale, since
the whole question is how far apart they are. Each revision gets a small circle whose SVG
`<title>` reads `date — value (reason)`; native tooltips, no JS tooltip machinery, and it
degrades to nothing worse than no tooltip.

Below the chart the revisions are listed newest-first — date, value, an `EV` marker where
the figure came from the scenarios rather than a point estimate, and the reason. A revision
saved with the box left empty renders **"No reason given"**, faint, permanently, in the
note's own history. That is the entire enforcement mechanism: there is no modal, no
confirm-and-resubmit, nothing that can be dismissed. With two or more revisions but no price
series (no `quoteSymbol`, or no quotes yet) the list renders alone rather than faking a
chart; with fewer than two revisions the section is one quiet line saying the valuation has
not moved yet.

**The anchoring flag.** `anchoringStreak` compares, for each revision, the direction the
valuation moved with the direction the price moved over the 30 days before it (nearest
earlier day at both ends of the daily series). Counting back from the most recent revision,
consecutive matches make a streak; an opposite move, a flat price, a flat revision or a gap
in the price data all break it. So does a change of **basis** — a revision that switched
between the point estimate and the scenario expected value records a change in how the note
is valued, not in what it is worth, and counting it would let clearing the point-estimate box
extend a streak nobody's judgement made. When the streak reaches `user-settings.anchoringStreakThreshold`
(default 3) and `anchoringFlagEnabled` is on, the section carries one quiet line: the
valuation has been tracking the price for its last N revisions, review the reasons. It is
a prompt to reread your own writing, not a verdict — so it names no revision, blocks
nothing, and hides nothing. Dismissal is the settings toggle and nothing else: a
per-note dismissal would turn the one observation the feature exists to make into a
checkbox to be cleared, and the flag would stop meaning anything within a month.

**The revision note input is never prefilled.** It sits in the valuation section of the edit
form and always renders blank on load, because `researchDraft` deliberately does not carry
`revisionReason` — a prefilled box invites Save-without-reading, and the reason would then
describe the wrong change. A rejected save does bring back what was typed, through
`draftOf(form)`, so nothing is lost to a validation error.

`components/richtext.tsx` is a small renderer for the Lexical JSON that Payload stores.
It covers paragraph, heading (h1/h2 → `h2`, everything deeper → `h3`), the seven text
marks Lexical packs into its `format` bitfield, line breaks, ordered and unordered lists,
quotes, horizontal rules and links; any node type it does not know renders its children,
so a new editor feature degrades to its text instead of vanishing. Link URLs are checked
against an http/https/mailto allowlist, which is what stops a `javascript:` href from
surviving a round trip through the CMS.

Uploads on the detail page post `multipart/form-data` to the route's own action, which
rebuilds the body as Payload's REST upload shape — the binary under `file`, every other
field as JSON under `_payload` (see `addDataAndFileToRequest` in the `payload` package) —
and forwards it with the caller's token. The research id is set there, not in the form,
so a document cannot be filed against a note the user did not open.

`routes/artifacts.$id.file.ts` is a resource route, so no parent loader runs and it does
its own auth, through the shared `cmsReader`: **no session cookie means a redirect to
`/login`**, and one undifferentiated 404 answers a missing id, a bad id and a file the CMS
refuses, so the route never confirms which artifacts exist. (Before the shared reader
landed this route answered 404 for the anonymous case too — `e2e/artifacts.spec.ts` pins
the behaviour that is actually shipped.) Uploaded documents are private, so the proxy
streams the body through with `no-store`, `nosniff` and a sandbox CSP rather than handing
out an R2 URL.

## Editing in the app

Members edit their own ledger here rather than in the CMS. Every mutation is a React Router
`action` that goes through `cmsReader(env, request).fetch('/api/…')` — the browser never
talks to the CMS, and the member's own session is what authorises the write, so Payload's
tenancy access rules are the enforcement and this app adds none of its own.

Create and edit are **routes, not modals** (`/x/new`, `/x/:id/edit`), rendered inside the
authed shell. Quick toggles — archive, close, reopen — stay as single-button forms on the
page they belong to.

`lib/row.server.ts` holds the two guards every `:id` route opens with. `requireRowId` refuses
anything that is not a positive integer before it can be pasted into a CMS path, and
`requireRow` turns the `null` that `cmsReader.readMaybe` returns on a 404 into the same
refusal. Both answer one undifferentiated `Not found`, which is what keeps a malformed id, a
deleted row and **another tenant's row** indistinguishable from outside — the CMS answers 404
for the last of those, and this layer must not widen that into a tell.

### The form primitives

`components/form.tsx` holds every control: `TextField`, `SelectField`, `TextareaField`,
`NumberField`, `DateField`, `CheckboxField`, `MoneyField`, plus `Disclosure` and
`SubmitRow`. The option *data* — `SelectOption`, `SelectGroup`, `optionsFrom`,
`CURRENCY_OPTIONS` — lives one door down in `lib/select-options.ts`, so a server module can
shape a select's contents without importing a component module. `SelectField` takes flat
`options` and optional `groups`, which is how the calendar's "Link to" select offers
Holdings and Research notes as two `<optgroup>`s from one field. They all take `{ label, name, error?, hint?, defaultValue?, required? }`, use
the `id`/`htmlFor` association `Field` established (the hint is an `aria-describedby`
target, never part of the accessible name), and are built on the one `CONTROL_CLASS` that
used to be a private string inside `research-ui.tsx`.

`MoneyField` renders an amount and a currency as **one** labelled control with one error
slot, because that is what they are: the CMS refuses an amount without a currency, and
splitting them into two fields would report that as two unrelated problems. Its inputs are
named `<group>.amount` and `<group>.currency`, which is exactly the path Payload uses in
its error bodies, so a group error lands on the right control with no translation table.

`components/ui.tsx` keeps `FormNotice` (the top-of-form line for a refusal that is nobody
field's fault, such as a quota) and `SavedNotice` (the line a redirect leaves behind).

### Payload errors, mapped once

`lib/payload-errors.ts` is the only place that reads a Payload 400 body. It parses
`{ errors: [{ message, data: { errors: [{ path, message }] } }] }` into a
`Record<field, message>` plus a top-level fallback, and it **drops** Payload's own
"The following field is invalid: …" summary whenever it has field-level detail — that
sentence names the field twice and reads like a stack trace. `lib/ledger-write.server.ts`
wraps every write in it, so a route's action is three lines and can never render a raw CMS
message. `draftOf(form)` snapshots what the user typed; the route hands it back to the form
as `defaultValue`s so a refusal never costs somebody their input.

Both `FieldErrors` and `Draft` are `Partial<Record<string, string>>` on purpose. Indexing a
plain `Record` types the miss as `string`, and every `?? ''` guard would be flagged as a
condition that cannot fail.

### The valuation branch

`/holdings/new` renders **both** valuation branches and hides the inactive one with the
`hidden` attribute once React has hydrated. Before hydration — and with JavaScript off —
both are in the document and the server's rules decide, which is why nothing inside a
branch is marked `required`: a `required` control inside a `display: none` wrapper makes
Chrome refuse to submit and refuse to say why, because it cannot focus what it must
report. The default branch derives from the kind (stock, ETF, fund, crypto, gold are
priced by feed; cash, property, bonds and the rest are valued by hand) and changing the
kind moves the radio with it; the radio always overrules.

`holdingBody` in `lib/ledger-fields.ts` nulls the *other* branch's fields on every write,
so switching a holding from a feed to a hand-written figure actually clears the symbol
rather than leaving one behind for the CMS's coherence check to trip over. The two
branches also carry **differently named** quantity inputs (`feedQuantity`,
`manualQuantity`) — with both rendered, one shared name would post the hidden branch's
value.

A manual value is stamped with `manualValue.asOf` when the amount changes, and keeps the
stored stamp when it does not. Without it every hand-valued position would show up as an
"undated manual value" the moment it was created, which is a warning about neglect, not
about a figure entered thirty seconds ago.

### Saying what happened

Every successful mutation **redirects**; no action result is ever rendered. The redirect
carries `?saved=<what>&id=<row>` and the destination loader turns that into one line of
specific copy — "Added Vanguard FTSE All-World. Price on its way." — by looking the row up
in the data it was already loading. The row id travels rather than its name so the ledger's
contents stay out of the address bar and out of browser history.

Saving a price-feed holding also fires `refreshPrices(env)`, the same call the dashboard's
button makes, so the position carries a value on the very next screen instead of sitting
unvalued until the next cron run.

### Deleting an account releases its holdings

A holding's account is optional: `account: null` *is* "held directly", the representation
for a flat or gold in a safe, and there is no sentinel account row anywhere. So deleting an
account no longer destroys anything — `holdings.account_id` is `ON DELETE SET NULL` and the
positions come out the other side held directly. The edit page always offers **Delete**, and
the copy states the count it will release. Delete sits behind a `<details>` that reveals a
second submit — a two-step with no `confirm()` dialog, which works with JavaScript off and
does not steal focus. Archive remains the choice when the account itself is worth keeping —
and the two differ in what becomes of the money: deleting keeps the positions open and hands
them to held directly, while archiving **closes** every open holding in the account, stamping
each with the archive instant so it leaves the current total. That is a CMS rule
(`hooks/accountArchive.ts`), not a screen's rule, so it applies to the same act driven from
the MCP server, and the reasoning behind it is in
[`apps/cms/README.md`](../cms/README.md#archiving-an-account-closes-the-positions-in-it).
Unarchiving reopens nothing; the checkbox hint says so. The holdings screen still draws its
own "Archived accounts" section, which the rule and its backfill together leave permanently
empty — removing it is UI work for its own change.
Positions have no hard delete at all: closed is the ledger-honest state, and a closed
position keeps its history while dropping out of net worth.

The picker in the holding form pins **Held directly** (an empty value) above the tenant's
accounts, and `accountFor` in `lib/ledger-fields.ts` picks the default: real estate and gold
start held directly, everything else starts in the first account — or held directly when the
tenant has none, which is what lets a brand-new ledger add its first position without
inventing an account first. `lib/holdings-data.ts` groups the account-less holdings under a
"Held directly" bucket and sorts it after the real accounts regardless of subtotal.

**A liability is subtracted by every group it touches, and the page total is net worth.**
`groupBy` keeps two figures per bucket rather than one: `gross`, the asset side, and `owed`,
the positive balances of the `liability` rows in it. `subtotal` is `gross - owed`, so a loan
sitting in a bank account reduces that account's subtotal — which is what "what is this
account worth" means — and the page total, `breakdown.netWorth`, is once again literally the
sum of the group subtotals plus `archivedTotal`. That identity is the invariant
`e2e/holdings.spec.ts` asserts, and it is the one that broke when net worth first learned
about debt: a kind-blind `sum + row.value` made a mortgage *raise* the total of the account
it sat in.

Two presentation rules keep this reading the same as the dashboard's. A group holding
**nothing but** debt — the Liability bucket in category mode, or an account that holds only
a loan — states its balance as a **positive** figure marked `owed`, so the reader subtracts
it themselves rather than parsing a minus sign; the arithmetic contribution is still
negative, and the spec negates a subtotal whose header carries that marker. A mixed group
shows its plain signed net. Row weights divide by the group's `gross`, never its subtotal,
so the asset rows in any group still sum to 100% and a liability row reads `owed` in the
weight column — the same `OWED_WEIGHT` the dashboard ledger uses, shared from
`lib/formats.ts` so the two pages cannot drift apart.

### Checklist templates

A checklist is a template the account writes, not a fixed list this app ships. `/templates`
is the CRUD: name, description, and up to twenty `{key, label, hint}` rows edited with the
same dynamic-row idiom as the scenarios (`components/template-ui.tsx`, indexed field names,
add and remove in local state, `templateItemSeeds` in `lib/checklist-templates.ts` closing
the index gaps a removed row leaves and numbering the error prefixes by what was *posted*).
Duplicate writes a `<Name> (copy)` and opens it; delete follows the `DeleteSection`
disclosure convention. It is reachable from the research edit form and from settings, and is
deliberately **not** a top-level nav item: it is a thing you set up, not a thing you visit.

The empty state offers the two starter templates from `packages/shared/src/checklists.ts` in
one action — the same two an account is seeded with at provisioning, for the accounts that
predate them.

**A note copies a template; it does not point at one.** `research.checklistItems` carries
its own `{key, label, checked, note}` rows and `research.checklistTemplate` only records
which template they came from. `attachTemplate` in `lib/checklist-items.ts` is the whole
rule and is a pure function with unit tests: it walks the template's items, and for each one
keeps the `checked` and `note` of the row the note already holds under that `key`, taking the
label from the template. So a fresh attach comes in unticked, a re-attach preserves
everything, switching template keeps what the two share and starts the rest clean, and
choosing "No template" leaves the rows exactly as they are — which is how a note carries
ad-hoc items with no template at all. `resolveChecklist` in `lib/research-write.server.ts`
only fetches and copies when the posted template differs from the one the note already
answers, so an ordinary save never sweeps away a hand-written row. A template with **no**
items is treated as no change rather than as "ask nothing": nothing about a template the
CMS was willing to save should be able to wipe every tick and every line of evidence off a
note in one select.

Two items in one template can never share a `key`. `templateItemRowsOf` runs hand-typed keys
through the same `uniqueKey` counter as the derived ones, so a second `moat` is saved as
`moat2`. Without that, `attachTemplate`'s `Map` keeps only the last row under the key and the
two items weld together on the next attach.

`hint` is authored on the template and stays there. It is a note to yourself about what the
item is asking, not a prompt beside the tick — a note copies `{key, label}` only.

The score is computed from the rows: ticked over total. A note with no rows shows the
em-dash rather than `0/0`, and sorts as absent rather than as zero. **Sorting on the
Checklist column ranks the share met, not the count**, because totals now differ from note
to note: `9/30` sorting above `8/8` was the whole point of the old fixed denominator, and
`valueFor` in `lib/research-list.ts` divides to get it back. Equal shares break on the
longer checklist, so `12/12` sits above `3/3`.

**`e2e/templates.spec.ts` owns the checklist assertions, and it owns them on scratch
tenants.** `research.spec.ts` reads the *owner's* real notes against the deployed CMS, so it
can assert nothing about a checklist without depending on the owner's data still carrying
one — a dependency that decays into an assertion that cannot fail. The `0 of 8`, `1 of 8`,
`1 of 6` and `2 of 7` counts live in `templates.spec.ts`, against notes that spec creates
itself and destroys in `afterAll`.

### Research authoring

`/research/new` and `/research/:id/edit` render one long form in the same section rhythm as
the read view — company block, the three prose sections, valuation, checklist, indicators —
with a single submit at the end. `lib/research-fields.ts` is the pure half (form → CMS body,
document → draft) and `lib/research-write.server.ts` the half that talks to the CMS.

**Tags are a chip picker.** Every tag the tenant owns is a checkbox styled as a chip
(`has-[:checked]:` does the state, so it needs no JavaScript), plus a "New tag" text input
that creates on save. `resolveTags` matches a typed name against the existing ones
case-insensitively before creating anything, so retyping a tag that already exists selects
it instead of colliding with the CMS's per-owner uniqueness rule. Tag creation happens
*before* the note is written, because the note needs the ids; if the note is then refused,
React Router's post-action revalidation reloads the tag list, so the freshly created chip
is already on screen when the form re-renders.

**Prose is plain text until it is not.** Thesis, bull case and bear case are Lexical
richText in the CMS, and this app has no Lexical editor. `lib/lexical-text.ts` decides:
`isPlainLexical` accepts a document made only of paragraphs, unformatted text, line breaks
and **h2/h3 headings**; such a document is shown as a textarea (`lexicalToText` in,
`textToLexical` out) and round-trips losslessly — one blank line per paragraph. Anything carrying a
list, a link, a text mark or a heading the round trip cannot reproduce renders **read-only** through `components/richtext.tsx` with a
line saying so, and is left out of the PATCH entirely. The action recomputes that verdict
from the stored document rather than trusting a hidden field, so a forged form cannot
flatten formatting the editor refused to show. The module is pure and unit-tested — see
"The vitest suite" below.

**Updates are appended, not edited.** The inline form above the timeline on
`/research/:id` reads the current `updates` array, appends one row and PATCHes the whole
array back, keeping each existing row's `id` so Payload updates rows rather than
recreating them. The same route action still handles the upload; a hidden `intent` field
tells the two apart.

**Uploads** cap at the server's own 25 MB rather than a lower web-side number, and refuse
oversize files twice: once on the declared `Content-Length` before the body is read, and
once on the parsed file. The drop target is progressive enhancement — a `useEffect` binds
the native drag events to the wrapper and assigns `dataTransfer.files` onto the real file
input, which stays the accessible path and the only thing the form submits. A storage-quota
refusal is the CMS's own sentence, surfaced verbatim; nothing predicts it up front.

### The methodology document

`/policy` renders the account's `current` policy — title, a one-line meta, and the body
through `components/richtext.tsx` — and lists any draft or archived documents under it.
Every account provisioned before this feature shipped has none, so the empty state explains what
the document is for and offers two buttons: **Start from the skeleton**, which POSTs the
shared skeleton (`policySkeletonDoc()` in `packages/shared`, the same one the CMS seeds at
provisioning) as a `current` policy, and **Start from blank**, which creates an empty one and goes
straight to the editor.

**The empty state is keyed on having no documents, not on having no `current` one.** Status is
a plain select on the edit form, so an account can set its only document to Draft or Archived.
Gating the whole page on `current === null` made that document unreachable — no nav entry, no
list row, no route to its editor or its history — and offered a button that created a second
one. So when nothing is current the page still renders the "Other documents" list, above a
line saying why the dashboard shows nothing, and the card below it invites another document
rather than claiming nothing is written. Every document is reachable from `/policy` in every
combination of statuses.

Each document is deletable from its own editor, in the `DeleteSection` shape the account and
calendar editors use: a collapsed `details`, one sentence of consequence, an `intent=delete`
form. Deleting takes the version history with it.

**Headings round-trip markdown-style.** The editor here is the same textarea as the research
prose, so a skeleton full of `heading` nodes would have been read-only the moment it was
seeded — the feature would have shipped uneditable. `lib/lexical-text.ts` therefore treats a
block that is a single line beginning `## ` as an h2 and `### ` as an h3, and writes them back
with the same prefixes. The rule is deliberately block-level: `## Purpose` on a line of its
own is a heading, `## Purpose` followed by more text in the same block is literal text, and
`isPlainLexical` refuses a paragraph whose only line would read back as a heading. Both
directions are lossless, which is the property the whole read-only fallback rests on. The
writer itself (`lexicalFromText`) lives in `packages/shared/src/lexical.ts` because
`apps/cms` builds the seeded document with it too.

**Versions.** `/policy/:id/history` and `/policy/:id/compare` read
`GET /api/policies/versions?where[parent][equals]=:id`. Both loaders read the *parent* through
the requester's session first, so a stranger's document is a `404` before the versions query
is ever sent, and the query then pins `where[version.owner][equals]` as well. Neither of those
is the boundary — a query parameter is a filter anyone can drop, and the loader only guards
the door `apps/web` walks through. The boundary is `access.readVersions` on the CMS side; see
`apps/cms/README.md`, because Payload gives that access function no default and a versions
endpoint is exactly the kind of side door a tenancy bug hides in.
History rows link to compare against the newest version, except the newest row itself, which
compares against the runner-up — a row comparing against itself renders the same text twice
and reads as a bug. A document with a single version shows no compare link at all.
Compare is side by side, not a diff: two `RichText` columns with the version dates as headers
and two selects to change either side. A word-level diff of rich text is a different project.

### Calendar events

`/calendar/new?date=YYYY-MM-DD` and `/calendar/:id/edit` are the same form; the date is
prefilled from the `+` on a day cell, and from the header button, which opens on today when
today's month is the one on screen.
Every event in the grid, in the mobile list and in the upcoming list links to its own edit
page. With a mouse, the `+` shows under hover or keyboard focus. The link is always in the
document, so tab reaches it. On a touch screen (`pointer-coarse`) the `+` always shows. On a
phone it covers the whole day cell, because nothing else in the cell is a link.

**The subject rule is mirrored here on purpose.** The CMS refuses an earnings, ex-dividend,
AGM or guidance event that names neither a holding nor a research note — but it reports that
against `type`, where the reader has nothing to fix. `eventInput` in `lib/event-fields.ts`
makes the same judgement first and reports it against `subject`, the control that can
actually answer it. The CMS stays the authority; this only decides where the sentence lands.

The "Link to" select carries one value for two relationships: `holding:12` or `research:7`,
parsed by `parseSubject` and written back as the two nullable fields Payload expects. One
select rather than two means the two can never both be set.

A save redirects to **the month the event is in**, not the month that was on screen, so an
event dated outside the visible month is not saved into apparent nothingness.

### Settings

`/settings` carries three sections and one action, dispatched on a hidden `intent`: the
ledger form, one small form per tag, and the password form. The ledger form ends in a small
**Research** grouping — the anchoring streak threshold and the checkbox that switches the
notice on the research notes off. It lives inside the ledger form rather than in a fourth
section because it saves on the same `intent`, and a section with its own heading and one
checkbox would give the setting more weight on the page than it has in the product.

**Download my data is a plain link, not a form.** `ButtonLink` with `reloadDocument` sends the
browser straight to `/settings/export`, whose `Content-Disposition: attachment` keeps the page
in place while the file saves. A refusal redirects back to `/settings?export=wait` or
`?export=failed`, and the section shows why.

**The settings row is not created here.** `user-settings.create` is owner-only — the row is
provisioned when an account is first verified and active — so `GET /api/user-settings/mine` answers with
`id: null` for an account that somehow has none. The page treats that as a quiet notice
rather than rendering a form whose PATCH could never have a target.

**A password change is verified before it is written.** Payload will change a password on the
strength of the session cookie alone, which makes a borrowed browser enough to lock the owner
out of their own ledger. `changePassword` in `lib/settings-write.server.ts` therefore signs in
with the *current* password first (`POST /api/users/login`) and only PATCHes `/api/users/:id`
if that succeeds. The CMS empties the `sessions` array on any password change, so every
session dies including this one: the action clears the cookie itself and redirects to
`/login?reset=done`, which says "Password changed. Sign in again." rather than letting the
next navigation look like an unexplained expiry.

Passwords are read with `rawOf`, not the trimming `textOf` every other field uses — trimming
one would sign a different string than the person typed.

**Account deletion is deliberately absent.** `users.delete` is owner-only in the CMS, so a
member cannot remove their own account from here; nothing in this page pretends otherwise.

### The CMS is out of the member experience

A member never sees the CMS. It is still the only thing that touches the database, but it is
no longer a destination: there is no address bar to copy, no "edit it over there", and no
copy anywhere that names it. The sidebar's old `Edit in CMS ↗` is now `Admin ↗` and renders
**only for `role === 'owner'`** — `routes/authed.tsx` reads the role off the session it was
already fetching and passes it to `Shell`, so the link is decided on the server and is
absent from a member's HTML rather than hidden with CSS.

This is why the member-facing failure copy stopped naming the worker. "The CMS did not
answer" told a member the name of a thing they have no access to and can do nothing about;
`components/route-error.tsx` and `components/auth-layout.tsx` now say the request did not
come back and that it is not the member's fault. Refusals from a write follow the same rule
and speak of "the ledger" — the thing the member has — which is the sentence
`WRITE_FALLBACK` in `lib/ledger-write.server.ts` already used.

`e2e/admin-door.spec.ts` holds the line: a scratch member walks `/`, `/holdings`,
`/research`, `/calendar`, `/accounts` and `/settings`, and each page's HTML must contain no
`cms.portofoliu.app`, no `href` into `/admin` and no `Admin ↗` link, while the owner's
sidebar still carries one pointing at the admin.

## Routes

| Path                  | Module                          | What it renders                                     |
| --------------------- | ------------------------------- | --------------------------------------------------- |
| `/welcome`, `/assistants` | `routes/welcome.tsx`, `assistants.tsx` | Public front door and AI assistant (MCP) setup guide (indexable) |
| `/privacy`, `/terms` | `routes/privacy.tsx`, `terms.tsx` | Public privacy notice and terms of use (indexable) |
| `/robots.txt`, `/sitemap.xml`, `/llms.txt` | `routes/robots.ts`, `sitemap.ts`, `llms.ts` | Public crawler rules, sitemap and LLM reference |
| `/login`, `/logout`   | `routes/login.tsx`, `logout.tsx`| Session against the CMS's own auth                   |
| `/signup`             | `routes/signup.tsx`             | Public registration, email only. Success and duplicate-email land on the same neutral screen; a full register gets its own |
| `/verify`             | `routes/verify.tsx`             | Moves `?token=` into the `__Host-signup-token` cookie, shows the set-password form, and resends a link on request |
| `/verify/complete`    | `routes/verify.complete.ts`     | Sets the password through `POST /api/users/complete-signup`, then signs the member in (action only) |
| `/forgot-password`    | `routes/forgot-password.tsx`    | Always the same confirmation, whatever the address   |
| `/reset-password`     | `routes/reset-password.tsx`     | Swaps `?token=` for a short-lived cookie; signs the user straight in on success |
| `/account-suspended`  | `routes/account-suspended.tsx`  | The terminal screen for a suspended account; an active one is sent to `/` |
| `/dev-login`          | `routes/dev-login.ts`           | Dev-only shortcut, guarded by `DEV_LOGIN_*`          |
| `/version`            | `routes/version.ts`             | Public JSON `{ commit }`: the commit `deploy:worker` stamped, or `null` |
| `/`                   | `routes/dashboard.tsx`          | Net worth, the chart, and every holding with its issues — or the onboarding card while the ledger is empty |
| `/accounts`           | `routes/accounts.tsx`           | The account list, archived ones behind a disclosure   |
| `/accounts/new`       | `routes/accounts.new.tsx`       | Create an account, then back to the account list      |
| `/accounts/:id/edit`  | `routes/accounts.$id.edit.tsx`  | Edit, archive, and delete — deleting releases its holdings to held directly |
| `/holdings`           | `routes/holdings.tsx`           | The grouped ledger over the latest snapshot; reopens a closed position |
| `/holdings/new`       | `routes/holdings.new.tsx`       | Add a position, with the kind-driven valuation branch |
| `/holdings/:id/edit`  | `routes/holdings.$id.edit.tsx`  | Edit a position, and close or reopen it              |
| `/research`           | `routes/research.tsx`           | The research ledger; filters live in the URL         |
| `/research/new`       | `routes/research.new.tsx`       | Write a note; tags can be created from the form      |
| `/research/:id`       | `routes/research.$id.tsx`       | One note, its updates form, its artifacts and the upload form |
| `/research/:id/edit`  | `routes/research.$id.edit.tsx`  | Edit a note; formatted prose is shown but not touched |
| `/templates`          | `routes/templates.tsx`          | Every checklist template the account owns, or the starter offer when it has none |
| `/templates/new`      | `routes/templates.new.tsx`      | Write a template, one item per row                   |
| `/templates/:id/edit` | `routes/templates.$id.edit.tsx` | Edit, duplicate, and delete a template                |
| `/policy`             | `routes/policy.tsx`             | The current methodology document, every other document under it, and the skeleton offer when the account has none |
| `/policy/:id/edit`    | `routes/policy.$id.edit.tsx`    | Title, the textarea editor, the status select, and delete |
| `/policy/:id/history` | `routes/policy.$id.history.tsx` | Every saved version, newest first, each linking to compare |
| `/policy/:id/compare` | `routes/policy.$id.compare.tsx` | Two versions side by side, chosen with `?a=` and `?b=` |
| `/calendar`           | `routes/calendar.tsx`           | Month grid plus the upcoming list; every day cell opens the form on that day |
| `/calendar/new`       | `routes/calendar.new.tsx`       | Add an event, prefilled from `?date=`                |
| `/calendar/:id/edit`  | `routes/calendar.$id.edit.tsx`  | Edit an event, mark it done, or delete it            |
| `/settings`           | `routes/settings.tsx`           | Base currency and staleness, tags, checklist templates, change password |
| `/settings/export`    | `routes/settings.export.ts`     | **Download my data**: the account's ZIP from the CMS, two a minute per account (resource route) |
| `/connect`            | `routes/connect.tsx`            | Approve or decline an MCP connection, from `?ask=<sealed consent request>` |
| `/artifacts/:id/file` | `routes/artifacts.$id.file.ts`  | Authenticated download proxy (resource route)        |
| `/design`             | `routes/design.tsx`             | The design-system reference page                     |

Everything except the public pages (`/welcome`, `/assistants`, `/privacy`, `/terms`), the crawler files (`/robots.txt`, `/sitemap.xml`, `/llms.txt`), the auth screens and `/dev-login` sits under the `routes/authed.tsx`
layout, which is where the session check lives. `workers/app.ts` adds `X-Robots-Tag: noindex, nofollow` to every response outside the public pages and crawler files (except the logged-out redirect from `/` to `/welcome`).

That check is `requireActiveUser` in `lib/session.server.ts`, and it has **three** distinct
refusals that must not collapse into one.

- **No cookie at all** redirects to `/login`, remembering where the request was going.
- **A cookie the CMS no longer accepts** redirects to `/login?ended=expired`, *clears the
  dead cookie* and says so on the screen. Leaving it in place meant the browser kept
  presenting a credential that could never work again, and the user was bounced to a login
  form with no explanation at all. The copy does not guess a cause: a session ends when it
  expires, when the password changes, and when the account is suspended, and from this side
  those are the same fact.
- **A valid session on a suspended account** redirects to
  `/account-suspended` — bouncing it to `/login` would loop, because the cookie is valid,
  `/me` answers, and the login loader would send it straight back.

Payload's JWT strategy re-reads the user on every request and refuses a token whose session
row is gone, so a suspension takes effect on the very next navigation rather than when the
token expires.

### The auth screens

Six routes, and every one of them now exports an `ErrorBoundary`. Without it a CMS outage on
`/login` rendered React Router's unstyled starter error page — which is both ugly and wrong
about whose fault it is. `AuthErrorBoundary` in `components/auth-layout.tsx` is the single
implementation; it also gives the framework's own `403` cross-site refusal a sentence a
human can act on.

Two more shapes are shared rather than repeated. `AuthOutcome` is the terminal screen —
title, lede, one `Notice`, a footer link — which five routes had written out by hand.
`AuthError` and
`AuthNote` are gone: they were a second, differently styled notice component sitting beside
`Notice` in the design system, and the auth screens now use `Notice` like every other view.

**Every confirmation screen is a GET.** Signup, forgot-password, the resend and the
"password saved" outcome used to live only in `actionData`, so a reload or a back-button
press dropped the user onto the empty form as if nothing had happened. Each action now
redirects to a URL that renders the same screen from its loader (`/signup?outcome=sent`,
`/forgot-password?sent=1`, `/verify?resent=1`, `/reset-password?saved=<status>`), which is
plain post/redirect/get and survives both.

That last one carries the status for a reason: a reset on a suspended account saves the
password but cannot sign in, so it lands on `/reset-password?saved=suspended`, which shows
`SUSPENDED_SAVED_COPY` from `lib/account-status.ts` and links to `/account-suspended`.

### Setting the password from the link

`/verify?token=` does not spend the token. The loader moves it into the
`__Host-signup-token` cookie and redirects to a token-free `/verify`, which shows the
set-password form. A reload, a back-button press or a mail scanner that opens the link first
therefore strands nothing. The form posts to `/verify/complete`, which sends the token from
the cookie and the password to `POST /api/users/complete-signup`. The CMS answers
`410 link-expired` for a link older than 24 hours and `400 link-invalid` for one it does not
know or that was already used; both land on `/verify?link=<reason>` and clear the cookie. On
success the route signs the member in and redirects to `/`.

Before it shows the form, the loader sends the cookie's token to
`POST /api/users/link-address`, which answers the address the link belongs to and spends
nothing. A live link shows that address above the password fields (see [Fields](#fields)). A
link the CMS calls expired or invalid shows the dead-link screen at once, so nobody types a
password into a link that cannot take it. If the CMS cannot answer, the form shows without
the address. `/reset-password` makes the same lookup with `purpose: "reset"`.

### Resending a confirmation link

`POST /verify` asks the CMS for a fresh link. The endpoint behind it is
`POST /api/users/resend-verification`, a custom Payload endpoint in
`apps/cms/src/auth/signup.ts` that mints a new `_verificationToken` and mails it, at most once
per address in 10 minutes. It answers `{"message":"Success"}` for an unknown address and for
an already-confirmed one, exactly as `forgot-password` does, so it is not an oracle for which
addresses exist; it is behind the same `X-Signup-Secret` header as registration, so it is not
reachable without going through this app; and it consults the `RECOVERY_LIMITER` binding, so
it cannot be used to mail-bomb a known address.

It also carries a Turnstile challenge, which it did not when it landed. It is an anonymous
POST that reaches `payload.sendEmail`, which makes it the cheapest endpoint in the app for
draining the 3,000-a-month Cloudflare email quota, and a per-minute rate limit on its own
does not stop a patient loop from doing that. The challenge is not optional here for the
same reason it is not optional anywhere else — see
[One door, not five](#one-door-not-five).

### Fields

`components/ui.tsx`'s `Field` associates its label with `htmlFor` instead of wrapping the
input. Wrapping folded the `hint` into the input's accessible name, so a screen reader
announced "Password At least 12 characters" as the *name* of the box rather than as
guidance about it; the hint is now an `aria-describedby` target. A field the action rejected
gets `aria-invalid` and a red border, and `FormAlert` moves keyboard focus to the error
message, which a server-rendered `role="alert"` alone does not do for somebody whose focus
is still sitting in a password box.

`/verify` and `/reset-password` carry `AddressField` from `components/ui.tsx`: a read-only
`autocomplete="username"` input holding the account's address. A password manager files a new
password under the username field beside it. Without the address, 1Password and others saved
the most important password in the flow with no username, or offered no save at all. The
change-password form in `/settings` carries `HiddenUsername` with the session's address, so
the settings layout does not change.

The two link pages get the address from
`POST /api/users/link-address` (see above). A link page shows the address only to whoever
holds a live link token, and that person already has the email the link came in. This is not
the owner's contact address that commit 226d84e took off the public auth screens.

When the lookup fails, `AddressField` falls back to an **empty `type="text"` field hidden with
`sr-only`**. An empty username field is still enough to make a manager offer to save.
It is not `type="hidden"`, because Chrome's autofill heuristics skip hidden inputs entirely.

`/login` maps the CMS's refusal rather than flattening everything to "wrong email or
password". Only a **401** is reported as wrong credentials. A 403 naming a suspended
account redirects to `/account-suspended`; an unverified address and a locked account each get
their own sentence; and anything else — a 5xx, an empty body, a body that is not JSON, a
`fetch` that threw — is reported as *unavailable*, not as a bad password. That last case
used to be indistinguishable from a typo, which was worse than cosmetic: five of those
answers and `maxLoginAttempts` locks the account for ten minutes over an outage the user
did not cause. `LoginResult.kind` now carries `unavailable` for exactly that, and the
route answers `502` rather than `401`.

Unknown credentials stay deliberately conflated — that conflation is the CMS's design and
the web layer must not add a tell to it. `/signup` and `/forgot-password` are the same
discipline: both answer identically whether or not the address exists. `/signup` validates
the shape of the address **before** calling the CMS, so a genuine mistake is reported as a
mistake instead of being swallowed by the "check your inbox" screen along with the duplicate
it is there to hide. The password length is checked on `/verify/complete`.

### How the suspended refusal survives a one-sided deploy

The CMS's `beforeLogin` hook refuses a suspended account with an `APIError` whose `data`
Payload puts on the wire (`payload/dist/utilities/formatErrors.js`):
`{ code: 'account-suspended' }`. `refusedAsSuspended` in `lib/cms-auth.server.ts` reads the
code and falls back to comparing the message against `SUSPENDED_LOGIN_MESSAGE`, so **either**
worker can be older than the other and the screen is still right. Both constants live in
`@portfolio/shared`.

## Local development

`.dev.vars` needs nine variables, none of them committed:

| Variable             | What it is                                                     |
| -------------------- | -------------------------------------------------------------- |
| `CMS_DEV_URL`        | Where to reach the CMS under `vite dev`, since there is no service binding in the dev session — `https://cms.portofoliu.app` for the deployed CMS, or `http://localhost:3000` against a local `next dev` |
| `TURNSTILE_SITE_KEY` | `1x00000000000000000000AA` locally — Cloudflare's always-pass testing key |
| `TURNSTILE_SECRET`   | `1x0000000000000000000000000000000AA`, the matching testing secret |
| `SIGNUP_SECRET`      | The same value `portfolio-cms` checks, or local signup answers 403 |
| `MCP_CONSENT_REQUEST_SECRET` | The same value `portfolio-mcp` carries, or `/connect` refuses every request |
| `MCP_GRANT_SIGNING_KEY` | The private half from `bun scripts/mcp-grant-keypair.ts`; the public half goes in `apps/cms` and `apps/mcp`, never the private one |
| `REFRESH_TOKEN`      | The same value `portfolio-prices` checks, so the refresh button works locally |
| `DEV_LOGIN_EMAIL`    | Owner email, for the `/dev-login` shortcut                      |
| `DEV_LOGIN_PASSWORD` | Owner password, same                                            |

`DEV_LOGIN_*` come from `apps/cms/.admin-credentials.local`. They are declared by hand in
`app/env.d.ts` rather than being picked up by `wrangler types` — see the note above about
`.dev.vars` poisoning the generated bindings file.

## Words

Member-facing text uses only the words in the "Word to use" column.

| Thing | Word to use | Words not to use | One-sentence definition |
| --- | --- | --- | --- |
| An asset or a debt the member records | holding | position, line, row | One asset or one debt in the ledger, priced by the feed or valued by hand. |
| The broker or bank where holdings sit | account | container, custodian, institution (for the account itself) | A broker, a bank or another place that holds one or more holdings; "Held directly" is a holding with no account. |
| The sign-in and everything behind it | membership | account, profile, user account | The email, the password and the ledger that one member keeps; a member deletes a membership from Settings. |
| The person who signs in | member | user, keeper, account holder, tenant | The person who holds a membership. |
| Everything one member records | ledger | record, portfolio, account | All accounts, holdings, research notes, calendar entries, alerts, tags and settings of one member. |
| The holdings table on a page | holdings, the list | ledger, Holdings ledger | The table of holdings on the Net worth page or the Holdings page. |
| The settings section for base currency and thresholds | Valuation | Ledger | The base currency, the stale thresholds, the upside basis and the anchoring flag. |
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

- [System reference](../../docs/architecture.md) — architecture, quickstart, deploy order, secrets
- [`docs/api.md`](../../docs/api.md) — the CMS API this app reads through
- [`docs/operations.md`](../../docs/operations.md) — cron, staleness thresholds, limits
- [`apps/cms/README.md`](../cms/README.md) — the data model behind every view here
- [`apps/mcp/README.md`](../mcp/README.md) — the other side of `/connect`, and what a
  connection can do once it is approved
