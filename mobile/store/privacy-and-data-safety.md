# Privacy, Data Safety, and Financial Features — Portofoliu

Store compliance answers for Apple App Store Connect and Google Play Console under
**Kronstadt Family Invest S.R.L.**. Update this file whenever data collection, permissions, or
dependencies change.

## Core Privacy Facts

- **Zero third-party analytics, ads, or crash-tracking SDKs.** Portofoliu ships no PostHog,
  Firebase Analytics, Crashlytics, Sentry, ad networks, or attribution SDKs.
- **EU-only ledger storage.** Ledger records, accounts, holdings, research notes, calendar events,
  settings, and mobile session rows (`users_sessions`) are stored in Cloudflare D1 and R2 under EU
  jurisdiction (`https://portofoliu.app/privacy`).
- **On-device storage:**
  - Session token: stored only in `expo-secure-store` (iOS Keychain / Android Keystore). Passwords
    are never stored on device.
  - Cold-start snapshots: cached JSON snapshots in the app's local cache directory, scoped by
    origin and user ID, purged immediately on sign-out, expired session, account switch, or fresh
    install. Android Auto Backup is disabled (`android:allowBackup="false"`).
- **In-app data export and membership deletion:** Members can export a complete ZIP archive of
  their ledger and permanently delete their membership directly inside **Settings** (verified by
  email and current password, or fresh Apple/Google re-authentication for passwordless social
  accounts). Deleting an Apple-linked membership also revokes its Apple refresh token via Apple's
  `/auth/revoke` endpoint (Guideline 5.1.1(v)).
- **Optional Sign in with Apple and Sign in with Google:** Available on Web, iOS (native Apple
  Face ID sheet + browser OAuth PKCE for Google, zero Google SDKs bundled), and Android. If a
  member uses email and password, neither Apple nor Google is contacted to sign in.

## Google Play: Financial Features Declaration

Portofoliu is a **read-only personal record-keeping and net-worth tracker**.

- Does your app provide or facilitate financial features (brokerage, trading, custody, banking,
  cryptocurrency exchange/wallet, lending, personal loans, credit scoring, tax filing, or
  personalized financial advice)? **No — None of the above.**
- Justification for reviewer notes: Portofoliu is a manual personal ledger and research notebook.
  Users record their own holdings, debts, notes, and dates. Listed security prices are fetched
  server-side from public market data sources purely for display. The app cannot connect to bank
  accounts, cannot move money, cannot execute trades, and explicitly states "Portofoliu does
  not give financial advice."

## Apple App Store: App Privacy

| Question | Answer |
| --- | --- |
| Do you or third-party partners collect data? | Yes, strictly for App Functionality, never for tracking. |
| Contact Info — Email Address & Name | Collected, linked to identity, not used for tracking, purpose: App Functionality (account sign-in & management). |
| Financial Info — Other Financial Info | User-entered portfolio holdings, manual valuations, and debts stored in the user's private ledger. Linked to identity, not used for tracking, purpose: App Functionality. |
| User Content — Other User Content | User-entered research notes, checklists, tags, and calendar events. Linked to identity, not used for tracking, purpose: App Functionality. |
| Diagnostics / Usage / Analytics / Location / Advertising | **Not collected.** |
| Tracking | **No.** No IDFA, no ATT prompt. |
| Export compliance | Standard HTTPS only (`ITSAppUsesNonExemptEncryption = false`). |

## Google Play: Data Safety

| Question | Answer |
| --- | --- |
| Collects user data? | Yes (Email, optional Name, user-entered financial records and notes). |
| Shares data with third parties? | **No.** |
| Encrypted in transit? | Yes (HTTPS only in release builds). |
| Account creation & deletion | Account creation supported; **in-app deletion** available in Settings + web deletion at `https://portofoliu.app/settings` + support email `privacy@portofoliu.app`. |
| Ads / Tracking | No ads, no analytics, no third-party tracking SDKs. |
| Target audience | 18 and over (matches Portofoliu's terms). Not designed for children. |

## Permissions

- **iOS (`Info.plist`):** `NSFaceIDUsageDescription` (optional biometric lock in Settings),
  `NSCalendarsFullAccessUsageDescription` / `NSCalendarsUsageDescription` (only when tapping Add to
  Calendar on an event), optional local notifications (scheduled strictly on device), optional
  price alerts through Apple's push service (off until the member turns them on), `ITSAppUsesNonExemptEncryption = false`. Document uploads use
  the system Files picker without broad photo-library or storage access. No camera, microphone,
  contacts, location, or tracking permissions.
- **Android (`AndroidManifest.xml`):** `INTERNET`, `ACCESS_NETWORK_STATE`, `USE_BIOMETRIC` /
  `USE_FINGERPRINT` (optional biometric lock), `POST_NOTIFICATIONS` (optional on-device calendar
  reminders, and optional price alerts through Firebase Cloud Messaging). `CAMERA`, `RECORD_AUDIO`, storage, and install referrer
  permissions are explicitly blocked in `mobile/app.json`.

## Before price alerts are turned on

The app offers price alerts as notifications only once the server can send them
([how](../../docs/operations.md#turning-on-phone-alerts)). Until then no push token is collected and
the answers above hold. With them on, these change:

| Store | Question | Answer |
| --- | --- | --- |
| Apple | Identifiers: Device ID | Collected (the push token), linked to identity, not used for tracking, purpose: App Functionality. |
| Google | Device or other IDs | Collected (the push token and Firebase installation id), optional, purpose: App functionality. |
| Google | Shares data with third parties? | Check again. Google does not count a transfer to a service provider that processes data for us, and Firebase Cloud Messaging delivers the symbol and price of an alert. |
