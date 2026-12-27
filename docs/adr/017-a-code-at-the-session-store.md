# 017. Optional two-step sign-in, checked where every session is made

**Status:** Proposed (27 Dec 2026). Alexandru decides on it with the pull request.
**Context owners:** Alexandru Adam

## Context

A password, or an Apple or Google account, opens a whole ledger. A member who wants more than that
has nothing to turn on. There are five ways to sign in: the password on the web, the password in
the phone app, Apple or Google, a password reset link, and the owner's admin. A second step that
one of them misses protects nobody.

## Decision

- A member can turn on a second step in Settings: a six-digit code from any authenticator app
  (RFC 6238), or one of ten recovery codes. It is off unless the member turns it on.
- The check is a condition of the one SQL insert that makes a session. A way of signing in that
  knows nothing about codes gets no session, instead of one without the second step.
- A right first step answers an encrypted challenge, valid for ten minutes and only for the password
  it was made with. The challenge and a code together make the session.
- The key is stored encrypted with `PAYLOAD_SECRET`. Recovery codes are stored as hashes. Each code
  works once. Ten wrong codes close the second step for 15 minutes, and the member gets an email.
- A session that began with a recovery code can make new codes or turn the second step off for 15
  minutes without another code. That code may have been the last one. The
  password is still needed. For a member without a password, the sign-in itself is the proof.
- Assistants and API keys that are already connected keep working.

## Why

**Passkeys** resist a false sign-in page, which a typed code does not. They lost for now because the
phone app needs native code and a new build for them, while a code works in a browser and in every
app version. This decision does not stand in their way.

**A check in each sign-in route** needs no change to the Payload patch. It lost because the next
route that somebody adds could leave it out, and nothing would fail.

**A code by email or SMS** needs no app. Email is also where a reset link goes, so one stolen
mailbox would pass both steps. SMS costs money and can be redirected.

## Consequences

- The Payload patch passes the request to the session store.
- A reset link changes the password but no longer signs such a member in.
- The admin's form has no field for a code. An owner types it right after the password. An owner
  whose password itself ends in six digits sees "wrong password" until they add the code.
- Phone app build 104 cannot ask for a code. Its "Continue in browser" button can finish the sign-in.
  Later builds have no such button, so none may ship to members without its own code step.
- A member who loses the phone and every recovery code needs support. The owner deletes their row.
- Someone who already knows the password can try 960 codes a day, and three codes are valid at any
  moment. That is a chance of about 0.3% a day. The tenth wrong code
  within 15 minutes sends the member an email. Someone who stops at nine each time sends none, and
  has a chance of about 0.26% a day. A new password ends it. We accept this: the first step has
  already failed by then.
- Someone who knows the password can also keep the second step closed by typing wrong codes. A new
  password ends that, because it ends their first step.
- Rotating `PAYLOAD_SECRET` ends the codes of every app. Recovery codes still work.
