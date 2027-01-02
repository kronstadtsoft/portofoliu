# ADR-024 — Summary and drift emails on request

**Status:** Accepted (2 Jan 2027)
**Context owners:** Alexandru Adam

## Context

A member has to open the app to see what changed in a week, or that a category is far from its
target. Price alerts are the only emails about the ledger. The council review of 2 January 2027
named this as a gap: most of the compared products send a summary.

An email leaves the service. It passes through other companies' servers and stays in a mailbox that
Portofoliu cannot clear. A summary carries the net worth of a member.

## Decision

- Send a weekly or a monthly summary, and an email about a drift. Both are off until the member
  switches them on: `summaryEmail` in the settings, and `driftEmail` beside the targets.
- Write them in `emailLanguage`. Each email names the page where the member switches it off.
- Let `portfolio-prices` send the summary from its scheduled run, from 08:00 in the member's time
  zone: on Monday for the last 7 days, on the first of the month for the month before.
- Store the day in R2 before the email goes. Put the old day back when the email service refuses
  it. A day that is over is not made up for. Drop the day when the member leaves or stops.
- Send the drift email after its rows in `alert-events` are stored, and only once.
- State both emails and what they carry in the privacy notice.

## Why

**Sending to everyone with a link to stop** reaches more members. It lost because a net worth in a
mailbox is a choice for the member to make first.

**Only a link, without amounts**, tells a mailbox nothing. It lost because it makes the member open
the app to learn whether there is a reason to open the app.

**The day on the settings row** would go with the account when the member deletes it. It lost because
the key of `portfolio-prices` reads the settings of every member and may not write them, and one date
is no reason to change that.

## Consequences

- A run that stops between storing the day and sending loses that email. The other order would send
  it every 15 minutes while the fault lasts.
- A drift email that fails is not sent again. The inbox still has the message.
- A member who switches a summary on during its day gets it within 15 minutes.
- The phone app does not have these two switches yet.
- A new line in an email needs both languages in `apps/prices/src/summaryMail.ts` or `drift.ts`.
