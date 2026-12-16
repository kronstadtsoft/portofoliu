# ADR-003 — Anyone may register; a confirmed address is the only gate

**Status:** Accepted (17 Oct 2026)
**Context owners:** Alexandru Adam (Kronstadt Family Invest S.R.L.)

## Context

Patrimoniu admits accounts by hand. Signup creates a `pending` account, the owner sets it to
`approved` in the admin, and approval provisions the ledger. `docs/auth-plan.md` records this as
the owner's choice, and the privacy notice rests it on legitimate interest in "a closed
instrument".

On 16 Oct 2026 the owner decided to open registration once the product is polished: no
approval and no invitation, ahead of an Instagram reel whose call to action is "Sign up". The
owner also required that deleting an account deletes all of the member's data and that the
product follows the GDPR. The erasure that proves itself and survives a restore (#121) and the
self-serve export (#122) shipped first, so that strangers arrive to both.

The gate also hid three weaknesses that open signup exposes:

- **Pre-account takeover.** Signup takes a password, and verify tokens never expire. An
  attacker who registers a victim's address with the attacker's own password owns the account
  the moment the victim clicks the link.
- **Mail on demand.** Signup, resend and reset each send a mail, limited only per IP.
- **The price run.** The cron reads every member each run; its cost grows with members, and it
  was last measured at a few dozen accounts.

## Decision

- Anyone 18 or older may register. Confirming the email address is the only gate.
- Signup takes the address only. The verification link opens a form that sets the password,
  verifies the address, provisions the ledger and signs the member in. The link expires after
  24 hours.
- Account status is `active` or `suspended`. Suspension is the operator's abuse control.
  `pending`, `approved` and `rejected` go: the migration makes `pending` and `approved` active
  and `rejected` suspended.
- Registration closes at a configured number of confirmed active members (`MEMBER_CAP`, 150 to start)
  until the price run is measured at a higher number.
- No second verification or reset mail goes to one address within 10 minutes, and all signups
  together are limited per minute, on top of the per-IP limits and Turnstile.
- The owner is still mailed once for each new account, when the member sets the password from
  the link. The notice records that the account exists and asks for nothing; an account an
  owner creates already confirmed sends none.
- Never-verified signups are deleted after 7 days, and suspended accounts 12 months after
  suspension, through the normal erasure.

## Why

- Approval by hand does not scale past a few members, and the reel invites strangers.
- **Invitation codes** were rejected: a reel cannot explain them in a few seconds, and they keep
  the operator in the loop for every signup.
- **Keeping the password at signup and expiring the token** was rejected: it narrows the
  takeover window but does not close it, because the victim can still click within a day.
- **A waiting list** was rejected: it is approval by hand with a delay.
- **Migrating pending accounts one by one** was rejected: under this decision a pending
  applicant is exactly the person registration is now open to.

## Consequences

- The Art. 6(1)(f) purpose "to keep the gate" leaves the privacy notice; Turnstile and the
  limits stay under the security purpose. The notice changes in substance, so current holders
  are emailed when this deploys (`privacy.tsx` promises it).
- The terms gain a minimum age and say that registration may close at the member cap.
- The operator still receives each member's address and name, once, in the new-account notice,
  under Art. 6(1)(f): knowing who holds an account on a service the company answers for. The
  privacy notice and Art. 30 rows 1 and 3 say so.
- The cap is a limit a visitor can hit. Raise it only after a measured price run.
- `rejected` stops blocking a re-signup on the same address; a refused address is now a
  suspended account, deleted after 12 months.
- A fourth and fifth automated deletion exist (never-verified and long-suspended accounts).
  Both run through the erasure chain of #121, so they are proved and recorded the same way.
- Review the DPIA question when active members pass 500, or when special-category data is
  added.
- Supersedes the approval design in `docs/auth-plan.md`, "The approval gate". No earlier ADR
  records it.

Legal register: the privacy notice, the terms and the Art. 30 record in `docs/legal-copy.md`
change in the same pull request.
