import {
  CMS_ORIGIN,
  SIGNUP_LINK_HOURS,
  UNVERIFIED_ACCOUNT_DAYS,
  WEB_ORIGIN,
} from '@portfolio/shared'

const FONT =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, system-ui, sans-serif"

const escapeHtml = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

interface Layout {
  readonly heading: string
  readonly body: string
  readonly action?: { readonly href: string; readonly label: string }
  readonly footer: string
}

const layout = ({ heading, body, action, footer }: Layout): string => `
<div style="margin:0;padding:32px 16px;background:#faf9f7;font-family:${FONT};">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e7e3dd;border-radius:8px;padding:32px;">
    <p style="margin:0 0 24px;font-size:17px;font-weight:600;letter-spacing:-0.02em;color:#1c1917;">
      Portofoliu<span style="color:#8a6a3b;">.</span>
    </p>
    <h1 style="margin:0 0 12px;font-size:22px;font-weight:500;letter-spacing:-0.02em;color:#1c1917;">
      ${heading}
    </h1>
    <p style="margin:0;font-size:15px;line-height:1.6;color:#57534e;">${body}</p>
    ${
      action === undefined
        ? ''
        : `<p style="margin:28px 0 0;">
      <a href="${action.href}" style="display:inline-block;background:#1c1917;color:#ffffff;text-decoration:none;font-size:14px;font-weight:500;padding:11px 20px;border-radius:6px;">${action.label}</a>
    </p>
    <p style="margin:20px 0 0;font-size:12px;line-height:1.6;color:#a8a29e;word-break:break-all;">
      Or paste this into your browser:<br />${action.href}
    </p>`
    }
    <p style="margin:28px 0 0;padding-top:20px;border-top:1px solid #efece7;font-size:12px;line-height:1.6;color:#a8a29e;">
      ${footer}
    </p>
  </div>
</div>`

const greeting = (name: unknown): string =>
  typeof name === 'string' && name.trim() !== '' ? `${escapeHtml(name.trim())}, ` : ''

const VERIFY_EMAIL_SUBJECT = 'Set your password — Portofoliu'

const RESET_PASSWORD_SUBJECT = 'Reset your password — Portofoliu'

const NEW_ACCOUNT_SUBJECT_PREFIX = 'New account: '

const UNNAMED_TEMPLATE = 'unnamed'

export const verifyEmailSubject = (): string => VERIFY_EMAIL_SUBJECT

export const verifyEmailHtml = ({ token, user }: { token: string; user: unknown }): string => {
  const name = (user as { name?: unknown } | null)?.name
  return layout({
    heading: 'Set your password',
    body: `${greeting(name)}someone asked for a Portofoliu account at this address. Choose a password from the link below, and the account is yours. The link works for ${SIGNUP_LINK_HOURS} hours.`,
    action: { href: `${WEB_ORIGIN}/verify?token=${token}`, label: 'Set a password' },
    footer: `If you did not sign up, ignore this message. Nobody can use the account without this link, and it is deleted after ${UNVERIFIED_ACCOUNT_DAYS} days.`,
  })
}

export const resetPasswordSubject = (): string => RESET_PASSWORD_SUBJECT

export const resetPasswordHtml = ({ token, user }: { token: string; user: unknown }): string => {
  const name = (user as { name?: unknown } | null)?.name
  return layout({
    heading: 'Reset your password',
    body: `${greeting(name)}here is the link that sets a new password on your Portofoliu account. It stops working one hour from now.`,
    action: { href: `${WEB_ORIGIN}/reset-password?token=${token}`, label: 'Choose a new password' },
    footer:
      'If you did not ask for this, nothing has changed and no action is needed — the link expires on its own.',
  })
}

export const newAccountSubject = (email: string): string => `${NEW_ACCOUNT_SUBJECT_PREFIX}${email}`

export const newAccountHtml = ({
  email,
  name,
  id,
}: {
  email: string
  name: string | null
  id: number | string
}): string =>
  layout({
    heading: 'A new account is set up',
    body: `<strong>${escapeHtml(email)}</strong>${
      name === null || name.trim() === '' ? '' : ` (${escapeHtml(name)})`
    } confirmed the address and set a password. The account is active and holds an empty ledger.`,
    action: { href: `${CMS_ORIGIN}/admin/collections/users/${id}`, label: 'Open the user' },
    footer:
      'For your records. Nothing needs doing: registration is open. To stop an account, set its status to Suspended.',
  })

export const emailTemplateName = (subject: string): string => {
  if (subject.startsWith(NEW_ACCOUNT_SUBJECT_PREFIX)) {
    return 'new-account'
  }
  if (subject === VERIFY_EMAIL_SUBJECT) {
    return 'verify-email'
  }
  if (subject === RESET_PASSWORD_SUBJECT) {
    return 'reset-password'
  }
  return UNNAMED_TEMPLATE
}
