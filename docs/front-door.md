# The front door — design spec

Landing page, error states, and mobile behaviour for the dense views.
This is a build-ready spec: every word of copy is final, every class is named
against the tokens that already exist in `apps/web/app/app.css`. Nothing here
introduces a font, a dependency, a colour ramp, or a second visual language.

Throughout: "mobile" means the 390–430 px band. The only breakpoint used
anywhere in this spec is Tailwind's `sm` (640 px). Subtractive rules use the
`max-sm:` prefix; additive mobile-only markup uses `sm:hidden`. No new
breakpoints, no `@media` blocks in app.css.

---

## 1. The landing page

### 1.0 Revision of 16 December 2026: doors first, and a labelled specimen

This revision supersedes, in §1.1, the bullets "shows no numbers at all" and "weights *Sign in*
over *Sign up*"; in §1.3 and §1.4, the layout, the doors and the copy; in §1.5, the rejection of
a mock dashboard; and in §6, the rejection of invented figures. Everything else in §1 stands.

Why the decision changed. §1.1 weighted *Sign in* because the page was `noindex` and most of
its visitors already held an account. Since then registration is open (ADR-003) and the page is
indexed: it is in the sitemap, carries Open Graph cards and JSON-LD with `price: 0`, and is
listed in assistant directories. A member with a live session never sees it (`/welcome`
redirects them to `/`), and the header keeps a *Sign in* link for anyone whose session has
lapsed. So the page now mostly serves strangers, who could not see the price, could not find
the sign-up door without scrolling, and could not see what the inside looks like.

What it does now:

- **Order:** header, hero (kicker, headline, lede), the doors, the allocation strip, the
  specimen with a two-line assistant exchange, the four passages, the doors again, the colophon.
- **Doors:** a primary `ButtonLink` **Sign up free** to `/signup` and a quiet `ButtonLink`
  **Sign in** to `/login`, with the reassurance line under them. Both are above the fold at
  390×844 and 1280×850.
- **Specimen:** the dashboard's own components (`Money`, `Donut`, `DonutLegend`, `Ledger`) fed
  by a fixed set of five invented holdings (a flat, its mortgage shown as owed, an equity ETF,
  savings, gold), in `components/specimen.tsx`. It is labelled **Specimen ledger · invented
  figures** and captioned "Every member’s ledger starts empty. This one is made up, to show the
  shape." The principle of §1.1 still holds, in a stricter form: no figure on the page may be
  taken for a real one. Because it is built from the live components it cannot go stale. It has
  no link or control, so nothing in it can be focused. A phone shows the total and three rows.
- **Assistant exchange:** two invented lines in mono under the specimen, labelled
  "With an assistant · invented".
- **Colours:** the strip, the specimen's donut and the share image take their colours from one
  map, `CATEGORIES` in `app/lib/categories.ts` (§3.6).

The copy is in §1.4.

### 1.1 Posture

Portofoliu is a personal instrument. The honest register for its public face
is a **title page** — the first leaf of a well-set book: wordmark, a statement
of what the volume contains, a colophon line, and two doors. It must not read
as marketing, because there is nothing for sale, and it must not read as a
placeholder, because members arrive here and should feel the same
care they find inside.

One fact the page must get right: Portofoliu is multi-tenant. Every
account receives **its own empty ledger** — its own holdings, research and
base currency — and no account can see any other's, the owner's included.
A member is not a reader of someone else's record; they are the keeper of
their own. The page is a title page for one person's instrument that anyone
may also keep their own records in (ADR-003) — private and personal *by
design*, not a service that happens to be small.

The page therefore:

- says plainly what the site is and who it is for,
- never implies that an account grants a view into anyone else's ledger,
- says plainly that anyone may sign up and that what signing up opens is an
  empty ledger of your own, so no stranger is surprised either way,
- shows **no numbers at all** — a records instrument does not open with
  fabricated figures, and real figures are private,
- weights *Sign in* over *Sign up*, because the visitor the page serves most
  often already holds an account.

### 1.2 Route and mechanics

- **New public route: `/welcome`**, file `apps/web/app/routes/welcome.tsx`,
  registered in `routes.ts` alongside the other public routes (outside the
  `authed.tsx` layout).
- **Redirect change** in `apps/web/app/lib/session.server.ts`: `loginUrl()`
  already special-cases the bare `/` (it omits `next` when `target === '/'`).
  Extend `requireActiveUser` so that an anonymous visitor whose request path
  is exactly `/` is redirected to **`/welcome`** instead of `/login`. Deep
  links (any other path) keep today's behaviour — `/login?next=…` — because
  someone following a deep link already knows where they are going.
