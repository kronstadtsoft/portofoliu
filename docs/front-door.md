# The front door — design spec

The landing page, the error pages, and how the dense views behave on narrow screens. The
code is in `apps/web/app/`: `routes/welcome.tsx`, `components/specimen.tsx`,
`lib/categories.ts`, `root.tsx`, `components/error-page.tsx`, `components/table.tsx`,
`components/calendar-grid.tsx` and `components/charts.tsx`. Every class named here is built
from the tokens in `apps/web/app/app.css`. Nothing here adds a font, a dependency, a colour
ramp or a second visual language.

---

## 1. The landing page

### 1.1 Posture

Portofoliu is a personal instrument, and its public face is a **title page**: wordmark, a
statement of what the volume contains, two doors, a colophon. It must not read as marketing,
because nothing is for sale, and it must not read as a placeholder, because members arrive
here and should find the same care they find inside.

Most visitors are strangers. Registration is open ([ADR-003](adr/003-open-registration.md)),
the page is indexed, and a member with a live session never sees it (`/welcome` redirects
them to `/`). So the page has to show a stranger, without scrolling, what the product is, that
it is free, and where to sign up.

One fact the page must get right: Portofoliu is multi-tenant. Every account receives **its
own empty ledger**, and no account can see any other's, the owner's included. The page
therefore:

- says plainly what the site is and who it is for;
- says that anyone 18 or older may sign up, and that signing up opens an empty ledger of
  one's own;
- never implies that an account grants a view into anyone else's ledger;
- shows no figure that could be taken for a real one. The one place figures appear is the
  specimen (§1.5), which is labelled as invented in its kicker and its caption.

### 1.2 Route and mechanics

- `/welcome` is a public route, outside the `authed.tsx` layout.
- An anonymous visitor to exactly `/` is sent to `/welcome` (`anonymousUrl` in
  `lib/session.server.ts`). A deep link keeps going to `/login?next=…`, because someone
  following a deep link already knows where they are going.
- "Anonymous" means **no session cookie at all**. A visitor whose cookie is stale, including a
  suspended account whose sessions were ended, goes to `/login?ended=expired` with the cookie
  cleared. Signing in again is what tells a suspended account it is suspended, at
  `/account-suspended`.
- The `/welcome` loader redirects an active member to `/`. Anyone else may view the page.
- Meta comes from `publicPageMeta` in `lib/seo.ts`: title, description, canonical URL, Open
  Graph and the share image. The page also carries JSON-LD (`Organization`, `WebSite`, and a
  `SoftwareApplication` offered at price `0`).
- `/welcome`, `/assistants`, `/privacy` and `/terms` are the indexable pages
  (`lib/indexing.ts`). `/robots.txt` and `/sitemap.xml` are generated from that list.

### 1.3 Structure and layout

One centred column (`mx-auto w-full max-w-2xl px-6`). Not the split panel of `AuthLayout`:
that is the auth family's device, and reusing it would make the landing look like a login page
missing its form.

```
┌──────────────────────────────────────────────┐
│ Wordmark                          Sign in    │  header
├──────────────────────────────────────────────┤
│  PRIVATE · FREE · WORKS WITH CLAUDE …        │  hero
│  A ledger of one’s own.                      │
│  [lede]                                      │
│  [ Sign up free ] [ Sign in ]                │  the doors
│  [reassurance line]                          │
│  ▐████████▌▐██████▌▐███▌▐██▌                 │  allocation strip
│  · Stocks and funds · Property · Gold · Cash │
├──────────────────────────────────────────────┤
│  SPECIMEN LEDGER · INVENTED FIGURES          │  specimen and
│  [total, donut, legend, ledger]              │  assistant exchange
│  WITH AN ASSISTANT · INVENTED                │
├──────────────────────────────────────────────┤
│  WHAT IT RECORDS      RESEARCH NOTES         │  four passages,
│  CLAUDE AND CHATGPT   JOINING AND LEAVING    │  two columns (stacked on phones)
├──────────────────────────────────────────────┤
│  [ Sign up free ] [ Sign in ]                │  the doors again
├──────────────────────────────────────────────┤
│  PRIVATE · EST. 2026 · …   Nothing here is   │  colophon
│                            financial advice. │
└──────────────────────────────────────────────┘
```

- **Header.** `<Wordmark />` on the left; on the right a text link **Sign in** to `/login`,
  for a member whose session has lapsed.
- **Hero.** Kicker, headline (`font-display`, `text-4xl` rising to `md:text-6xl`), lede.
- **The doors.** A primary `ButtonLink` **Sign up free** to `/signup` and a quiet
  `ButtonLink` **Sign in** to `/login`, with the reassurance line under them. Both are above
  the fold at 390×844 and at 1280×850. They appear again after the passages.
