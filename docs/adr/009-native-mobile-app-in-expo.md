# ADR-009 — Native iOS and Android app in Expo over the web worker's mobile API

**Status:** Accepted (20 Dec 2026)
**Context owners:** Alexandru Adam

## Context

Portofoliu runs as five Cloudflare Workers (`portfolio-web` on `portofoliu.app`, `portfolio-cms` on
`cms.portofoliu.app`, `portfolio-mcp`, `portfolio-prices`, `portfolio-backup`). All ledger records
and sessions live in `portfolio-db-eu` (EU-jurisdiction D1) and `portfolio-artifacts` (EU R2), and
the published privacy notice promises zero third-party analytics, trackers, or advertising.

Several constraints shape a native mobile client:

1. **Monorepo and toolchain separation.** The root pnpm workspace manages Cloudflare Workers and
   Next/Vite apps with `typescript: 7.0.2` and `react: ^19.2.9`, and CI runs `pnpm types`,
   `pnpm check`, `pnpm typecheck`, `pnpm test`, and `pnpm build` across `apps/*` and `packages/*`.
   Expo SDK 58 (React Native 0.88, React 19.3, Expo Router 58, TypeScript 6) requires its own
   React/TypeScript pins and a Metro-friendly dependency layout without inflating Cloudflare
   Workers CI installs or breaking `pnpm --recursive build`.
2. **CMS security boundaries.** `apps/cms` deliberately refuses member sign-in on the public
   `/api/users/login` endpoint (`refusePublicMemberLogin`), gates public sessions behind Cloudflare
   Access when configured (`accessGate`), refuses `GET /api/users/export` without the front-door
   secret, refuses `POST /api/users/delete-membership` on the public API classifier, and blocks
   personal API keys (`pat_`) from password changes, membership deletion, data export, API-key
   management, and session logout. In addition, `portfolio-prices` accepts manual refreshes only
   from `apps/web` with `REFRESH_TOKEN`, and `X-App-Surface: member` must always scope an owner
   using the app to their own ledger.
3. **Store and regulatory requirements.** Apple App Store Guideline 4.2 requires genuine native
   functionality rather than a WebView wrapper; both Apple and Google require in-app account
   deletion when an app offers account creation; and Google Play requires a Financial Features
   declaration (Portofoliu is a read-only personal record with no brokerage, trading, custody,
   lending, or financial advice).
4. **Expo / EAS free-tier quota discipline.** EAS Cloud free tier caps monthly builds (30 total,
   15 iOS). Routine development, CI, and production builds must not consume EAS Cloud quota or
   enable EAS Update OTA.

## Decision

1. **Repository placement (`mobile/`, isolated lockfile, linked `@portfolio/shared`).** The Expo
   app lives in `mobile/` at the repository root, outside `pnpm-workspace.yaml`, with its own
   `mobile/pnpm-workspace.yaml` (`minimumReleaseAge: 1440` and security overrides) and
   `mobile/pnpm-lock.yaml`. It links `@portfolio/shared` via `link:../packages/shared` and adds
   `../packages/shared` to Metro `watchFolders`, so shared vocabularies, currency codes, valuation
   math, and Lexical helpers stay single-source without modifying the root lockfile or root
   Workers scripts. Root Biome (`biome.jsonc`) checks `mobile/**`, and `.github/workflows/ci.yml`
   runs a dedicated `mobile` job (frozen install, 3-pass TypeScript check for `.ios`, `.android`,
   and tests, plus Bun unit tests).
