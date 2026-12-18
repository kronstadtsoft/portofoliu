// Flags on `req.context` naming the only two ways a non-owner's password may change: Payload's
// reset-from-link operation, and the session-only change-password endpoint. A plain
// `PATCH /api/users/:id` carries neither and is refused.
const RESETTING_PASSWORD = 'resettingPassword'

const CHANGING_PASSWORD = 'changingPassword'

// Set by a reset once it has tried to end the member's other ways in, for the notice and the
// answer that follow it.
const ACCESS_AFTER_RESET = 'accessAfterReset'

// The stored hash the current password was checked against. The patched payload writes a new
// password only while this is still the stored hash, so a reset that finished meanwhile stands.
const CHECKED_HASH = 'checkedHash'

export { ACCESS_AFTER_RESET, CHANGING_PASSWORD, CHECKED_HASH, RESETTING_PASSWORD }
