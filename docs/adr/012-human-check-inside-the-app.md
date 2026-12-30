# ADR-012 — Show the sign-in human check inside the app

**Status:** Accepted (26 Dec 2026)
**Context owners:** Alexandru Adam

## Context

An address tried more than 10 times in a minute needs a Turnstile check before the next sign-in
([ADR-009](009-native-mobile-app-in-expo.md)). The app could not show that check, so it sent the
person to the website to sign in again there, and the sign-in screen carried a permanent
"Continue in browser" button. Alexandru Adam pointed out that established apps do not do this.

One connection may try 8 times a minute, so a person mistyping their own password is told to wait
and does not meet the check. It appears when an address is being tried from several connections.
Refusing sign-in at that point would let anyone keep a person out by trying their address.

Cloudflare has no native Turnstile SDK. Its documentation supports the widget in a web view.

## Decision

1. The app opens the check in a sheet when `POST /api/mobile/auth/login` answers
   `challenge-required`, then sends the same sign-in again with the token in `humanCheck`.
2. The sheet holds a `react-native-webview` that loads `/human-check` on `apps/web`: the widget
   and nothing else. The view may load only that page and Cloudflare's frames.
3. The server verifies the token as it does for the web form: `siteverify`, the `login` action and
   the hostname. Both rate limits still run first, and a token is good for one try.
4. "Continue in browser" is removed. Sign-up, password reset, Google and web Apple sign-in keep
   the browser.

This replaces the browser hand-off for challenged sign-in in ADR-009. The rest of ADR-009 stands,
including its refusal of web view login: the password is typed and sent by native code and never
enters the web view.

## Why

- **Over the browser hand-off:** the person typed their password already and had to do it again on
  another site.
- **Over telling the person to wait:** simpler, but it turns a stranger's guesses into a lockout.
- **Over App Attest and Play Integrity:** no visible check, but two platform integrations, keys to
  run and a fallback for devices that fail them, for a case that few people meet.

## Consequences

- `react-native-webview` is a new native dependency, at the version Expo SDK 58 names. The change
  needs a new store build.
- Deploy `apps/web` before releasing that build. An older server has no `/human-check`, and the
  app then says that the check could not finish.
- Builds up to 0.1.0 (104) send no token. They keep receiving `challenge-required` and keep their
  browser button, so `/mobile-auth` stays.
- The privacy notice already names the Turnstile check on sign-in and what Cloudflare receives.
  The check sets no cookie, so the notice does not change.
