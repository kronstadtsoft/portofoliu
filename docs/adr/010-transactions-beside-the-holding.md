# ADR-010 — Transactions are recorded beside the holding, which stays the source of what is owned

**Status:** Accepted (24 Dec 2026)
**Context owners:** Alexandru Adam

## Context

A holding stores a quantity and a total cost. Nothing stores when shares were bought or sold, what
was received in dividends or interest, or what was paid in fees. The app therefore cannot show a
realised gain, income, or a return that allows for money added and taken out. The council review of
24 December 2026 scored this area about 2 out of 10, the lowest of all, and named it among the four
gaps that keep the product from a 10. The trend of net worth cannot be compared with an index for
the same reason: a deposit looks like a gain.

Most members start from a statement: they know what they own today and not every purchase since the
beginning. Holdings are also edited by hand, by an import and by an assistant.

## Decision

- A new collection, `transactions`, holds dated entries that belong to one holding: buy, sell,
  dividend, interest and fee. Each has a day and an amount of money with its currency. A buy or a
  sell also has a quantity. The amount of a buy includes its fees, and the amount of a sell is what
  was received after them.
- **The holding stays the source of what is owned and of net worth.** No valuation reads
  transactions.
- Recording a buy or a sell changes the quantity and the cost of the holding in the same step,
  unless the member says that the holding already includes it. The entry keeps which of the two it
  was. Correcting or deleting an entry never changes the holding; the page says so.
- The cost of shares sold is their average cost.
- A return and a realised gain are shown only when the entries explain the holding: every amount is
  in one currency and the quantities add up to what is held. Otherwise the page says what is
  missing and shows no figure. The return is the yearly money-weighted one (XIRR), and for less than
  a year the plain one over the period.

## Why

**Deriving the quantity from transactions** is what trackers built around trades do. It would force
every member to enter their history before the first correct total, turn each import and each
assistant write into invented trades, and need a migration of every ledger. It lost because the
product starts from what a household owns, including property, cash and debts that have no trades.

**Reading trades from brokers** needs a licensed aggregator or stored broker credentials. It lost on
cost and on the privacy promise. File import covers part of the need.

**First in, first out** matches some tax rules and needs the lots of every purchase. Average cost
needs less history. The app does not produce tax figures, and says so where a realised gain is
shown.

## Consequences

- Two records can disagree. That is accepted, and shown, because refusing either edit would stop a
  member from correcting a mistake.
- A stock split changes the quantity held and not the entries before it, so the return is withheld
  until the split is handled in the calculation.
- Comparing with an index becomes possible with the same dated amounts, in a later decision about
  where index prices come from.
- The entries are personal financial data. They follow the holding: deleted with it and with the
  account, included in the export, and isolated per member like every other tenant collection. The
  privacy notice already names the ledger's records; its list must name transactions and income.