- **Four passages.** A kicker (`<h2>`) and a paragraph each, laid out
  `grid gap-10 sm:grid-cols-2 sm:gap-8`. **No icons and no card borders**: they are passages
  of prose, not feature cards, and that is what keeps them on the title-page side of the line.
  The assistant passage carries one link, to `/assistants`.
- **Colophon.** `<Colophon />` from `components/shell.tsx` on the left, the advice disclaimer on
  the right. The root layout puts the studio credit under every page, and page layouts use
  `flex-1`, not `min-h-dvh`, so a short page and the credit fit in one viewport.

### 1.4 Copy

Every string on the page, as `welcome.tsx` and `specimen.tsx` render it. Change it there, then
here.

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
| Strip labels | `Stocks and funds` · `Property` · `Gold` · `Cash` |
| Specimen kicker | `Specimen ledger · invented figures` |
| Specimen caption | `Every member’s ledger starts empty. This one is made up, to show the shape.` |
| Assistant exchange label | `With an assistant · invented` |
| Passage 1 kicker | `What it records` |
| Passage 1 | `Shares, ETFs and funds, Bucharest-listed stocks, bonds, crypto and gold, in 30 currencies. Listed prices refresh every 15 minutes from public sources. Property, cash and debts you value by hand. A figure no refresh has confirmed is marked stale, and a holding that cannot be valued says why.` |
| Passage 2 kicker | `Research notes` |
| Passage 2 | `Before you buy, write a note: a thesis, a checklist, a value per share, and the margin between that value and today’s price. Notes record your reasoning. They are not recommendations.` |
| Passage 3 kicker | `Claude and ChatGPT` |
| Passage 3 | `Connect Claude, ChatGPT or another assistant that supports MCP, then tell it what you own and owe. It records holdings, debts, accounts, research notes and price alerts for you. It reads your ledger and no other, and it cannot move money. Disconnect it in Settings at any time.` |
| Passage 3 link | `How to connect an assistant` → `/assistants` |
| Passage 4 kicker | `Joining and leaving` |
| Passage 4 | `Anyone 18 or older can join. Enter your email address, then set a password from the link we send. You start with an empty ledger. To leave, download a copy of everything in Settings, then delete your membership there.` |
| Colophon left | `Private · Est. 2026 · AI assistants · Privacy · Terms` |
| Colophon right | `Nothing here is financial advice. It is a record.` |

Notes on the copy:

- The headline states the tenancy model in five words: the ledger you get is yours alone.
- The lede ("no other member can see your ledger"), passage 3 ("It reads your ledger and no
  other") and passage 4 ("You start with an empty ledger") each carry the multi-tenancy fact,
  so no stranger can read the page and believe they are asking for access to someone else's
  records.
- Every claim in the copy must stay true of the code: 30 currencies (`CURRENCY_CODES`), a
  15-minute refresh (the `portfolio-prices` cron), the age limit (`MINIMUM_AGE`), one email at
  signup. Change the copy in the same change that makes one of them false.
- **The colophon's advice disclaimer is doing legal work as well as tonal work**, on an
  investment-adjacent site. Do not cut it.

### 1.5 The allocation strip and the specimen

**The strip** is a horizontal bar of four coloured segments with plain labels beneath: the
dashboard's donut flattened into a rule, in the interior's own palette, carrying **no
figures**. Its proportions are fixed in `ILLUSTRATIVE_STRIP` (`lib/categories.ts`: equities
44, property 32, gold 14, cash 10). They are proportions of an idea, not data, so no
percentage is printed and the bar is `aria-hidden`. The label row is real text and stays
readable to screen readers as a list of asset classes. The labels use the dot idiom of
`DonutLegend` and `TypeDot`.

**The specimen** (`components/specimen.tsx`) is the dashboard's own components (`Money`,
`Donut`, `DonutLegend`, `Ledger`) fed by a fixed set of five invented holdings: a flat, its
mortgage shown as owed, an equity ETF, savings and gold. Because it is built from the live
components, it cannot drift from what a member sees inside. It holds no link or control, so
nothing in it can be focused. A phone shows the total and three rows. Under it, two invented
lines in mono show what talking to the ledger through an assistant is like.

**Colours.** The strip, the specimen's donut and the share image all take their colours from
one map, `CATEGORIES` in `lib/categories.ts` (§3.4).

### 1.6 Dark mode, motion, accessibility

- Every colour is a token; `light-dark()` handles both schemes. The strip's `gap-px` seams
  show `bg-paper`, the same mechanism as the calendar grid's hairlines.
- No animation, no scroll effects, no parallax. The only motion is the existing hover
  transition idiom.
