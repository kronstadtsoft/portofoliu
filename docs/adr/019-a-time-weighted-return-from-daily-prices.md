# ADR-019 — A time-weighted return, from stored daily prices

**Status:** Accepted (28 Dec 2026)
**Context owners:** Alexandru Adam

## Context

ADR-014 states one money-weighted return since the first purchase. It says what the member earned,
and that depends on when the money went in, so it cannot be set beside a fund or an index over the
last month or year. The council review of 27 December 2026 named a time-weighted return, periods and
a performance chart as a gap. ADR-014 left them out because the value of the portfolio on the day of
each deposit was not stored.

This replaces that reason in ADR-014. The return it states stays, and stays first.

## Decision

- Store the daily close of each symbol that a member holds or held, for ten years, in
  `price-history`: one row for each symbol, written again as a whole each night. Yahoo is the
  source, as in ADR-011. The closes count later splits and leave dividends in the price.
- Work out the value of each day from the recorded trades and those closes, at the ECB rate of that
  day. Purchases count from the start of their day, sales, income and fees at its end. What one
  holding was sold for and another bought with on the same day moves nothing. Income and fees that
  come after the last sale count on the day of that sale. The growth of each day is multiplied with
  the next.
- State it for one and three months, this year, one, three and five years, and from the start, and
  each index of ADR-011 over the same days. A period that starts before the first purchase is left
  out. From about a year on, state it per year too.
- Start over after more than ten days with nothing held. Once everything is sold, state only the
  whole, up to that day.
- Count a holding only when its own return can be stated (ADR-014), it has a price symbol with a
  close from the last ten days, and its trades were made near the close of their day: each between
  0.7 and 1.43 times it, and the middle one between 0.85 and 1.18 times it. Name the others.
- Let a member read the rows of their own symbols only.

## Why

**The nightly net worth** is stored already. It lost for the same reason as in ADR-014: it holds
property, cash and debts, and it starts when the member joined.

**Asking Yahoo when the page opens** would store nothing. It lost because one page would make a
request for each holding, and Yahoo limits how many it answers.

**Hand-written values between two dates** would let property count. It lost because the days between
would be invented, and one flat can be most of the portfolio.

**Counting only the days with a trade** needs less data. It lost because the chart needs every day.

## Consequences

- A new holding joins the figures after the next night. So does everyone's history after the first
  release.
- The check on trade prices keeps out a holding that was split after its last sale, which nothing
  else would notice. A stock dividend of less than about one for six is too small for it to see. It
  also keeps out units received for free or far below the price.
- A dividend counts on the day it was recorded, and the price fell some weeks before, on the
  ex-dividend day. A short period can show the fall and not the dividend.
- Dividends that nobody recorded make the figure lower than the index, which counts its own.
- Gold by the ounce and Romanian government bonds have no daily closes at Yahoo, so they are left
  out.
- The page reads a whole series for each symbol, about 50 KB each.
- A run asks for at most 250 symbols, and stops when Yahoo refuses more. Half of them are kept for
  symbols that have a history, so new ones without an answer cannot hold up the rest.