- **What "anonymous" means, exhaustively.** The `/welcome` redirect fires
  only on the branch where there is **no session cookie at all**
  (`currentUser` returns `null` *and* `tokenFromCookie(request) === null`).
  Every other visitor to `/` behaves exactly as today — spelled out so the
  implementer cannot get it subtly wrong:
  - **Signed-in, active** → `requireActiveUser` returns the user; the
    dashboard renders at `/`. Never sees `/welcome`.
  - **Suspended** → a suspension closes every open session immediately, so
    `currentUser` returns `null` while the stale cookie is still on the
    browser; that is the existing stale-cookie branch → redirect to
    **`/login?ended=expired`** with the cookie cleared, unchanged. (Signing
    in again is what tells them they are suspended, via
    `/account-suspended`.) A suspended user never lands on `/welcome` from
    `/` — only the truly cookieless do.
- **`/welcome` loader**: if `currentUser` returns an active user, redirect
  to `/`. Anyone else (anonymous, suspended) may view the page; the Sign in
  door already routes a suspended user onward to `/account-suspended`.
- **Meta**:
  - title: `Portofoliu — a private ledger`
  - description: `A private record of net worth and the research behind it.`
  - `<meta name="robots" content="noindex" />` — a private instrument has no
    reason to invite search traffic. (Route-level meta; do not touch root.)
- **`public/robots.txt`** (new file): route-level `noindex` covers the
  landing page only; belt and braces costs nothing on a site with no public
  content. Contents, exactly:

  ```
  User-agent: *
  Disallow: /
  ```
- No loader data beyond the redirect check. The page is static.

### 1.3 Structure and layout

One centred column. Not the split panel of `AuthLayout` — the split panel is
the auth family's device and reusing it here would make the landing look like
a login page missing its form. The landing is a sibling, quieter still.

```
┌──────────────────────────────────────────────┐
│ Wordmark                          Sign in    │  header
├──────────────────────────────────────────────┤
│                                              │
│  A PRIVATE INSTRUMENT                        │  hero
│  A ledger of one’s own.                      │
│  [lede paragraph]                            │
│                                              │
│  ▐████████▌▐██████▌▐███▌▐██▌                 │  allocation strip
│  · Equities  · Property  · Gold  · Cash      │
│                                              │
├──────────────────────────────────────────────┤
│  THE LEDGER          THE RESEARCH            │  four passages,
│  [prose]             [prose]                 │  two columns
│  THE ASSISTANT       THE DOOR                │  (stacked on mobile)
│  [prose]             [prose]                 │
├──────────────────────────────────────────────┤
│  [ Sign in ]   or sign up                    │  the doors
│  [one quiet reassurance line]                │
├──────────────────────────────────────────────┤
│  PRIVATE · EST. 2026      Nothing here is    │  colophon
│                           advice — it is a   │
│                           record.            │
└──────────────────────────────────────────────┘
```

**Page skeleton.** `<main className="flex flex-1 flex-col">` wrapping a
column `<div className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-6">`.
Sections are separated by `border-t border-hairline`; the colophon is pushed
to the bottom with `mt-auto` so short viewports still get a full-height page.
The root layout (`app/root.tsx`) puts the studio credit under every page. Page
layouts use `flex-1`, not `min-h-dvh`, so a short page and the credit fit in one viewport.

**Header.** `flex items-center justify-between py-6`. Left: `<Wordmark />`
from `components/shell.tsx` (unmodified). Right: a `Link` to `/login`,
`text-sm text-ink-soft underline-offset-2 transition-colors hover:text-ink
hover:underline`, text **Sign in**. This duplicates the doors section
deliberately — a returning owner should never scroll.

**Hero.** `pt-16 pb-14 sm:pt-24 sm:pb-16`.

- Kicker: `text-[11px] font-medium uppercase tracking-[0.18em] text-ink-faint`
- Headline, `mt-2`: `font-display text-4xl font-medium leading-[1.06]
  tracking-tightest sm:text-5xl md:text-6xl` (the `.font-display` class in
  app.css already applies the SOFT/WONK variation settings)
- Lede, `mt-5`: `max-w-xl text-base leading-relaxed text-ink-soft`

**Allocation strip** (the graphic device), `mt-12 sm:mt-14`. See §1.5.

**Four passages.** `border-t border-hairline py-12 sm:py-14`, laid out
`grid gap-10 sm:grid-cols-2 sm:gap-8`. Each passage: kicker in the standard
`text-[11px] font-medium uppercase tracking-[0.18em] text-ink-faint`, then
`mt-2.5 text-sm leading-relaxed text-ink-soft`. **No icons.** These are
passages of prose, not feature cards; the absence of icons and of a Card
border is what keeps them on the title-page side of the line.

