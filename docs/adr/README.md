# Architecture decision records

Decisions that shaped this codebase, with the reasoning as it stood at the time.

An ADR records one decision, the pressure behind it and what it commits the project to. Read the
ones that touch the part of the code you are changing before you change it.

## Write one when

- Choosing between architectures, frameworks, platforms or providers
- The decision has a legal, regulatory or accessibility consequence
- Reversing it later would be expensive
- Superseding an earlier ADR

**Do not** write one for an implementation choice inside an already-decided architecture. An ADR per
pull request is noise, and noise is what stops the set being read.

## Rules

- File name `NNN-kebab-title.md`, numbered sequentially. Never renumbered, never deleted.
- Copy [000-template.md](000-template.md).
- **Status** carries a date. One of `Proposed`, `Accepted`, `Superseded by ADR-NNN`, `Deprecated`.
- **Supersede, do not edit.** An accepted ADR is a record. A changed decision gets a new ADR and the
  old one is marked, not rewritten — a silently-edited ADR teaches the reader nothing about how the
  thinking moved.
- Review and approval is the pull request, like every other document.

ADRs 001 to 005 predate the public repository. They cite internal documents and ticket ids that
are not published here. They stay as written, because a record is not edited. For how personal
data is handled today, read the published privacy notice (`/privacy`, source in
[`apps/web/app/routes/privacy.tsx`](../../apps/web/app/routes/privacy.tsx)).

## Index

| ADR | Decision | Status |
|---|---|---|
| [001](001-mcp-registry-namespace-and-serving-domain.md) | Publish the MCP server as `ro.kronstadtsoft/patrimoniu`, served from `mcp.kronstadtsoft.ro` | Superseded by ADR-002 (12 Aug 2026) |
| [002](002-mcp-registry-namespace-on-the-product-domain.md) | Publish the MCP server as `app.patrimoniu/patrimoniu`, served from `mcp.patrimoniu.app` | Superseded by ADR-005 (3 Dec 2026) |
| [003](003-open-registration.md) | Anyone may register; a confirmed address is the only gate | Accepted (17 Oct 2026) |
| [004](004-cnbc-replaces-stooq.md) | CNBC replaces Stooq as the quote fallback | Accepted (18 Oct 2026), interim |
| [005](005-rename-to-portofoliu.md) | Rename the product to Portofoliu, served from `portofoliu.app` | Superseded by ADR-008 (18 Dec 2026) |
| [006](006-isolate-the-nightly-backup-in-its-own-worker.md) | Run the nightly backup in its own worker | Accepted (18 Dec 2026) |
| [007](007-payload-on-workers-with-d1-and-r2.md) | One CMS worker on Payload, D1 and R2 holds the ledger | Accepted (18 Dec 2026) |
| [008](008-five-hosts-and-the-registry-listing.md) | Five hosts on `portofoliu.app`, and the registry listing in `server.json` | Accepted (18 Dec 2026) |
| [009](009-native-mobile-app-in-expo.md) | Native iOS and Android app in Expo (`mobile/`) over `apps/web`'s mobile API | Accepted (20 Dec 2026), challenged sign-in changed by ADR-012 |
| [010](010-transactions-beside-the-holding.md) | Record transactions beside the holding, which stays the source of what is owned | Accepted (24 Dec 2026) |
| [011](011-the-same-money-in-an-index.md) | Compare a holding with the same money in an index | Accepted (24 Dec 2026) |
| [012](012-human-check-inside-the-app.md) | Show the sign-in human check inside the app; replaces the browser hand-off in ADR-009 | Accepted (26 Dec 2026) |
| [013](013-returns-across-a-stock-split.md) | Keep the return of a holding across a stock split; replaces that consequence in ADR-010 | Accepted (26 Dec 2026) |
| [014](014-a-return-for-the-whole-portfolio.md) | State one return for all holdings that explain themselves, with the same money in an index; replaces that consequence in ADR-011 | Accepted (26 Dec 2026) |
| [015](015-sectors-and-countries-from-the-member.md) | Take the sectors and countries of a holding from the member, not from a price source | Accepted (27 Dec 2026) |
| [016](016-dividends-the-member-confirms.md) | Remind the member of a dividend with an estimate, and record only what they confirm | Accepted (27 Dec 2026) |
| [017](017-a-code-at-the-session-store.md) | Optional two-step sign-in, checked where every session is made | Accepted (27 Dec 2026) |
| [018](018-price-alerts-through-apple-and-google.md) | Send price alerts to phones straight through Apple and Google, off until the member turns them on | Accepted (27 Dec 2026) |
| [019](019-a-time-weighted-return-from-daily-prices.md) | State a time-weighted return over periods from stored daily prices; replaces the reason against it in ADR-014 | Accepted (28 Dec 2026) |
| [020](020-expected-income-from-past-dividends.md) | Estimate the income of the next twelve months from the dividends of the last year | Accepted (28 Dec 2026) |
| [021](021-the-website-in-romanian.md) | Put the website in Romanian, with the English text as the key of its translation | Accepted (28 Dec 2026) |
| [022](022-entries-in-several-currencies.md) | State the return of a holding with entries in several currencies, at the rate of each day; replaces the lines on one currency in ADR-010 | Accepted (1 Jan 2027) |
| [023](023-alert-emails-in-the-members-language.md) | Store the language of the price alert emails with the member; replaces the line on emails in ADR-021 | Accepted (2 Jan 2027) |
| [024](024-summary-and-drift-emails-on-request.md) | Send a summary or a drift by email only to a member who switches it on | Accepted (2 Jan 2027) |
