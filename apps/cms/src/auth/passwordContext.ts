// Flags on `req.context` naming the only two ways a non-owner's password may change: Payload's
// reset-from-link operation, and the session-only change-password endpoint. A plain
// `PATCH /api/users/:id` carries neither and is refused.
const RESETTING_PASSWORD = 'resettingPassword'

const CHANGING_PASSWORD = 'changingPassword'

// Set by a reset once it has tried to end the member's other ways in, for the notice and the
// answer that follow it.
const ACCESS_AFTER_RESET = 'accessAfterReset'

// Set by change-password to what became of the member's keys, for the confirmation the save
// sends. It goes out from the save, so a failure after the write cannot hold it back.
const ACCESS_AFTER_CHANGE = 'accessAfterChange'

// Set by the signup link, whose save tells the owners of the new account.
const COMPLETING_SIGNUP = 'completingSignup'

// The stored hash the current password was checked against. The patched payload writes a new
// password only while this is still the stored hash, so a reset that finished meanwhile stands.
const CHECKED_HASH = 'checkedHash'

// The code of two-step sign-in that came with this request, for the session store to check.
const TWO_STEP_CODE = 'twoStepCode'

export {
  ACCESS_AFTER_CHANGE,
  ACCESS_AFTER_RESET,
  CHANGING_PASSWORD,
  CHECKED_HASH,
  COMPLETING_SIGNUP,
  RESETTING_PASSWORD,
  TWO_STEP_CODE,
}
