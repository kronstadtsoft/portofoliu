# 018. Price alerts on the phone, sent straight to Apple and Google

**Status:** Accepted (27 Dec 2026)
**Context owners:** Alexandru Adam

## Context

A price alert reaches a member by email and in the inbox on the dashboard. The phone app shows
nothing until it is opened. The app promised "zero push servers", because its calendar reminders are
scheduled on the phone itself. A price that moves while the app is closed cannot be known that way:
something outside the phone has to send it. Alexandru chose real push on 27 December 2026.

## Decision

- The price worker sends each fired alert to the member's phones, beside the email and never instead
  of it. It speaks to Apple's push service and to Firebase Cloud Messaging directly.
- It is off until a member turns it on, on each phone. Signing out, a new password and deleting the
  membership turn it off. A phone that signs out without a network gives its address up as soon as it
  has one again, at the next start of the app.
- `push-devices` holds the owner, the platform, the language and the address that Apple or Google
  gave the phone. Only the price worker can read the address. An address belongs to one member at a
  time: whoever signed in on that phone last.
- A notification says what the inbox says, in the language of the phone: symbol, price and rule. It
  never names a holding, an amount or a net worth. More than three alerts at once become one
  notification that counts them.
- The keys for each platform are secrets of the price worker. Without them it sends nothing, and the
  app shows no setting for that platform (`PUSH_PLATFORMS` on the web worker).

## Why

**Expo's push service** needs one request for both platforms and no keys here. It lost because every
alert would pass through one more company, which the privacy notice would have to name, to save about
a hundred lines of code.

**Checking prices from the phone in the background** needs no server. It lost because iOS decides when
an app may wake, often hours apart, so an alert could arrive a day late or not at all.

**A notification without the symbol**, "a price alert fired", tells Apple and Google less. It lost
because the member would have to open the app each time to learn anything. The setting says that the
symbol and the price pass through them and can show on the lock screen.

## Consequences

- Apple and Google learn that a phone uses Portofoliu, and which symbols its member watches. The
  privacy notice must say so before the setting appears.
- A push that fails is not sent again. The email and the inbox still have the alert. The run is
  reported as degraded, as for a mail that failed.
- Apple and Google say when a phone no longer takes notifications. Its row is then deleted.
- App builds need the push capability on iOS and a Firebase configuration on Android. Build 104 has
  no setting, so members get this with the next build.
- Turning it on is a step of its own: `docs/operations.md#turning-on-phone-alerts`.