- Landmarks: a skip link, `<main>`, one `<h1>` (the headline). Passage kickers are `<h2>`
  styled as kickers. The strip is hidden from assistive technology.
- Tab order: skip link → header *Sign in* → *Sign up free* → *Sign in* → the passage link →
  *Sign up free* → *Sign in* → the colophon links. The specimen holds nothing focusable.

---

## 2. Error states

`components/route-error.tsx` (`RouteErrorBoundary`) renders a `Notice` inside the signed-in
shell. The sidebar and navigation survive there, so a quiet notice in the content column is
right.

The root `ErrorBoundary` in `root.tsx` catches everything that never reaches a route boundary,
above all **every 404 for an unmatched URL**. It renders with no shell, so it needs a page, not
a notice: a bare `Notice` alone on an empty viewport looks like a broken template. It uses
`ErrorPage` (`components/error-page.tsx`): the wordmark as a plain anchor to `/`, a kicker with
the status code, a display title, a note, and a footer of links. The wordmark is a plain `<a>`,
not a router `Link`, because the boundary must not depend on router context that may itself
have failed. Anonymous visitors reach `/welcome` from `/` by the §1.2 redirect, and members
reach the dashboard, so one link serves both.

| Case | Code | Title | Note | Footer |
| --- | --- | --- | --- | --- |
| 404 | `404` | `There is no page here` | `There is nothing at this address. The link may be mistyped, or the page may have been removed.` | `To the front page` |
| 503 | `503` | `Your ledger is out of reach` | The response's own text, or the 500 note | `Try again` · `The front page` |
| Any other error response | the status | `That request was refused` | The response's own text, or "The server refused this request without saying why. Go back and try again. If it keeps happening, write to" the support address | `To the front page` |
| Anything thrown | `500` | `This is on us` | "The page failed while it was being built. Nothing you did caused it, and nothing was changed. Reload in a moment. If it keeps failing, write to" the support address | `Try again` · `The front page` |

`Try again` is a same-URL anchor (`href=""`), so it reloads without client JavaScript. In
development only, the 500 page shows the stack in a bordered mono block; never in production.
"This is on us" is the same title `AuthErrorBoundary` uses: the product admits fault in the
same words everywhere. Status codes still come from React Router; the boundary changes only
the presentation.

---

## 3. Narrow screens

The shell swaps the sidebar for a horizontally scrolling nav below `md`; stat grids stack
below `sm`; page headings, filters and tabs wrap. The work below is for the tables, the month
grid and the charts.

**Governing principle.** On a narrow screen a view keeps the columns that answer its question
and folds identity details into the first cell. Input detail (quantities, unit prices, cost
bases) leaves the narrow view entirely; it is one breakpoint away on a laptop, and always in
the edit forms. Horizontal scrolling stays as a safety net for unforeseen content, but no view
is *designed* to need it.

### 3.1 Two collapse points

`Th` and `Td` in `components/table.tsx` take `collapse?: 'sm' | 'lg'`, which hides the cell
below that breakpoint (`max-sm:hidden` or `max-lg:hidden`). Inside the signed-in shell the
208 px sidebar leaves a 768–1023 px screen too little room, so most secondary columns collapse
below `lg` and fold into the first cell with `FOLDED.lg`. Value and Weight are visible at every
width from 320 px, and no ledger scrolls sideways at 320, 390, 768, 900, 1000 or 1280 px.

`Ledger` keeps `overflow-x-auto`, and becomes a focusable, named region only while its table
actually overflows, so the safety net is not a tab stop when it is not needed.

### 3.2 The tables

- **Dashboard holdings** (`routes/dashboard.tsx`): Holding · Account · Quantity · Price ·
  Value · Weight. Below `lg`: Holding · Value · Weight, with the account folded under the
  name, because two holdings can share a name across brokers and the row must stay
  unambiguous.
- **Holdings** (`components/holdings-ledger.tsx`): one fixed-layout table for the whole page.
  Each account or category is a `<tbody>` headed by a row with the group name (`<h2>`) and its
  signed subtotal in the Value column, under one sticky header. Column widths sit on the header
  cells, so figures align down the whole page. Below `lg`, everything but the name, Value and
  Weight collapses; the symbol and currency fold under the name.
- **Research** (`routes/research.tsx`): Status, Checklist, Expected and Vs zone collapse below
  `lg`, Price below `sm`. Margin of safety stays at every width: it is the one number a value
  investor ranks ideas by, and the full workup is one tap away on `/research/:id`.

**Owed amounts are negative.** `Money` takes `owed` and prints a liability as a negative with
U+2212; every negative figure uses U+2212.

### 3.3 The calendar

A seven-column month at 390 px gives cells of about 52 px, where title pills become confetti.
The grid's meaning is the shape of the month, when events cluster, and dots keep that shape
where titles cannot. So below `sm`:

