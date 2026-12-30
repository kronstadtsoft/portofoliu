# ADR-020 — Expected income, from the dividends of the last year

**Status:** Accepted (28 Dec 2026)
**Context owners:** Alexandru Adam

## Context

The ledger shows the income of the last twelve months, as recorded. It does not say what the
holdings bring from here on, or how that compares with what they cost. The council review of
27 December 2026 named a dividend forecast and yield on cost as a gap. ADR-016 found no free source
with future dividends. The request of ADR-019 for daily prices can also carry ten years of past
ones.

## Decision

- Ask for the dividends in the nightly request for the daily prices, and store them beside the
  closes of their symbol, in `price-history.payouts`.
- Estimate the next twelve months as the dividends of the last year for one unit, times the units
  held now, in the base currency at today's rate and before tax. Say each time that it is an
  estimate.
- Count the dividends of one year back from the latest one, not from today, so that a dividend that
  is a few weeks late does not lower the figure. The usual number in a year, from the last three
  years, sets how much shorter than a year the count is, so that a moved day does not count twice.
  When the next one is more than 45 days late, count
  the holding as one that does not pay.
- For a holding without known dividends, such as a bond or a deposit, take the income that the
  member recorded in the last twelve months.
- Show the amount for each holding, its percent of the value now and of the cost, and the amount for
  each month by ex-dividend day.
- Name each stock, fund or bond whose income cannot be told, and do not count it as zero without
  saying so. That is also one whose dividends were last read more than 14 days ago or before its
  latest split. Gold, crypto, property and cash count only with recorded income, without a word.
  Leave out a delisted holding, which has no value either.

## Why

**Growth of past dividends** carried forward would look more precise. It lost because it states a
guess about the company as a figure.

**The latest dividend times the number in a year** is what many sites show. It lost because many
European companies pay a small and a large part, and it would double one of them.

**A paid source with announced dividends** would be right for the ones already announced. It lost for
the reasons in ADR-016.

## Consequences

- A special dividend of the last year counts as if it came again.
- A company that raised its dividend shows the old amount for the part of the year before.
- A company that started to pay this year shows only what it paid so far.
- A share priced in pence has no known dividends, as in ADR-016. Neither has one with a single
  doubtful amount in its last year.
- The income recorded for a bond or deposit bought during the year is less than a full year.
- After a split, the holding is named as not known until the member answers it and the next night
  has read the dividends for new units.
- A company that moves its day by more than a third of its usual time between two dividends can
  still count one twice or miss one.
- Each night's answer from Yahoo is a little larger. The page reads the dividends without the
  closes.
