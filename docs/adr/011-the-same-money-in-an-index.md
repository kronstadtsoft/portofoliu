# ADR-011 — A holding is compared with the same money in an index

**Status:** Accepted (24 Dec 2026)
**Context owners:** Alexandru Adam

## Context

The council review of 24 December 2026 named a benchmark among the gaps that keep the product from a
10. The usual form is an index line beside the trend. Here the trend is net worth, which rises with
every deposit and holds property, cash and debts, so an index line beside it would credit savings to
investing. ADR-010 recorded dated purchases, sales and income, which make a fair comparison possible.

## Decision

- Compare one holding at a time, and only when its return can be stated. Each amount paid in buys
  the index on that day, each amount received is taken out of it, and what is left is valued on the
  day the return reaches. The index gets the same rate basis as the holding: money-weighted per year
  from one year on, plain before that.
- Show FTSE All-World, MSCI World, S&P 500 and the Romanian BET together, without a setting.
- Count dividends as reinvested. S&P 500 is its total return index. The other three are read from a
  fund that follows them (VWCE, IWDA, TVBETETF), because no free source was found that quotes them
  with dividends. The page says that the costs of the fund are included.
- Store ten years of daily closes, and of ECB rates from Frankfurter, in `market-history`: one row
  for each series, all of it written again every night by the housekeeping job in `apps/prices`.
- Leave an index out when it has no close within ten days before one of the dates, or within seven
  before the last one, or when it had less than was taken out of it before the last day. Once the
  holding is sold, so is the index; a dividend that comes later is cash.
- Keep the stored row when an answer is not a whole daily history: under five years, ending more
  than ten days ago, or with gaps like those of a weekly series.

## Why

**An index line on the net worth trend** is the usual form. It lost because it would be wrong for
every member who adds money.

**A row for each day** is the usual shape for prices. Yahoo's adjusted closes change backwards with
each dividend, so the whole series has to be written each time: about 20 writes a night this way
against about 40,000. The cost is that a comparison reads whole series, about 50 KB each.

**A paid index feed** would give the indexes without the costs of a fund. It lost on cost.

**A single index the member picks** needs a setting before the first answer. Four rows answer at once.

## Consequences

- Yahoo is now a source for closes as well as quotes, with the same risk as in ADR-004. When it
  fails, the rows of the night before stay, and an index disappears from the page after seven days.
- A holding bought before the stored history has no comparison.
- The S&P 500 row has no costs in it and the other three have.
- A holding that did far better than the index, and was partly sold, can take out more than the
  index had. From there on the comparison would be a debt that gains when the index falls, so the
  index is left out, and the page says when that happens.
- The whole portfolio is not compared. It would need the trades of every holding.