- the weekday header shows single letters;
- each day cell shows a `TypeDot` per event for the first few events, then a `+n` count, with
  done events faded; the title list is hidden;
- the grid runs full bleed, edge to edge;
- `MonthList` (`components/calendar-grid.tsx`), rendered by `routes/calendar.tsx` under the
  grid, lists the month's events with their dates and titles, reusing the data already loaded.

The grid keeps the month's shape and the list restores the titles. The "Upcoming" section is no
substitute: it starts at today and ignores the month being browsed.

Expected dividends (`lib/expected-dividends.server.ts`) are estimates, so they never look like the
member's own events: a ring for the dot, a dashed edge, and a list of their own with "around" before
the day. Each opens the event form with the holding filled in. An ex-dividend event of the same
share, in whichever account, replaces the nearest estimate within 45 days, or within half the usual
time between two dividends when that is shorter. The calendar link, the phone app and the
`list_calendar` tool leave estimates out. Announced dates and results days need a source that allows
showing them to members; the free ones checked in December 2026 do not.

### 3.4 Charts and the category palette

- **The trend** is `TrendLine` (`components/charts.tsx`): points placed by date, so a missing
  day is a straight stretch rather than a false dip, labelled with its figures, with ranges of
  30 days, year to date, one year and all (`?range=`).
- **The donut** is 168 px and fits any phone. Below `sm` its card stacks the donut above a
  full-width legend, because side by side at 390 px the legend wraps its labels.
- **One category palette.** `CATEGORY_KINDS` in `@portfolio/shared` maps holding
  kinds to seven categories, and `CATEGORIES` in `lib/categories.ts` gives each a fixed `--color-cat-*` token: Stocks and funds (stock, ETF, fund) `cat-1`,
  Gold `cat-2`, Bonds `cat-3`, Property `cat-4`, Other `cat-5`, Cash `cat-6`, Crypto `cat-7`. The
  donut, its legend, the landing strip and the share image all read it. The tokens keep every
  pair apart under protan, deutan and tritan simulation, with at least 3:1 contrast against
  the surface in both schemes. The legend is a table with each category's amount and share and
  is the chart's text alternative; the donut is hidden from assistive technology.

---

## 4. Acceptance checklist

1. Without a session cookie, `GET /` → redirect to `/welcome`. A deep link such as
   `GET /holdings` → `/login?next=%2Fholdings`. A stale cookie at `/`, a suspended account's
   included, → `/login?ended=expired` with the cookie cleared.
2. An active member: `/` renders the dashboard; `/welcome` → redirect to `/`. A suspended
   account signing in → `/account-suspended`.
3. `/welcome` renders in both colour schemes from tokens alone. *Sign up free* and *Sign in*
   are above the fold at 390×844 and 1280×850. `/robots.txt` allows the indexable pages and
   names the sitemap.
4. Every figure on `/welcome` sits inside the specimen or the assistant exchange, both labelled
   as invented.
5. `GET /no-such-page`, signed in or not: the styled 404 page with a 404 status, the wordmark
   links to `/`, no shell, no scaffold text.
6. An error thrown while rendering, in a production build: the 500 page with no stack. In
   development: the stack in the bordered mono block.
7. At 320, 390, 768, 900, 1000 and 1280 px no ledger scrolls sideways, and Value and Weight
   stay visible. At 390 px the calendar shows the letter header, dot cells, the full-bleed
   grid and the month list with titles; the donut stacks above its legend.
8. Keyboard: the landing's tab order is as in §1.6; a `Ledger` is a tab stop only while it
   overflows.

## 5. Deliberately rejected

- A marketing page in any form: pricing tables, testimonials, feature grids with icons,
  "trusted by" rows. Nothing is for sale and the page must not pretend otherwise.
- Product screenshots: they go stale, can leak the shape of real data, and weigh the page
  down. The specimen, built from the live components, replaces them.
- Unlabelled invented figures anywhere.
- An illustration or photography: a third visual language the product does not speak.
- Reusing `AuthLayout`'s split panel for the landing (reads as a broken login) or for errors
  (too ceremonial for a 404).
- Sharing `RouteErrorBoundary` with the root boundary: a bare notice on an empty viewport.
- Card-per-row tables on phones (duplicate markup, lost table semantics). Collapsing columns
  and folding details into the first cell does the job inside the existing `<table>`.
- Horizontal scrolling as the *primary* answer for any table on a narrow screen.
- Shrinking the month grid until titles fit (they never do at about 55 px a column), or
  replacing it with an agenda only (loses the shape of the month).
- New fonts, breakpoints beyond `sm` and `lg` for the tables, colour ramps, dependencies, or a
  hamburger menu.
