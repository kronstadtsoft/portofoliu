import { requireSecret, requireVar } from './secrets'

const FROM_NAME = 'Portofoliu ops'

const MEMBER_FROM_NAME = 'Portofoliu'

const SUBJECT_PREFIX = '[portofoliu]'

interface AlertMail {
  readonly subject: string
  readonly lines: readonly string[]
}

const sendAlertMail = async (env: Env, mail: AlertMail): Promise<void> => {
  const to = requireSecret(env.ALERT_TO, 'ALERT_TO')
  const from = requireVar(env.ALERT_FROM, 'ALERT_FROM')

  await env.EMAIL.send({
    to,
    from: { email: from, name: FROM_NAME },
    subject: `${SUBJECT_PREFIX} ${mail.subject}`,
    text: `${mail.lines.join('\n')}\n`,
  })
}

const sendMemberMail = async (env: Env, to: string, mail: AlertMail): Promise<void> => {
  const from = requireVar(env.MEMBER_MAIL_FROM, 'MEMBER_MAIL_FROM')

  await env.EMAIL.send({
    to,
    from: { email: from, name: MEMBER_FROM_NAME },
    subject: mail.subject,
    text: `${mail.lines.join('\n')}\n`,
  })
}

export type { AlertMail }
export { sendAlertMail, sendMemberMail }
