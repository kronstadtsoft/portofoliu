/** The password, or the Apple or Google sign-in, was right: a code from the member's app is next. */
export const TWO_STEP_REQUIRED_CODE = 'two-step-required'

export const TWO_STEP_WRONG_CODE = 'two-step-wrong-code'

export const TWO_STEP_TOO_MANY_CODE = 'two-step-too-many'

/** The first step is too old, or the password changed since. The member starts again. */
export const TWO_STEP_EXPIRED_CODE = 'two-step-expired'

export const TWO_STEP_CHALLENGE_SECONDS = 10 * 60

export const TWO_STEP_ISSUER = 'Portofoliu'

export const RECOVERY_CODE_COUNT = 10

const TOTP_SHAPE = /^\d{6}$/

const RECOVERY_SHAPE = /^[A-Z2-7]{16}$/

export type TwoStepCode =
  | { readonly kind: 'totp'; readonly code: string }
  | { readonly kind: 'recovery'; readonly code: string }

/** Reads a code the way people type it: with spaces or dashes, and in small letters. */
export function readTwoStepCode(typed: string): TwoStepCode | null {
  const code = typed.replace(/[\s-]/g, '').toUpperCase()
  if (TOTP_SHAPE.test(code)) {
    return { kind: 'totp', code }
  }
  return RECOVERY_SHAPE.test(code) ? { kind: 'recovery', code } : null
}
