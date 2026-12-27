import type { PayloadRequest } from 'payload'
import { sendNotice } from '../email/send'
import { recoveryUsedEmail, wrongCodesEmail } from '../email/templates'

interface Holder {
  readonly email?: string
}

const noticeOfWrongCodes = (req: PayloadRequest, user: Holder): void => {
  if (user.email !== undefined) {
    sendNotice(req, user.email, wrongCodesEmail({ user }))
  }
}

const noticeOfRecovery = (req: PayloadRequest, user: Holder, left: number): void => {
  if (user.email !== undefined) {
    sendNotice(req, user.email, recoveryUsedEmail({ user, left }))
  }
}

export { noticeOfRecovery, noticeOfWrongCodes }
