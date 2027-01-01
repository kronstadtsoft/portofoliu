# The mobile app

Portofoliu has a native iOS and Android mobile app in `mobile/` ([ADR-009](adr/009-native-mobile-app-in-expo.md)).
It is built with React Native and Expo Router in TypeScript, talks exclusively to `apps/web`'s
mobile API (`/api/mobile/*` and `/mobile-auth`), and includes **no third-party analytics, ads,
or crash-reporting SDKs**.

## Architecture

- **Placement:** `mobile/` sits outside the root pnpm workspace so root `pnpm dev`, `pnpm build`,
  `pnpm types`, `pnpm typecheck`, and `pnpm test` stay fast and unaffected by React Native
  dependencies. `mobile/pnpm-workspace.yaml` repeats `minimumReleaseAge: 1440`, and
  `mobile/package.json` links `@portfolio/shared` via `link:../packages/shared` (with Metro
  `watchFolders` pointed at `../packages/shared`) so shared vocabularies and valuation helpers
  remain single-source.
- **Auth & security:**
  - Native sign-in (`POST /api/mobile/auth/login`), native iOS Sign in with Apple
    (`expo-apple-authentication` -> `POST /api/mobile/auth/apple`), browser Google/Apple OAuth +
    PKCE (`/auth/google`, `/auth/apple` -> `portofoliu://auth-callback` ->
    `POST /api/mobile/auth/exchange`), and browser email sign-in (`/mobile-auth`) all issue
    standard, individually revocable Payload session rows in `users_sessions` (EU-only D1).
  - Deleting an Apple-linked membership automatically revokes its encrypted Apple refresh token at
    `https://appleid.apple.com/auth/revoke` (Apple Guideline 5.1.1(v)).
  - Required `portfolio-web` Cloudflare Worker secrets to enable social sign-in in production:
    `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `APPLE_SERVICES_ID`, `APPLE_IOS_BUNDLE_ID`,
    `APPLE_TEAM_ID`, `APPLE_KEY_ID`, and `APPLE_PRIVATE_KEY` (the `.p8` key PEM). Buttons hide
    automatically when unconfigured.
  - After repeated tries on one address the app shows Cloudflare's human check in a sheet
    (`mobile/src/screens/HumanCheck.tsx`): a web view of `/human-check`, which holds the widget and
    nothing else. The password stays in the app; only a one-time token leaves the view
    ([ADR-012](adr/012-human-check-inside-the-app.md)). `apps/web` must be deployed with
    `/human-check` before a build that needs it is released.
  - Sign-up and password reset open in
    `ASWebAuthenticationSession` (`preferEphemeralSession: true` on iOS) / Chrome Custom Tab via
    `/mobile-auth`.
  - Session tokens are stored only in `expo-secure-store` (iOS Keychain / Android Keystore);
    passwords are never stored on device. Android cloud backup is disabled
    (`android:allowBackup="false"`), and iOS first-install detection wipes stale Keychain entries.
  - Every `/api/mobile/*` call goes through `apps/web` to `apps/cms` over the `CMS` service
    binding with `X-App-Surface: member`, so `apps/cms` remains the sole tenancy authority and
    even an owner signing in on mobile sees only their own ledger.
  - `/api/mobile/*` ignores `Cookie` headers and refuses requests carrying `Origin` or
    `Sec-Fetch-Site` headers.
  - Release builds enforce HTTPS only; plain HTTP is allowed strictly under `__DEV__` for local
    development.
- **Cold-start cache:** Signed-in launches render immediately from cached JSON snapshots in the
  app's cache directory (`mobile/src/lib/cache.ts`), scoped by origin and member id, then refresh
  in the background. Sign-out, expired sessions, account switches, and fresh installs purge the
  cache immediately.
- **Phone-native capabilities (no third-party trackers):**
  - **Privacy mode & App-Switcher Shield:** One-tap header eye button (or tap Hero Net Worth)
    masks all monetary figures (`••••• EUR`) across Net Worth and Holdings while keeping `%`
    allocations and deltas readable. Optional App-Switcher Privacy Shield covers the screen on
    backgrounding (and enables `FLAG_SECURE` on Android).
  - **On-device local reminders & Calendar export:** Schedules upcoming earnings, ex-dividend, AGM,
    and checkpoint reminders plus monthly stale-value check-ins strictly on device via
    `expo-notifications` (no server involved, cancelled automatically on sign-out),
    with 1-tap export to the native Apple / Android Calendar sheet (`expo-calendar`).
  - **Price alerts as notifications:** Off until the member turns them on in Settings, on each phone
    (`mobile/src/lib/pushAlerts.ts`). The price worker sends them through Apple or Google
    ([ADR-018](adr/018-price-alerts-through-apple-and-google.md)), and a tap opens the holding or the
    note. The setting shows only where the server can send
    ([how to turn it on](operations.md#turning-on-phone-alerts)).
  - **Field-notebook research capture:** Inline **Quick note** thesis update logging from the
    Research list, plus PDF / photo / document uploads (`expo-document-picker`) and native Share
    Sheet document previews (`expo-sharing`) backed by `/api/mobile/research/:id/artifacts` and
    `/api/mobile/artifacts/:id/file`.
- **Theme, language, and accessibility:**
  - Follows Portofoliu's warm editorial palette (`#faf7f1` paper light, `#15120e` espresso dark,
    emerald accent, protan/deutan/tritan-safe category colors), with system theme by default and
    in-app System / Light / Dark override (`mobile/src/lib/appearance.ts`).
  - Supports English and Romanian with automatic device locale detection and in-app override.
  - Maintains `>= 48pt` touch targets, `>= 4.5:1` text contrast in both schemes, dynamic font
    scaling up to `1.6x`, accessible labels/roles/live alerts, `closeKeyboard` before dismissing
    sheets, and `scrollDismissesKeyboard('interactively')` on numeric forms.

## Screens (v1)

| Screen | What it does |
| --- | --- |
| Sign in / Sign up | Native email/password sign-in, in-app human check after repeated tries, browser sign-up, forgot-password link, optional local dev server URL picker (`__DEV__` only), optional Face ID / Biometric app lock gate. |
| Net worth | Total net worth in serif display + tabular mono, honest stale/unvalued badges, day delta, gross assets vs owed liabilities, alert inbox with acknowledge and a way to the note or holding, a screen with every alert (fired, watching, cleared before) to pause, delete or clear them, category donut + legend, targets per category with the distance from them and their editor, where the member also sets how far a category may drift before an alert, 30d/YTD/1Y/All trend chart, top holdings, pull-to-refresh, and Refresh prices button. |
| Holdings & Accounts | Grouped by account or category, multi-currency chips, cost basis & gain, add/edit/close/reopen holding, and full account management (create, edit, archive, delete). Price alerts on a holding, from its editor; without a live price the screen says why there are none. Transactions of a holding, from the same editor: record, correct or delete purchases, sales, dividends, interest and fees, with the return they give or the reason there is none. Dividends that probably arrived are listed to record or skip. Sectors and countries: what the stocks and funds are in, and an editor for each holding. The server names the countries and reads the pasted lists, because the engine of the app has no `Intl.DisplayNames`; the demo therefore takes a choice for a company and no list for a fund. |
| Research | Status filters and search, Buy Zone badges and margin of safety, rich detail screen (thesis/bull/bear prose, Bear/Base/Bull scenarios with probability normalisation warning, intrinsic value margin gauge, Buy Zone bar + confirm stale zone, interactive checklist, indicators, alerts management, updates log), add/edit note. |
| Calendar | Month dot grid and agenda list, event type filters, quick done toggle, add/edit/delete event. |
| Settings | Base currency and valuation settings, appearance (System/Light/Dark), language (EN/RO), biometric lock toggle, AI assistant connection status & MCP URL, full ZIP data export via native share sheet, sign out, and in-app membership deletion with email + current password confirmation. |

## Local development

```bash
# 1. Start the local Portofoliu CMS + web dev servers (see README.md#run-it-locally)
# 2. Install mobile dependencies and run locally (zero EAS Cloud usage)
cd mobile
pnpm install --frozen-lockfile
npx expo run:ios      # or: npx expo run:android
```

On the Android emulator, forward the local web dev server port before signing in:

```bash
adb reverse tcp:5173 tcp:5173
```

> **Note on Browser PKCE sign-in during local HTTP dev:** `apps/web` sets the session cookie as
> `__Host-payload-token` with `Secure`. In production (`https://portofoliu.app`), both iOS
> `ASWebAuthenticationSession` and Android Custom Tabs store the cookie normally. Against local
> plain `http://localhost:5173`, Android browsers accept `Secure` cookies on `localhost` while iOS
> WebKit rejects them — use direct email/password sign-in on iOS Simulator over HTTP, or point
> the dev server picker at an HTTPS tunnel to exercise iOS `ASWebAuthenticationSession`.

## Checks

```bash
cd mobile
pnpm install --frozen-lockfile --ignore-scripts
pnpm run typecheck    # 3 passes: .ios, .android, and tests/scripts
pnpm run test         # API client, PKCE, cache, formatting, contrast, store copy limits
```

From the repository root, `pnpm check` also runs Biome across `mobile/**` and `scripts/mobile-release.ts`.

## Local release builds (zero EAS Cloud quota)

### Android (local Gradle + Google Play API)

```bash
bun scripts/mobile-release.ts check
bun scripts/mobile-release.ts keystore        # run once; password stored in macOS Keychain
bun scripts/mobile-release.ts build
bun scripts/mobile-release.ts submit --track internal
```

### iOS (local Xcode / `xcodebuild`)

```bash
cd mobile
npx expo prebuild --platform ios --clean
open ios/Portofoliu.xcworkspace
# Archive and upload to App Store Connect via Xcode Organizer (or xcodebuild -exportArchive).
```

`mobile/eas.json` is kept strictly as an optional fallback and is never invoked by CI. Store
listings (EN + RO), Data Safety, App Privacy, Financial Features declarations, and the release
checklist live in `mobile/store/`.
