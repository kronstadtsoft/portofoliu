import { SUSPENDED_ACCOUNT_MONTHS } from '@portfolio/shared'

export const SUSPENDED_COPY = {
  title: 'This membership is suspended',
  lede: 'Access has been withdrawn.',
  note: `A suspension takes effect at once: every open session closed the moment it was applied. Nothing has been deleted yet; a suspended membership is deleted ${SUSPENDED_ACCOUNT_MONTHS} months after the suspension. To ask about it, or for a copy of its data, write to privacy@portofoliu.app.`,
} as const

export const SUSPENDED_SAVED_COPY = {
  lede: 'The new password is in place, but this membership is suspended, so it cannot be used.',
  note: 'A password change does not lift a suspension. Every session the membership had is closed.',
} as const
