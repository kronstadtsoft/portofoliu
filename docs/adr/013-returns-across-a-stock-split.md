# ADR-013 — A return is kept across a stock split

**Status:** Accepted (26 Dec 2026)
**Context owners:** Alexandru Adam

## Context

ADR-010 withholds the return of a holding after a stock split, because the split changes the
quantity held and not the trades before it. The council review of 26 December 2026 counted that as a
fault: one split removes the return, and the index comparison of ADR-011, for good.

## Decision

- Store the ratio of a split on the holding when the member answers it, in `splitRatios` beside
  `splitDecisions`. The market data keeps a split for about a month only.
- First read the trades as written. If they do not lead to the quantity held, read them again with
  each trade from before the latest split multiplied by its ratio, then the latest two, and so on.
  Amounts of money never change.
- State the return only when one of these readings leads to the quantity held.
- Withhold the return while a split waits for its answer, as before.

## Why

**Rewriting the stored trades** would make the calculation simpler. It lost because the trades are
the member's record of what a statement says, and an undone split would have to restore them.

**Always multiplying** would need no first reading. It lost because some brokers restate old trades
after a split, and a member who copies those would get no return.

## Consequences

- When a split is never answered and a later one replaces it in the market data, the quantity is
  already wrong. The trades can then agree with it, so the return is wrong too, where it used to be
  withheld.
- The day of a split is its UTC day. For a market that opens before midnight UTC, a trade on the day
  before the split counts as after it, and the return is withheld.
- A holding recorded after its split is never asked about, so its ratio comes from the market data
  only. Its return is withheld again once that drops the split. The older rows of `prices` still hold
  the ratio, so it can be read from there later.
- A split answered before this decision has no stored ratio. The market data fills it for as long as
  it keeps the split; after that the return stays withheld.
- A list that mixes old and restated units from before one split fits no reading, so no return
  is shown.
- This replaces the line on stock splits in the consequences of ADR-010.
