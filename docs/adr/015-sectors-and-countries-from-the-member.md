# ADR-015 — The sectors and countries of a holding come from the member

**Status:** Accepted (27 Dec 2026)
**Context owners:** Alexandru Adam

## Context

The council review of 26 December 2026 named analysis by sector and country among the gaps. The
ledger knows the kind and the currency of a holding, and neither says what a fund owns: a world fund
priced in euros is mostly American companies.

The quote sources in use answer with prices. None of the answers the app reads carries the country
of a company or the parts of a fund. Funds publish both on their own pages, in a different format
for each house.

## Decision

- Store two optional lists on a holding, `sectors` and `countries`: percentages by a fixed sector
  name and by ISO 3166-1 country code. What is missing from 100 is not known.
- The member writes them, by picking one for a stock or pasting the published list of a fund. A
  connected assistant can write them too, through `upsert_holding`.
- Count stocks, ETFs and funds, by their value today. Show the part that nobody described as its
  own row, and name the holdings behind it.
- A symbol held in two places needs to be described once. The second holding borrows the lists until
  the member writes a different one for it.

## Why

**Yahoo's profile and fund pages** have sectors, though no country weights for funds. They sit
behind an undocumented session check, which the quote endpoint in use does not need. A fault there
would show as a wrong picture of the portfolio, not as an old price.

**The listing of a share as its country** needs no input. It lost because it is wrong for many: a
share listed in Amsterdam can be a company from anywhere.

**A paid data feed** would fill everything in. It lost on cost, as in ADR-011.

## Consequences

- The page is empty until the member describes a holding, and says so.
- The weights of a fund drift, and nothing refreshes them. The app does not say how old they are.
- A new symbol on the same holding keeps the lists, since most such edits correct a symbol and
  deleting what the member wrote would cost more. The member changes them when the fund changed.
- A source can fill the same fields later without a change to what is stored.
- Sector names are the app's own eleven. Lists that split sectors another way have to be mapped by
  the member.
