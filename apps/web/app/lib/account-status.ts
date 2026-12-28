import { SUSPENDED_ACCOUNT_MONTHS } from '@portfolio/shared'
import { counted, phrase, t } from '../i18n/text'

export const SUSPENDED_COPY = {
  title: phrase('This membership is suspended'),
  lede: phrase('Access has been withdrawn.'),
} as const

export const suspendedNote = (): string =>
  t(
    'A suspension takes effect at once: every open session closed the moment it was applied. Nothing has been deleted yet; a suspended membership is deleted {time} after the suspension. To ask about it, or for a copy of its data, write to privacy@portofoliu.app.',
    { time: counted(SUSPENDED_ACCOUNT_MONTHS, 'month', 'months') },
  )

export const SUSPENDED_SAVED_COPY = {
  lede: phrase(
    'The new password is in place, but this membership is suspended, so it cannot be used.',
  ),
  note: phrase(
    'A password change does not lift a suspension. Every session the membership had is closed.',
  ),
} as const
