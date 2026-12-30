import { phrase } from '../i18n/text'

export const TWO_STEP_TITLE = phrase('Two-step sign-in')

export const TWO_STEP_LEDE = phrase(
  'Signing in also asks for a code from an app on your phone, so a stolen password is not enough.',
)

export const TWO_STEP_PATH = '/settings/two-step'

/** A code in groups of four, which is easier to copy by hand. The spaces are ignored on entry. */
export const inGroups = (code: string): string => (code.match(/.{1,4}/g) ?? []).join(' ')

export interface TwoStepState {
  readonly on: boolean
  readonly since: string | null
  readonly recoveryLeft: number
  /** False for a while after signing in with a recovery code, which may have been the last one. */
  readonly codeNeeded: boolean
}
