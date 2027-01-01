# ADR-022 — A holding can have entries in several currencies

**Status:** Accepted (1 Jan 2027)
**Context owners:** Alexandru Adam

## Context

ADR-010 shows a return only when every amount of a holding is in one currency, and refuses a purchase
in another currency than the recorded cost. People who move a share between brokers, or whose broker
pays dividends in the currency of the share, have such holdings. The council review of 1 January 2027
named it as a gap. ADR-011 has since added the daily rates of each supported currency.

## Decision

- State the return of a holding in the currency of its first purchase. Convert each amount in another
  currency at the rate of its own day, as the return of the whole portfolio already does, and say so
  beside the figures.
- Withhold the return when the rate of one of those days is not stored.
- When a purchase in another currency changes a holding, add it to the cost at the rate of its day.
  The entry keeps the amount and currency that were paid. Without a stored rate, refuse it as before.

## Why

**One return for each currency** needs no rates. It lost because a sale in one currency of units that
were bought in another belongs to neither.

**The member types the rate** is exact where the broker gives one. It lost because it asks for a
figure that most members would have to look up. A member who has it can still enter the amount in the
currency of the cost.

## Consequences

- The rate of a central bank differs slightly from what a broker charged. The return and the cost
  carry that difference.
- The series go back ten years. Older entries in a second currency still leave the return out.
- A change between the currencies is part of the gain.
- This replaces the lines on one currency in the decision of ADR-010.
