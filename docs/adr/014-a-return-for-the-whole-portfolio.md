# ADR-014 — One return for all holdings that explain themselves

**Status:** Accepted (26 Dec 2026)
**Context owners:** Alexandru Adam

## Context

ADR-011 compares one holding at a time with an index and leaves the whole portfolio out, because
that "would need the trades of every holding". Since then a member can import a history of trades
from a file, so the trades of every holding are within reach. All three members of the council of
26 December 2026 named a return for the whole portfolio as a gap.

This replaces the last consequence of ADR-011. The rest of ADR-011 stands.

## Decision

- Count each holding whose own return can be stated (ADR-010, ADR-013), closed ones included, and
  name each one that is left out, with the reason. Debts, and cash without a recorded purchase, are
  not counted and not named.
- Convert each amount to the base currency at the ECB rate of its own day, from the series that
  ADR-011 stores. The value of today uses the rate that net worth uses.
- State the rate as for one holding: money-weighted per year from one year on, and before that the
  total gain on everything bought.
- Put all the amounts, on the same days, into each index of ADR-011.
- Show what each holding added, in the base currency.
- Give the same figures to the assistant as `portfolio_return`.

## Why

**Net worth from day to day** is stored already and needs no trades. It lost because it rises with
every deposit and holds property, cash and debts, as ADR-011 says of the trend.

**A time-weighted return** is what funds publish. It needs the value of the portfolio on the day of
each deposit, and those values are not stored for days before the member joined.

**A return only when every holding is complete** would never mislead by a gap. It lost because one
old holding without its purchases would hide the figure for good. Naming what is left out keeps the
figure honest.

**Today's rate for every amount** needs no history. It lost because it hides what the member gained
or lost on the currency itself.

## Consequences

- The return of a holding in another currency differs from the one on its own page, which is in the
  currency of its trades.
- Before one year, money that was sold and invested again counts twice in what was bought, so the
  plain rate is lower than on the money the member put in. The page says that earlier sales count.
  The index is measured the same way, so the comparison is fair.
- A trade older than the stored rates (ten years), in a currency other than the base one, leaves its
  holding out.
- When the rates cannot be read and one is needed, the page fails rather than leave holdings out.
- Money from a good sale that is invested again some days later can take out more than an index had,
  and that index is then left out. When no index is left, the page says why.
- An old price or value counts, and the page and the assistant say how many holdings have one.
- The page reads every transaction of the member.