**The doors.** `border-t border-hairline py-12`.

- Row: `flex flex-wrap items-center gap-x-5 gap-y-3`.
- Primary door: a `Link` to `/login` styled exactly as the primary Button:
  `rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent
  transition-all hover:opacity-90`. Text **Sign in**.
- Secondary door: `Link` to `/signup` in the `AuthLink` idiom:
  `text-accent underline-offset-2 hover:underline`, text
  **or sign up**, set inside a `text-sm text-ink-soft` span so the
  "or" reads as prose.
- Reassurance line, `mt-4`: `text-xs leading-relaxed text-ink-faint`.

The weighting is deliberate: one solid button, one text link. The stranger's
path exists and is explained (in THE DOOR and the reassurance line), but the
page's default gesture is towards the people who belong here.

**Colophon.** `mt-auto border-t border-hairline py-6`, laid out
`flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2`.

- Left: `text-[11px] uppercase tracking-[0.18em] text-ink-faint` —
  matches the auth panel's footer exactly.
- Right: `text-xs text-ink-soft`.

### 1.4 Final copy

Every string on the page, verbatim. Nothing else appears.

| Slot | Copy |
|---|---|
| `<title>` | `Portofoliu — a free, private ledger of what you own and owe` |
| `meta description` | `Record what you own and owe in one private ledger: shares, ETFs, Bucharest-listed stocks, property, gold, cash and loans. Free. Works with Claude and ChatGPT.` |
| Header link | `Sign in` |
| Hero kicker | `Private · Free · Works with Claude and ChatGPT` |
| Hero headline | `A ledger of one’s own.` |
| Hero lede | `Portofoliu keeps one record of what you own and owe: shares and funds, property, gold, cash, and debts such as a mortgage. It values them in the currency you choose and keeps the research behind each holding. It is free, and no other member can see your ledger.` |
| Primary door | `Sign up free` |
| Secondary door | `Sign in` |
| Reassurance line | `Signing up sends you one email: the link to set your password. There is no newsletter.` |
| Strip labels | `Equities` · `Property` · `Gold` · `Cash` |
| Specimen kicker | `Specimen ledger · invented figures` |
| Specimen caption | `Every member’s ledger starts empty. This one is made up, to show the shape.` |
| Passage 1 kicker | `What it records` |
| Passage 1 | `Shares, ETFs and funds, Bucharest-listed stocks, bonds, crypto and gold, in 14 currencies. Listed prices refresh every 15 minutes from public sources. Property, cash and debts you value by hand. A figure no refresh has confirmed is marked stale, and a holding that cannot be valued says why.` |
| Passage 2 kicker | `Research notes` |
| Passage 2 | `Before you buy, write a note: a thesis, a checklist, a value per share, and the margin between that value and today’s price. Notes record your reasoning. They are not recommendations.` |
| Passage 3 kicker | `Claude and ChatGPT` |
| Passage 3 | `Connect Claude, ChatGPT or another assistant that supports MCP, then tell it what you own and owe. It records holdings, debts, accounts, research notes and price alerts for you. It reads your ledger and no other, and it cannot move money. Disconnect it in Settings at any time.` |
| Passage 4 kicker | `Joining and leaving` |
| Passage 4 | `Anyone 18 or older can join. Enter your email address, then set a password from the link we send. You start with an empty ledger. To leave, download a copy of everything in Settings, then delete your membership there.` |
| Colophon left | `Private · Est. 2026 · AI assistants · Privacy · Terms` |
| Colophon right | `Nothing here is financial advice. It is a record.` |

Notes on the copy:

- The headline states the tenancy model in five words: the ledger you get is
  yours, and only yours. The nod to Woolf is deliberate and sits comfortably
  in the house's faintly British register. It does not reuse the auth panel's
  "The quiet ledger of everything you own." — that line greets people one
  click later, and hearing it twice in a row would cheapen it; the two lines
  rhyme in posture instead.
- The lede and passages 1 and 4 carry the multi-tenancy fact three times, in
  three registers — "Every account is a separate ledger", "its own ledger,
  empty until you fill it", "never a view into anyone else's" — so no stranger can read this page and believe they are
  requesting access to the owner's records.
- "Signing up asks; it does not admit." is lifted verbatim from
  `signup.tsx` — the gate should be described in identical words wherever it
  is described.
