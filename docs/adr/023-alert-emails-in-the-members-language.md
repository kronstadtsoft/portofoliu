# ADR-023 — Price alert emails in the member's language

**Status:** Accepted (2 Jan 2027)
**Context owners:** Alexandru Adam

## Context

ADR-021 keeps the emails in English until a language is stored with the member, because the language
of the website belongs to the browser. A member who reads the site in Romanian therefore got English
emails about their own alerts. The council review of 2 January 2027 named it as a fault.

## Decision

- Store `emailLanguage` on `user-settings`: `en`, `ro` or empty. Empty means English.
- Fill an empty value with the language of the page when the member saves an alert on the website.
  Never change a stored value that way. The settings page changes it.
- Write only the price alert emails in that language. The stored alert event stays in English, and
  each page translates it when it is read.

This replaces the line on emails in ADR-021 for the price alert emails. The other emails stay in
English, and the rest of ADR-021 stands.

## Why

**The language of the last visit** needs no setting. It lost because one visit in the other language,
from a shared link for example, would change the emails without a word.

**Asking every member** is exact. It lost because the page already shows the answer when the first
alert is made.

## Consequences

- A member who made alerts before this change gets English emails until they save another alert on
  the website or choose a language in the settings.
- Alerts made in the phone app or through the assistant do not fill the value yet.
- A new sentence in the alert email needs both languages in `apps/prices/src/alertsEval.ts`.
