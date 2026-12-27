import type { PayloadRequest } from 'payload'
import { sendNotice } from '../email/send'
import { recoveryUsedEmail, wrongCodesEmail, wrongCodesInSettingsEmail } from '../email/templates'

interface Holder {
  readonly email?: string
}

const noticeOfWrongCodes = (
  req: PayloadRequest,
  user: Holder,
  at: 'sign-in' | 'settings',
): void => {
  if (user.email !== undefined) {
    sendNotice(
      req,
      user.email,
      at === 'sign-in' ? wrongCodesEmail({ user }) : wrongCodesInSettingsEmail({ user }),
    )
  }
}

const noticeOfRecovery = (req: PayloadRequest, user: Holder, left: number): void => {
  if (user.email !== undefined) {
    sendNotice(req, user.email, recoveryUsedEmail({ user, left }))
  }
}

export { noticeOfRecovery, noticeOfWrongCodes }
