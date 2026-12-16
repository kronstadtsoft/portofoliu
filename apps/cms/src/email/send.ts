import type { PayloadRequest } from 'payload'
import { afterResponse } from '../auth/afterResponse'
import type { Email } from './templates'

const sendEmail = (req: PayloadRequest, to: string, email: Email): Promise<unknown> =>
  req.payload.sendEmail({ to, subject: email.subject, html: email.html, text: email.text })

// A notice reports something that has already happened, so it goes out after the response and
// a failure is only logged: the act it reports stands either way.
const sendNotice = (req: PayloadRequest, to: string, email: Email): void => {
  afterResponse(
    Promise.resolve()
      .then(() => sendEmail(req, to, email))
      .catch((error: unknown) => {
        req.payload.logger.error({ msg: 'notice email failed', err: error })
      }),
  )
}

export { sendEmail, sendNotice }
