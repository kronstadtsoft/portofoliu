# ADR-016 — A dividend is suggested, and the member confirms it

**Status:** Accepted (27 Dec 2026)
**Context owners:** Alexandru Adam

## Context

ADR-010 leaves every dividend to the member. Income and returns are wrong for whoever forgets one.
The price request that runs already can also carry the dividends of the last month: the ex-dividend
day and the amount for one share. It has no day of payment and no future dates.

## Decision

- Ask Yahoo for dividends in the same request as the price and the splits. Store the latest one on
  the price row, and carry it for 100 days, because the money often comes weeks after the day.
- Show a dividend to record for each open, price-fed holding that existed before the day and has no
  dividend transaction since. The estimate is the amount for one share times the units held when
  the day began, which is the quantity of now with later trades taken back.
- Record nothing by itself. The form opens with the estimate, and the member writes what arrived.
- The member can skip one. The holding stores the latest skipped day.

## Why

**Recording it automatically** would need no work from the member. It lost because the estimate is
before tax and without the day or currency of the payment, so the ledger would hold figures that
nobody received.

**A source with payment days and future dates** would allow a real calendar. The ones found need a
key and a paid plan, or terms that ADR-004 already lists as a risk for the fallback alone.

## Consequences

- For a price in pence, Yahoo gives some dividends in pence and some in pounds. Those are shown
  without an amount. So is a dividend in another currency than the price, one above half the price,
  one from before a later split, and one whose price has since changed currency.
- Only the latest dividend of each symbol is kept. A holding that pays each month shows one at a
  time, and a late payment of an earlier month hides the next one.
- A holding whose price came from another source while the dividend was in Yahoo's month never shows
  it.
- A sold holding is not reminded, even when it is still owed a dividend.
