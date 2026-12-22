# Store Release Checklist — Portofoliu

Organization: **Kronstadt Family Invest S.R.L.**
Bundle ID / Android Package: `ro.kronstadtsoft.portofoliu`

## Build Discipline (Zero EAS Cloud Quota)

- Never run EAS Cloud builds in CI and do not enable EAS Update OTA.
- Build Android release bundles locally with `bun scripts/mobile-release.ts build`.
- Build iOS release archives locally with Xcode (`npx expo prebuild --platform ios --clean`).

## Pre-Release Verification

- [ ] `pnpm check && pnpm typecheck && pnpm test && pnpm build` green at repo root.
- [ ] `pnpm --dir mobile run typecheck && pnpm --dir mobile run test` green.
- [ ] `mobile/app.json` version bumped (versionCode / buildNumber increments deterministically).
- [ ] No third-party analytics, crash-tracking, or ad SDK in `mobile/package.json` or lockfile.
- [ ] Release build enforces HTTPS-only (no `APP_VARIANT=development`).
- [ ] Verify cold-start snapshot load, pull-to-refresh, price refresh, holdings/accounts CRUD,
      research scenarios/checklist/buy zone/alerts, calendar CRUD, ZIP export, biometric lock,
      sign-out cache purge, and in-app membership deletion on iOS Simulator & Android Emulator.

## Google Play Console (Kronstadt Family Invest S.R.L.)

- [ ] Create app `Portofoliu` (`ro.kronstadtsoft.portofoliu`) in Play Console.
- [ ] Generate upload keystore once: `bun scripts/mobile-release.ts keystore`.
- [ ] Complete Data Safety form from `mobile/store/privacy-and-data-safety.md`.
- [ ] Complete Financial Features declaration ("None of the above — read-only personal ledger").
- [ ] Complete Content Rating (IARC) and Target Audience (18+).
- [ ] Upload EN + RO listings (`mobile/store/listing.json`), icon (`icon-512.png`), and screenshots.
- [ ] Upload signed AAB to internal track: `bun scripts/mobile-release.ts submit --track internal`.

## Apple App Store Connect (Kronstadt Family Invest S.R.L.)

- [ ] Register App ID `ro.kronstadtsoft.portofoliu` in Apple Developer Portal.
- [ ] Create App Store Connect record `Portofoliu`, set Privacy Policy URL `https://portofoliu.app/privacy`.
- [ ] Fill App Privacy questionnaire from `mobile/store/privacy-and-data-safety.md` (zero tracking).
- [ ] Archive locally in Xcode and upload via Organizer / `altool` / `xcrun notarytool`.
- [ ] Provide reviewer credentials per `mobile/store/REVIEWER-ACCESS.md` and submit for review.