- The colophon's right-hand line ("Nothing here is advice — it is a record.")
  compresses the auth panel's closing sentence; same thought, same order,
  shorter breath. **It is doing quiet legal work as well as tonal work — an
  investment-adjacent site disclaiming advice — and must not be cut in any
  later revision.**

### 1.5 The graphic device — an allocation strip

One device, concrete and quiet: a horizontal strip of four coloured segments
representing the four asset classes the instrument tracks, with plain labels
beneath. It is the donut from the dashboard flattened into a rule — a hint of
the interior, in the interior's own palette, carrying **no figures**.

Exactly what it renders:

- Container: `div`, `aria-hidden="true"`, classes
  `flex h-2.5 gap-px overflow-hidden rounded-full border border-hairline
  bg-paper`.
- Four child `div`s, each `h-full`, with inline `style` pairs:
  1. `width: 44%; background: var(--color-cat-1)` — Equities
  2. `width: 32%; background: var(--color-cat-4)` — Property
  3. `width: 14%; background: var(--color-cat-2)` — Gold
  4. `width: 10%; background: var(--color-cat-6)` — Cash
- The 1 px `gap-px` gaps show `bg-paper`, matching how hairlines divide the
  calendar grid.
- Label row, `mt-3`: `flex flex-wrap gap-x-5 gap-y-1.5`. Each label:
  `inline-flex items-center gap-1.5 font-mono text-[11px] text-ink-faint`,
  containing a `span` `aria-hidden="true" className="size-1.5 rounded-full"`
  with the matching `var(--color-cat-*)` background — the exact dot idiom of
  `DonutLegend` and `TypeDot`.

The widths are a plausible, fixed composition — they are proportions of an
idea, not data, which is why there are no percentages printed and the strip is
`aria-hidden`. The label row is real text and stays readable to screen
readers as a simple list of asset classes.

Rejected alternatives, for the record: product screenshots (go stale, leak the
shape of real data, and weigh the page down), an unlabelled mock dashboard (a
small lie; the labelled specimen of §1.0 replaces it), the donut itself
(too much emphasis; on a title page it becomes a logo), and any illustration
or photography (a third visual language the house does not speak).

### 1.6 Dark mode, motion, accessibility

- Every colour above is a token; `light-dark()` handles both schemes with no
  extra work. Verify the strip's `gap-px` seams read correctly on
  `--color-paper` in dark mode (they will — same mechanism as the calendar).
- No animation, no scroll effects, no parallax. The only motion on the page is
  the existing `transition-colors`/`transition-all` hover idiom.
- Landmarks: `<main>`, one `<h1>` (the headline). Passage kickers are `<h2>`
  elements styled as kickers. The strip is decorative and hidden from AT.
- Tab order: skip link → header Sign in → Sign up free → Sign in → the passage
  link → Sign up free → Sign in → the colophon links. The specimen holds
  nothing focusable.

---

## 2. Error states

### 2.1 What exists and what is wrong

- `components/route-error.tsx` (`RouteErrorBoundary`) renders a `Notice`
  inside the authed Shell — the sidebar and nav survive, so a quiet boxed
  notice in the content column is *correct* there. **Keep it exactly as it
  is.**
- `root.tsx`'s `ErrorBoundary` is the scaffold: "Oops!" in
  `container mx-auto p-4 pt-16`. It catches everything that never reaches a
  route boundary — above all **every 404 for an unmatched URL**, which renders
  with no Shell, no chrome, and today no design. It is the only part of the
  site a stranger with a bad link will ever see.

### 2.2 Decision: root does not share `RouteErrorBoundary`

A bare `Notice` floating at the top-left of an empty viewport looks like a
broken template — the exact failure being fixed. Root errors have no chrome,
so they need a page, not a notice. Build a small full-page component and use
it only from root. `route-error.tsx` and `AuthErrorBoundary` stay untouched;
all three speak the same voice, at three sizes, for three chromes.

### 2.3 `components/error-page.tsx`

```tsx
export function ErrorPage({
  code,      // string, e.g. '404'
  title,     // string
  children,  // ReactNode — the note paragraph
  footer,    // ReactNode — links
}: …)
```

Rendering:

- `<main className="flex flex-1 items-center justify-center p-6">`
- Inner column: `w-full max-w-md`
- `<a href="/" …><Wordmark /></a>` — plain anchor, not `Link`: the error
  boundary must not depend on router context that may itself have failed.
  Anonymous visitors land on `/welcome` via the §1.2 redirect; signed-in
  users land on the dashboard. One link serves both.
- `mt-10`: kicker `<p className="text-[11px] font-medium uppercase
  tracking-[0.18em] text-ink-faint">{code}</p>`
