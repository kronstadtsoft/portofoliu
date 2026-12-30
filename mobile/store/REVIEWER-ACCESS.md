# Reviewer Access — Portofoliu

Instructions for Apple App Review and Google Play Review.

## Public HTTPS Service

- **Production origin:** `https://portofoliu.app`
- **Privacy policy:** `https://portofoliu.app/privacy`
- **Terms of service:** `https://portofoliu.app/terms`
- **Support email:** `contact@kronstadtsoft.ro`

## How a reviewer sees the whole app

**Try it with sample data**, the small link at the bottom of the sign-in screen, opens a ledger of
invented accounts, holdings, research notes, alerts and calendar events. It needs no account and no
password, and it runs on the phone: `mobile/src/demo/` answers the requests that the server answers
for a member, so adding, editing, deleting, exporting and the account deletion flow all work.
Nothing in it is sent or kept.

A new screen that calls a new `/api/mobile` route needs an answer in `mobile/src/demo/backend.ts` too.

Guideline 2.1(a) of Apple's App Review Guidelines lets a demo mode stand in for a demo account with
Apple's approval, so the review notes say why there is no demo account and offer one.

## Note for reviewers

- Portofoliu is a personal net-worth ledger and research notebook. It does not execute trades,
  connect to brokerage or bank accounts, hold funds, or offer financial advice.
- Sign up opens the hosted email-confirmation flow (`https://portofoliu.app/signup`), which has a
  human check; existing members sign in natively with email and password.
- Full ZIP data export and immediate in-app membership deletion are available under **Settings**.

If a reviewer asks for an account, enter its credentials in App Store Connect or Google Play Console
only. **Never commit reviewer passwords to this repository.**