2. **Mobile authentication and API surface on `apps/web` (`/api/mobile/*` and `/mobile-auth`).**
   - `apps/cms` is left unchanged. Every mobile request goes to `https://portofoliu.app/api/mobile/*`
     and `apps/web` forwards data reads and writes to `portfolio-cms` over the existing `CMS`
     service binding with `X-App-Surface: member` and the member's own Payload session token.
     Tenancy, field access, quotas, symbol checks, optimistic concurrency (`X-Expected-Updated-At`),
     and erasure cascades remain enforced solely by `apps/cms`.
   - **Sessions:** Mobile sign-in uses Payload's revocable `users_sessions` rows in `portfolio-db-eu`
     (EU-only D1), never `pat_` API keys and never Workers KV. Every device receives its own
     session row, renewed via `POST /api/mobile/auth/refresh` (up to Payload's 30-day session cap)
     and revoked immediately on sign-out (`POST /api/mobile/auth/logout`), password change, or
     suspension.
   - **Two sign-in paths, one session model:**
     1. Direct native sign-in via `POST /api/mobile/auth/login` (rate-limited by `LOGIN_LIMITER`
        and `LOGIN_ACCOUNT_LIMITER`). When an address trips the busy-address threshold, the API
        returns `429` (`code: "challenge-required"`) and the app hands off to the browser PKCE flow.
     2. Browser OAuth-style PKCE (`S256`) hand-off via `expo-web-browser`
        (`ASWebAuthenticationSession` with `preferEphemeralSession: true` on iOS; Chrome Custom
        Tab on Android) to `/mobile-auth` for Sign up (always Turnstile-guarded), Forgot password,
        and Turnstile-challenged Sign in. `/mobile-auth` requires an explicit POST confirmation
        before redirecting to `portofoliu://auth-callback` with a 60-second AES-256-GCM sealed
        authorization code (key derived via HKDF from `SIGNUP_SECRET`) exchanged with
        `code_verifier` at `POST /api/mobile/auth/exchange`.
   - **Token and transport security:** Tokens are stored only in `expo-secure-store` (iOS Keychain /
     Android Keystore); passwords are never stored on device; Android cloud backup is disabled
     (`android:allowBackup="false"`); iOS first-install detection wipes stale Keychain entries;
     optional local biometric lock uses `expo-local-authentication`. Release builds allow HTTPS
     only; plain HTTP is permitted strictly when `__DEV__` is true and only when an explicit local
     dev build sets `APP_VARIANT=development`.
   - **Browser-isolation guard:** `/api/mobile/*` never reads `Cookie` headers and rejects any
     request carrying an `Origin` or `Sec-Fetch-Site` header with `403`, preventing cross-origin
     and same-origin browser CSRF while authenticating strictly via `Authorization: Bearer`.
3. **Zero-tracker privacy guarantee.** The mobile app includes no PostHog, Sentry, Firebase
   Analytics, Crashlytics, ad SDK, or third-party telemetry. Every request talks only to the
   member's configured Portofoliu origin (`https://portofoliu.app` by default).
4. **Local-first build and release pipeline (near-zero EAS usage).**
   - Local development runs via `expo run:ios` / `expo run:android` and local Metro.
   - Local Android release builds run via `bun scripts/mobile-release.ts build` (`expo prebuild` +
     Gradle `:app:bundleRelease`), signed by an external upload keystore whose password lives in
     macOS Keychain and passes to Gradle only via `ORG_GRADLE_PROJECT_*` env vars, and uploaded via
     Google Play Developer API (`bun scripts/mobile-release.ts submit`).
   - Local iOS release archives are built with Xcode / `xcodebuild` on macOS.
   - `mobile/eas.json` is kept strictly as an optional manual fallback; EAS is never wired into
     GitHub Actions and EAS Update OTA is disabled.
5. **v1 native screen scope.**
   - Sign in / Sign up (with optional Face ID / Biometric app lock)
   - Net worth (total, day delta, gross assets vs owed liabilities, category donut, 30d/YTD/1Y/All
     trend chart, alert inbox, pull-to-refresh, price refresh button, instant cold-start from
     local disk snapshot cache purged on sign-out or account switch)
   - Holdings & Accounts (grouped by account or category, multi-currency chips, cost basis and
     gain, add/edit/close holding, create/edit/archive/delete accounts)
   - Research (status filters, search, Buy Zone status and margin of safety, note detail with
     thesis/bull/bear prose, Bear/Base/Bull scenarios, intrinsic value margin gauge, Buy Zone bar
     with stale-zone confirmation, interactive checklist, indicators, alerts management, add/edit
     note)
   - Calendar (month grid + upcoming agenda, type filters, done toggle, add/edit/delete event)
   - Settings (base currency and valuation settings, system/light/dark theme override, EN/RO
     language override, biometric lock, AI assistant connection status, full ZIP data export via
     native share sheet, sign out, and in-app membership deletion)

## Why

- **`mobile/` outside root pnpm workspace (matching Kronstadtsoft ADR-026) over `apps/mobile`.**
  Putting Expo inside `apps/*` would force root `pnpm-lock.yaml` to carry React Native's native
  tree, collide with `typescript: 7.0.2` and `react: ^19.2.9` in the workspace catalog, and break
  or slow down `pnpm --recursive --filter './apps/*' build` in Cloudflare Workers CI. Linking
  `../packages/shared` gives single-source shared types and valuation math while keeping root CI
  fast and isolated.
- **`apps/web` mobile API with Payload sessions over direct `apps/cms` access with `pat_` keys.**
  A `pat_` key cannot delete a membership, export data, change a password, trigger a price refresh,
  or inspect connected assistants — and minting one via `apps/mcp` would store mobile grants in
  non-EU Workers KV. Routing through `apps/web` preserves `apps/cms` untouched, enforces
  `X-App-Surface: member` unconditionally, keeps 100% of session state in EU-only D1, reuses
  `apps/web`'s tested portfolio/research/calendar shaping logic so rules live once, and requires
  zero new Worker secrets or database migrations.
- **Native sign-in + PKCE browser hand-off over WebView login.** Embedded WebViews break password
  managers, fail Apple Guideline 4.2, and leave cookies on device. Combining native JSON login
  (with rate-limit parity) and ephemeral `ASWebAuthenticationSession` / Custom Tab PKCE for sign-up
  and Turnstile challenges preserves both native polish and bot protection.
- **Local Gradle / Xcode builds over EAS Cloud CI.** Keeps EAS quota usage at zero, removes cloud
  queue wait times, and follows Kronstadtsoft's established Keychain-backed signing workflow.

## Consequences

- **Privacy notice and store disclosures:** Before submitting to the App Store or Google Play,
  `/privacy` should add one short paragraph naming the mobile app's on-device storage (Keychain /
  Keystore session token and local cache snapshots cleared on sign-out) and confirming zero
  third-party mobile SDKs. `mobile/store/` carries the ready-to-submit App Privacy, Data Safety,
  and Financial Features answers.
- **Deploy coordination:** Because `/api/mobile/*` lives in `apps/web` and makes no schema changes
  in `apps/cms`, shipping mobile API changes needs only a normal `apps/web` deploy with no
  migration window.
- **Cold-start cache discipline:** Cached dashboard and settings snapshots live in the app's local
  cache directory (not Keychain) scoped by origin and member id, and are wiped on sign-out,
  account switch, session expiry, and first start of a fresh install.
- **Offline mode:** v1 shows the last cached snapshot immediately on cold start and refreshes from
  the server in the background; writes require network connectivity and show a clear retry error
  when offline.