- `mt-1`: `<h1 className="font-display text-2xl font-medium
  tracking-tightest">{title}</h1>`
- `mt-3`: `<p className="text-sm leading-relaxed text-ink-soft">{children}</p>`
- `mt-8 border-t border-hairline pt-5 text-sm text-ink-soft`: `{footer}`
- Footer links use the `AuthLink` visual idiom but as plain anchors:
  `text-accent underline-offset-2 hover:underline`.

This is the `AuthOutcome` shape without the split panel — the family
resemblance is the kicker/display-title/soft-note stack, which every surface
in the house already uses.

### 2.4 Root `ErrorBoundary` — logic and final copy

Replace the scaffold body of `ErrorBoundary` in `root.tsx`:

**Branch 1 — `isRouteErrorResponse(error) && error.status === 404`:**

- code: `404`
- title: `There is no page here`
- note: `Nothing lives at this address. The link may be mistyped, or what it
  pointed to may since have been removed. Everything that does exist is
  reachable from the front page.`
- footer: `To the front page` → `/`

**Branch 2 — any other `isRouteErrorResponse`:**

- code: the real status, e.g. `403`
- title: `That request was refused`
- note: `error.statusText` when non-empty, otherwise:
  `The server declined this one and did not say much about why. Going back
  and trying again is reasonable; if it keeps happening, it is worth
  mentioning to the owner.`
- footer: `To the front page` → `/`

**Branch 3 — anything else (the 500):**

- code: `500`
- title: `This is on us`
- note: `The page failed while it was being put together. Nothing you did
  caused it, and nothing was changed. Reload in a moment; if it keeps
  failing, the worker logs will say more than this page can.`
- footer: two anchors separated by ` · ` — `Try again` (`href=""`, a plain
  same-URL reload that works without client JS) and `The front page`
  (`href="/"`).
- In DEV only (`import.meta.env.DEV && error instanceof Error`), render the
  stack under the footer: `mt-6 max-h-64 overflow-auto rounded-md border
  border-hairline bg-surface p-4 font-mono text-xs leading-relaxed
  text-ink-soft`, inside `pre > code`. Never in production.

"This is on us" is reused verbatim from `AuthErrorBoundary` — the house
admits fault in the same words everywhere. Response status codes continue to
flow from React Router; the boundary changes presentation only.

---

## 3. Mobile — the four dense components

Context that already works and is left alone: `Shell` swaps the sidebar for a
horizontal scrolling nav below `md`; the dashboard stat grid stacks below
`sm`; `PageHeading` flex-wraps its aside; `TypeFilter`, `GroupToggle` and the
research status tabs wrap. The problems are the tables, the month grid, and
the fixed-size charts.

**Governing principle.** At 390 px, a view keeps the columns that answer its
question and folds identity details into the first cell; input-level detail
(quantities, unit prices, cost bases) is dropped from the phone entirely — it
remains one breakpoint away on any laptop and always in the CMS. Horizontal
scrolling (`Ledger`'s existing `overflow-x-auto`) stays as the safety net for
unforeseen content, but no view is *designed* to need it.

### 3.0 Revision of 16 December 2026: tablets, one holdings table, one palette

This revision supersedes the parts of §3.1, §3.3 and §3.6 it names; the rest of §3 stands.

- **Two breakpoints.** `collapse` on `Th`/`Td` is now `'sm' | 'lg'`. Inside the signed-in
  shell the 208 px sidebar leaves a 768–1023 px screen too little room, so every column other
  than the name, Value and Weight collapses below `lg` and folds into the first cell with
  `FOLDED.lg`. Value and Weight are visible at every width from 320 px, and no ledger scrolls
  sideways at 320, 390, 768, 900, 1000 or 1280 px.
- **The scroll safety net is no tab stop.** `Ledger` becomes a focusable, named region only
  while its table actually overflows.
- **One holdings table.** `/holdings` renders every account or category as a `<tbody>` of one
  fixed-layout table, headed by a row with the group name (`h2`) and its signed subtotal in the
  Value column, under one sticky header. Column widths sit on the header cells, so figures
  align down the whole page.
- **Owed amounts are negative.** `Money` takes `owed` and prints a liability as a negative with
  U+2212, and every negative figure uses U+2212.
- **One category palette.** `app/lib/categories.ts` maps holding kinds to six categories, each
  with a fixed `--color-cat-*` token: Equities (stock, ETF, fund) `cat-1`, Gold `cat-2`, Bonds
  `cat-3`, Property `cat-4`, Crypto and other `cat-5`, Cash `cat-6`. The donut, its legend, the
  landing strip and the share image all read it. The tokens were chosen so every pair stays
  apart under protan, deutan and tritan simulation and has at least 3:1 contrast with the
  surface, in both schemes. The legend is a table with each category's amount and share and is
  the chart's text alternative; the donut is hidden from assistive technology.
- **The trend** is `TrendLine`: points placed by date, so a missing day is a straight stretch,
  labelled with its figures, with ranges of 30 days, year to date, 1 year and all (`?range=`).

### 3.1 `components/table.tsx` — one new prop

`Th` and `Td` gain `collapse?: boolean` (default `false`). When true, append
`max-sm:hidden` to the cell's class. That is the whole change; every view
below composes it. Additionally, tighten base cell padding one notch on
phones: `pr-4` → `pr-3 sm:pr-4` on both `Th` and `Td` (six columns of
`pr-4` is 96 px of pure gutter at 390 px).

`Ledger` keeps `overflow-x-auto` untouched.

### 3.2 Dashboard holdings ledger (`routes/dashboard.tsx`)

Desktop: Holding · Account · Quantity · Price · Value · Weight.
**Mobile keeps: Holding · Value · Weight.**

- `Account` `Th`/`Td`: `collapse`. The account name is re-rendered inside the
  first cell as a mobile-only sub-line: `<span className="mt-0.5 block
  text-xs text-ink-faint sm:hidden">{row.account}</span>`, placed after the
  name row and before the stale/unvalued notes.
- `Quantity` and `Price` `Th`/`Td`: `collapse`, no replacement.
- `Value` and `Weight`: unchanged.

Why: on a phone this view answers "what do I own, what is each piece worth,
and how big is it in the whole." Value and weight are the answers; quantity
and unit price are the arithmetic behind them, and reading them on a 390 px
row helps nobody. Account survives as a sub-line because two holdings can
share a name across brokers and the row must stay unambiguous. Three columns
— one flexible, two right-aligned `tnum` — set comfortably at 390 px.

### 3.3 `components/holdings-ledger.tsx`

Desktop: Holding · Symbol · Quantity · [Cost] · Value · Weight, grouped in
Cards with subtotal headers.
**Mobile keeps: Holding · Value · Weight.**

- `Symbol` `Th`/`Td`: `collapse`. Symbol and currency chip fold into
  `HoldingCell` as a mobile-only note: inside the existing notes row
  (`flex flex-wrap gap-x-3`), prepend a `sm:hidden` fragment rendering
  `row.symbol` (`font-mono text-xs text-ink-soft`) and the `CurrencyChip`
  when present. When the row has no symbol, render only the chip; when
  neither exists, nothing — no `Dash` on mobile, absence is enough.
- `Quantity` `Th`/`Td`: `collapse`. The `×multiplier` annotation disappears
  with it — it qualifies a number that is no longer shown.
- `Cost` `Th`/`Td`: `collapse` (in addition to the `showCost` condition).
  Cost basis is an analysis column; the phone view is a composition view.
- Card padding: `px-5` → `px-4 sm:px-5` on `HoldingGroup`'s Card, and the
  same on the dashboard's and research's `Card className="px-5"`.
- Group header already `flex-wrap`s title against subtotal; unchanged.
- `QuietSection` (archived/closed) inherits all of this; unchanged itself.

Why: the group subtotal, each value, and each weight are what "Holdings"
means — composition inside each account or category. Identity details ride
under the name; input details wait for a larger screen.

### 3.4 Research list (`routes/research.tsx`, uses `table.tsx`)

Desktop: Company · Status · Checklist · Expected · Margin of safety.
**Mobile keeps: Company · Margin of safety.**

- `Status` `Th`/`Td`: `collapse`. The `StatusPill` is re-rendered inside the
  Company cell, mobile only: `<span className="mt-1.5 block sm:hidden">
  <StatusPill status={entry.status} /></span>`, before the tag chips.
- `Checklist` and `Expected` `Th`/`Td`: `collapse`, no replacement.
- `Margin of safety` header text is long for a narrow column: render
  `<span className="sm:hidden">Margin</span><span className="max-sm:hidden">
  Margin of safety</span>` inside the `SortLink` label position (pass a
  ReactNode label).

Why: margin of safety is the one number a value investor ranks ideas by — it
already encodes price against appraised value. Checklist score and expected
return are corroborating detail, and the full workup is one tap away on
`/research/:id`. Status is identity, so it travels with the name.

**FilterBar at mobile:**

- The `Form` gets `w-full sm:ml-auto sm:w-auto` (drops `ml-auto` below `sm`).
- Search input: `w-44` → `w-full sm:w-44`; wrap its `label` in `flex-1
  basis-full sm:basis-auto` so the search takes the first row alone, with the
  tag select and Apply sharing the second.
- Everything else already wraps.

### 3.5 `components/calendar-grid.tsx`

A seven-column month at 390 px yields ~52 px cells; truncated title pills
become confetti. The month grid's *meaning* is the shape of the month — when
events cluster — and dots preserve shape where titles cannot. Titles move to
a list.

**`MonthGrid` / `DayCell` at `max-sm`:**

- Weekday header cells render single letters on phones:
  `<span className="sm:hidden">{weekday[0]}</span>
  <span className="max-sm:hidden">{weekday}</span>` (M T W T F S S — the
  double S/T disambiguate by position, as on any wall calendar).
- `DayCell` container: `min-h-24` → `min-h-12 sm:min-h-24`; `p-1.5` →
  `p-1 sm:p-1.5`.
- The existing event pill list (`ul`) gets `max-sm:hidden`.
- New mobile-only dot row inside `DayCell`: `<p className="mt-1 flex
  flex-wrap gap-0.5 sm:hidden">` containing a `TypeDot` per event for the
  first **four** events; if there are more, the fourth position becomes
  `<span className="font-mono text-[9px] leading-none text-ink-faint">
  +{n − 3}</span>`. Done events render their dot inside a wrapper with
  `opacity-40`.
- Full bleed: the `section` gains `max-sm:-mx-5 max-sm:rounded-none
  max-sm:border-l-0` — the Shell's `main` has `px-5` below `md`, so this
  recovers 40 px and lets the hairline grid run edge to edge like a printed
  calendar. (The component keeps `border-t`; the right border of the last
  column sits on the screen edge, which is fine.)

**New mobile-only month list** — small component `MonthList` in
`calendar-grid.tsx`, rendered by `routes/calendar.tsx` directly under
`MonthGrid`, wrapped in `sm:hidden`. It reuses the `days` data already
loaded; no new fetch.

- Input: the same `readonly CalendarDayView[]`; render only days with
  `inMonth && events.length > 0`.
- Container: `<ul className="divide-y divide-hairline">`.
- Row per event (days with several events repeat the date cell empty after
  the first, like a ledger): `<li className="flex items-baseline gap-3 py-2">`
  - date: `<span className="tnum w-12 shrink-0 font-mono text-xs
    text-ink-faint">` — `day.label` padded with the weekday, e.g. `Tue 12`;
    empty `span` for repeats.
  - `<TypeDot type={event.type} />` inside a `shrink-0 self-center` wrapper.
  - title: `text-sm`, with `text-ink-faint line-through` when `event.done`.
- If the month has no events the list renders nothing; the route's existing
  `emptyMonthNote` already covers that case.

Why a list *and* a grid: the grid keeps the month's shape (clusters, quiet
weeks, today's ring); the list restores the titles the dots gave up. The
existing "Upcoming" section is not a substitute — it starts at today and
ignores the month being browsed.

`MonthNav`, `TypeFilter`, `TypeChip`, `UpcomingRow`: unchanged; they already
wrap and fit.

### 3.6 `components/charts.tsx`

**`Sparkline` becomes fluid.** Keep the `width`/`height` props as the
*coordinate space* (they already are — the path is computed against them) but
render:

```tsx
<svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none"
     className="h-16 w-full" role="img" aria-label="Trend">
  <path … vectorEffect="non-scaling-stroke" />
</svg>
```

`vector-effect: non-scaling-stroke` keeps the 1.75 px line crisp when the
viewBox stretches; `preserveAspectRatio="none"` lets it fill the card at any
width. Accept an optional `className` prop (default `"h-16 w-full"`) so the
dashboard call site (`width={280} height={64}`) needs no change and any
future small inline use can pass `"h-8 w-28"`.

**`Donut`**: unchanged — 148 px fits any phone. The *card* around it in
`routes/dashboard.tsx` changes: `flex items-center gap-8 p-6` →
`flex items-center gap-8 p-6 max-sm:flex-col max-sm:gap-5 max-sm:p-5`, and
the legend wrapper `flex-1` → `w-full flex-1`. Below `sm` the donut sits
centred above a full-width legend; the legend's `ml-auto` percentages keep
their right edge. Side-by-side at 390 px leaves the legend ~140 px, which
wraps category labels ugly — stacking is the honest layout.

**`DonutLegend`**: unchanged.

### 3.7 Route-level checks (already fine, verify only)

- `routes/holdings.tsx`: heading, stamp line, Total row, archived note all
  wrap or right-align correctly at 390 px once §3.3 lands. No changes beyond
  the Card padding note above.
- `routes/calendar.tsx`: add the `sm:hidden` `MonthList` (§3.5); everything
  else unchanged.
- `routes/research.tsx`: FilterBar changes (§3.4); everything else unchanged.
- `routes/dashboard.tsx`: donut card classes and ledger cells as above;
  Stat/Money at `text-2xl` `tnum` holds seven-figure RON values within 390 px.

---

## 4. Files touched (implementation map)

| File | Change |
|---|---|
| `app/routes/welcome.tsx` | new — the landing (§1) |
| `public/robots.txt` | new — `User-agent: *` / `Disallow: /` (§1.2) |
| `app/routes.ts` | register `route('welcome', 'routes/welcome.tsx')` among the public routes |
| `app/lib/session.server.ts` | anonymous request for exactly `/` (no cookie) redirects to `/welcome` (§1.2) |
| `app/components/error-page.tsx` | new — `ErrorPage` (§2.3) |
| `app/root.tsx` | replace scaffold `ErrorBoundary` body with the three branches (§2.4) |
| `app/components/table.tsx` | `collapse` prop on `Th`/`Td`; `pr-3 sm:pr-4` (§3.1) |
| `app/routes/dashboard.tsx` | ledger cell collapses + account sub-line; donut card stacking (§3.2, §3.6) |
| `app/components/holdings-ledger.tsx` | column collapses, symbol/chip fold-in, `px-4 sm:px-5` (§3.3) |
| `app/routes/research.tsx` | column collapses, pill fold-in, Margin label swap, FilterBar widths (§3.4) |
| `app/components/calendar-grid.tsx` | weekday letters, dot rows, cell sizing, full bleed, `MonthList` (§3.5) |
| `app/routes/calendar.tsx` | render `MonthList` under the grid, `sm:hidden` (§3.5) |
| `app/components/charts.tsx` | fluid `Sparkline` (§3.6) |

Untouched on purpose: `app.css` (no new tokens needed), `ui.tsx`,
`auth-layout.tsx`, `route-error.tsx`, `shell.tsx`, every auth route.

## 5. Acceptance checklist

1. Cookieless, `GET /` → 302 → `/welcome`; the page renders both colour
   schemes from tokens alone; `robots` meta is `noindex`;
   `GET /robots.txt` serves `Disallow: /`; deep link `GET /holdings` still →
   `/login?next=%2Fholdings`; stale cookie at `/` (including a suspended
   account's) still reaches `/login?ended=expired` with the cookie cleared.
2. Signed-in at `/`: active → dashboard. `/welcome` while active → 302 → `/`.
   A suspended account signing in → `/account-suspended`.
3. `GET /no-such-page` logged out and logged in: styled 404 page, correct 404
   status, Wordmark links home, no Shell, no scaffold text anywhere.
4. Thrown render error in production build: the 500 page, no stack; in dev:
   stack in the bordered mono block.
5. At 390 px: dashboard ledger and holdings groups show exactly three columns
   with no horizontal scroll; research shows two; calendar shows the letter
   header, dot cells, full-bleed grid, and the month list with titles; the
   donut stacks above its legend; the sparkline fills its card without a
   distorted stroke.
6. At ≥640 px everything renders byte-identical to today except the tightened
   `pr-3 sm:pr-4` (which restores `pr-4` at `sm` and up — so, identical).
7. Keyboard: `Ledger`'s focusable scroll container still works; the landing's
   tab order is header Sign in → Sign in button → ask link.

## 6. Deliberately rejected

- A marketing page in any form: pricing, testimonials, feature grids with
  icons, screenshots, "trusted by" — the product is not for sale and the page
  must not pretend otherwise.
- Reusing `AuthLayout`'s split panel for the landing (reads as a broken login)
  or for errors (too ceremonial for a 404).
- Unlabelled invented numbers anywhere. The specimen of §1.0 is the one place
  invented figures appear, and it says so in its kicker and its caption.
- Sharing `RouteErrorBoundary` with root — a bare Notice on an empty viewport
  is the current bug with better typography.
- Card-per-row transformations of the tables on mobile (duplicate markup,
  loses table semantics) — column collapsing plus first-cell fold-ins does
  the job inside the existing `<table>`.
- Horizontal scrolling as the *primary* mobile answer for any table — it
  survives only as the safety net already built into `Ledger`.
- Shrinking the month grid until titles fit (they never do at 55 px/column),
  or replacing it with an agenda only (loses the shape of the month).
- New fonts, breakpoints, colour ramps, dependencies, or a hamburger menu.
