import {
  type AccessAfterChange,
  CMS_ORIGIN,
  SIGNUP_LINK_HOURS,
  SUPPORT_ADDRESS,
  UNVERIFIED_ACCOUNT_DAYS,
  WEB_ORIGIN,
} from '@portfolio/shared'

const FONT =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, system-ui, sans-serif"

const INK = '#1c1917'

// The site's ink-soft: 7.6:1 on white, so the 12px footer still clears WCAG AA.
const INK_SOFT = '#57534e'

const escapeHtml = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

interface Link {
  readonly href: string
  readonly label: string
}

interface Message {
  readonly subject: string
  readonly preheader: string
  readonly heading: string
  readonly greeting?: string | null
  readonly paragraphs: readonly string[]
  readonly action?: Link
  readonly also?: Link
  readonly footer: string
}

export interface Email {
  readonly subject: string
  readonly html: string
  readonly text: string
}

const paragraph = (copy: string, top = 0): string =>
  `<p style="margin:${top}px 0 0;font-size:15px;line-height:1.6;color:${INK_SOFT};">${escapeHtml(copy)}</p>`

const actionHtml = (action: Link | undefined, also: Link | undefined): string => {
  if (action === undefined) {
    return ''
  }
  const second =
    also === undefined
      ? ''
      : `<p style="margin:16px 0 0;font-size:14px;line-height:1.6;color:${INK_SOFT};"><a href="${also.href}" style="color:${INK};">${escapeHtml(also.label)}</a></p>`
  return `<p style="margin:28px 0 0;">
      <a href="${action.href}" style="display:inline-block;background:${INK};color:#ffffff;text-decoration:none;font-size:14px;font-weight:500;padding:11px 20px;border-radius:6px;">${escapeHtml(action.label)}</a>
    </p>${second}
    <p style="margin:20px 0 0;font-size:12px;line-height:1.6;color:${INK_SOFT};word-break:break-all;">
      Or paste this into your browser:<br />${action.href}
    </p>`
}

const html = (message: Message): string => {
  const greeting = message.greeting ?? null
  const body = [...(greeting === null ? [] : [greeting]), ...message.paragraphs].map(
    (copy, index) => paragraph(copy, index === 0 ? 0 : 14),
  )
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="color-scheme" content="light" />
<title>${escapeHtml(message.subject)}</title>
</head>
<body style="margin:0;padding:0;background:#faf9f7;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(message.preheader)}</div>
<div style="margin:0;padding:32px 16px;background:#faf9f7;font-family:${FONT};">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e7e3dd;border-radius:8px;padding:32px;">
    <p style="margin:0 0 24px;font-size:17px;font-weight:600;letter-spacing:-0.02em;color:${INK};">
      Portofoliu<span style="color:#8a6a3b;">.</span>
    </p>
    <h1 style="margin:0 0 12px;font-size:22px;font-weight:500;letter-spacing:-0.02em;color:${INK};">
      ${escapeHtml(message.heading)}
    </h1>
    ${body.join('\n    ')}
    ${actionHtml(message.action, message.also)}
    <p style="margin:28px 0 0;padding-top:20px;border-top:1px solid #efece7;font-size:12px;line-height:1.6;color:${INK_SOFT};">
      ${escapeHtml(message.footer)}
    </p>
  </div>
</div>
</body>
</html>`
}

const text = (message: Message): string =>
  [
    message.heading,
    ...(message.greeting === undefined || message.greeting === null ? [] : [message.greeting]),
    ...message.paragraphs,
    ...(message.action === undefined ? [] : [`${message.action.label}: ${message.action.href}`]),
    ...(message.also === undefined ? [] : [`${message.also.label}: ${message.also.href}`]),
    `--\n${message.footer}`,
  ].join('\n\n')

const render = (message: Message): Email => ({
  subject: message.subject,
  html: html(message),
  text: `${text(message)}\n`,
})

const greetingFor = (user: unknown): string | null => {
  const name = (user as { name?: unknown } | null | undefined)?.name
  return typeof name === 'string' && name.trim() !== '' ? `Hello ${name.trim()},` : null
}

const stampOf = (at: Date): string =>
  `${new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(at)} UTC`

const SUBJECTS = {
  verify: 'Set your Portofoliu password',
  alreadyMember: 'You already have a Portofoliu membership',
  reset: 'Reset your Portofoliu password',
  passwordChanged: 'Your Portofoliu password was changed',
  keyCreated: 'A new API key was created for your Portofoliu membership',
  calendarLinkMade: 'A calendar link was made for your Portofoliu membership',
  assistantConnected: 'An assistant was connected to your Portofoliu membership',
  twoStepOn: 'Two-step sign-in was turned on for your Portofoliu membership',
  twoStepOff: 'Two-step sign-in was turned off for your Portofoliu membership',
  recoveryUsed: 'A recovery code was used to sign in to Portofoliu',
  recoveryReplaced: 'New recovery codes were made for your Portofoliu membership',
  wrongCodes: 'Someone could not finish signing in to your Portofoliu membership',
  wrongCodesInSettings: 'Wrong codes were typed in your Portofoliu settings',
  deleted: 'Your Portofoliu membership was deleted',
} as const

const NEW_ACCOUNT_SUBJECT_PREFIX = 'New membership: '

const TEMPLATE_NAMES: Readonly<Record<string, string>> = {
  [SUBJECTS.verify]: 'verify-email',
  [SUBJECTS.alreadyMember]: 'already-member',
  [SUBJECTS.reset]: 'reset-password',
  [SUBJECTS.passwordChanged]: 'password-changed',
  [SUBJECTS.keyCreated]: 'key-created',
  [SUBJECTS.calendarLinkMade]: 'calendar-link-made',
  [SUBJECTS.assistantConnected]: 'assistant-connected',
  [SUBJECTS.twoStepOn]: 'two-step-on',
  [SUBJECTS.twoStepOff]: 'two-step-off',
  [SUBJECTS.recoveryUsed]: 'recovery-code-used',
  [SUBJECTS.recoveryReplaced]: 'recovery-codes-replaced',
  [SUBJECTS.wrongCodes]: 'two-step-wrong-codes',
  [SUBJECTS.wrongCodesInSettings]: 'two-step-wrong-codes-settings',
  [SUBJECTS.deleted]: 'membership-deleted',
}

const UNNAMED_TEMPLATE = 'unnamed'

export const emailTemplateName = (subject: string): string => {
  if (subject.startsWith(NEW_ACCOUNT_SUBJECT_PREFIX)) {
    return 'new-account'
  }
  return TEMPLATE_NAMES[subject] ?? UNNAMED_TEMPLATE
}

export const verifyEmail = ({ token, next }: { token: string; next?: string | null }): Email => {
  const link = new URL('/verify', WEB_ORIGIN)
  link.searchParams.set('token', token)
  if (next !== undefined && next !== null) {
    link.searchParams.set('next', next)
  }
  return render({
    subject: SUBJECTS.verify,
    preheader: `Open the link within ${SIGNUP_LINK_HOURS} hours to finish signing up.`,
    heading: 'Set your password',
    paragraphs: [
      'Someone, probably you, asked to join Portofoliu with this address. Set a password from ' +
        `the link below to finish. The link works for ${SIGNUP_LINK_HOURS} hours.`,
    ],
    action: { href: link.toString(), label: 'Set your password' },
    footer:
      'Did not sign up? Ignore this email. Nobody can use this address without the link, and ' +
      `the unfinished sign-up is deleted after ${UNVERIFIED_ACCOUNT_DAYS} days.`,
  })
}

export const alreadyMemberEmail = ({ user }: { user: unknown }): Email =>
  render({
    subject: SUBJECTS.alreadyMember,
    preheader: 'Sign in, or reset your password if you have forgotten it.',
    heading: 'You already have a membership',
    greeting: greetingFor(user),
    paragraphs: [
      'Someone, probably you, asked to join Portofoliu with this address. It already has a ' +
        'membership, so nothing new was created. Sign in with your password, or reset it if you ' +
        'have forgotten it.',
    ],
    action: { href: `${WEB_ORIGIN}/login`, label: 'Sign in' },
    also: { href: `${WEB_ORIGIN}/forgot-password`, label: 'Reset your password' },
    footer: 'Did not try to sign up? Ignore this email. Nothing has changed.',
  })

const minutesOf = (minutes: number): string =>
  minutes === 1 ? '1 minute' : `${String(minutes)} minutes`

export const resetPasswordEmail = ({
  token,
  user,
  minutesLeft,
}: {
  token: string
  user: unknown
  minutesLeft: number
}): Email =>
  render({
    subject: SUBJECTS.reset,
    preheader: `The link works once, for the next ${minutesOf(minutesLeft)}.`,
    heading: 'Reset your password',
    greeting: greetingFor(user),
    paragraphs: [
      'Here is the link to set a new password for your Portofoliu membership. It works once ' +
        `and stops working ${minutesOf(minutesLeft)} from now.`,
      'Setting a new password signs out every other session and removes every assistant ' +
        'connection and API key.',
    ],
    action: {
      href: `${WEB_ORIGIN}/reset-password?token=${encodeURIComponent(token)}`,
      label: 'Choose a new password',
    },
    footer:
      'If you did not ask for this, ignore this email. Your password has not changed, and the ' +
      'link expires on its own.',
  })

export type PasswordChange = 'changed' | 'reset'

const ACCESS_AFTER_CHANGE: Record<AccessAfterChange, string> = {
  ended:
    'Every other session was signed out, and every assistant connection, API key and ' +
    'calendar link was removed.',
  'keys-only':
    'Every other session was signed out and every API key and calendar link was removed, so no assistant can ' +
    'reach your ledger. The assistant connections themselves could not be closed just now, so ' +
    'an assistant may still list Portofoliu until you remove it there.',
  kept:
    'Every other session was signed out. Assistant connections, API keys and the ' +
    'calendar link were kept.',
}

export const passwordChangedEmail = ({
  user,
  how,
  access,
  at = new Date(),
}: {
  user: unknown
  how: PasswordChange
  access: AccessAfterChange
  at?: Date
}): Email =>
  render({
    subject: SUBJECTS.passwordChanged,
    preheader: 'If this was not you, reset your password now.',
    heading: 'Your password was changed',
    greeting: greetingFor(user),
    paragraphs: [
      `The password for your Portofoliu membership was ${
        how === 'reset' ? 'reset from an emailed link' : 'changed in Settings'
      } on ${stampOf(at)}.`,
      ACCESS_AFTER_CHANGE[access],
    ],
    action: { href: `${WEB_ORIGIN}/forgot-password`, label: 'Reset your password' },
    footer: `If you made this change, no action is needed. If you did not, reset your password now and write to ${SUPPORT_ADDRESS}.`,
  })

export const accessCreatedEmail = ({
  user,
  label,
  writes,
  assistant,
  at = new Date(),
}: {
  user: unknown
  label: string
  writes: boolean
  assistant: boolean
  at?: Date
}): Email => {
  const reach = writes ? 'read and change your ledger' : 'read your ledger'
  return render({
    subject: assistant ? SUBJECTS.assistantConnected : SUBJECTS.keyCreated,
    preheader: 'If this was not you, remove it and change your password.',
    heading: assistant ? 'An assistant was connected' : 'A new API key was created',
    greeting: greetingFor(user),
    paragraphs: [
      `${assistant ? 'The connection' : 'The key'} “${label}” was created on ${stampOf(at)}. ` +
        `It can ${reach} until you remove it.`,
    ],
    action: { href: `${WEB_ORIGIN}/settings`, label: 'Review it in Settings' },
    footer:
      'If you did this, no action is needed. If you did not, remove it in Settings and change ' +
      'your password.',
  })
}

export const calendarLinkEmail = ({ user, at = new Date() }: { user: unknown; at?: Date }): Email =>
  render({
    subject: SUBJECTS.calendarLinkMade,
    preheader: 'If this was not you, turn it off and change your password.',
    heading: 'A calendar link was made',
    greeting: greetingFor(user),
    paragraphs: [
      `A private link to your calendar was made on ${stampOf(at)}. Whoever has it can read the ` +
        'titles, days and types of your calendar entries until you replace it or turn it off.',
    ],
    action: { href: `${WEB_ORIGIN}/settings`, label: 'Review it in Settings' },
    footer:
      'If you did this, no action is needed. If you did not, turn it off in Settings and change ' +
      'your password.',
  })

interface TwoStepNotice {
  readonly user: unknown
  readonly at?: Date
}

const TWO_STEP_LINK = { href: `${WEB_ORIGIN}/settings/two-step`, label: 'Review it in Settings' }

const NOT_YOU = `If you did not do this, reset your password at once and write to ${SUPPORT_ADDRESS}.`

export const twoStepOnEmail = ({ user, at = new Date() }: TwoStepNotice): Email =>
  render({
    subject: SUBJECTS.twoStepOn,
    preheader: 'Signing in now also asks for a code from your app.',
    heading: 'Two-step sign-in is on',
    greeting: greetingFor(user),
    paragraphs: [
      `Two-step sign-in was turned on for your membership on ${stampOf(at)}. Signing in now also ` +
        'asks for a code from your authenticator app. Every other device was signed out.',
      'Keep your recovery codes somewhere other than your phone. Without the phone and without a ' +
        'code, you cannot sign in.',
    ],
    action: TWO_STEP_LINK,
    footer: `If you did this, no action is needed. ${NOT_YOU}`,
  })

export const twoStepOffEmail = ({ user, at = new Date() }: TwoStepNotice): Email =>
  render({
    subject: SUBJECTS.twoStepOff,
    preheader: 'If this was not you, reset your password now.',
    heading: 'Two-step sign-in is off',
    greeting: greetingFor(user),
    paragraphs: [
      `Two-step sign-in was turned off for your membership on ${stampOf(at)}. Signing in no longer ` +
        'asks for a code.',
    ],
    action: TWO_STEP_LINK,
    footer: `If you did this, no action is needed. ${NOT_YOU}`,
  })

export const recoveryUsedEmail = ({
  user,
  left,
  at = new Date(),
}: TwoStepNotice & { readonly left: number }): Email =>
  render({
    subject: SUBJECTS.recoveryUsed,
    preheader: 'If this was not you, reset your password now.',
    heading: 'A recovery code was used',
    greeting: greetingFor(user),
    paragraphs: [
      `Someone signed in to your membership with a recovery code on ${stampOf(at)}. That code no ` +
        `longer works. You have ${left} left.`,
      'If you have a new phone, turn two-step sign-in off in Settings, then on again with it. For 15 ' +
        'minutes after that sign-in, the browser that made it needs no other code for this.',
    ],
    action: TWO_STEP_LINK,
    footer: `If you did this, no action is needed. ${NOT_YOU}`,
  })

export const recoveryReplacedEmail = ({ user, at = new Date() }: TwoStepNotice): Email =>
  render({
    subject: SUBJECTS.recoveryReplaced,
    preheader: 'The recovery codes you had before no longer work.',
    heading: 'New recovery codes were made',
    greeting: greetingFor(user),
    paragraphs: [
      `New recovery codes were made for your membership on ${stampOf(at)}. The ones before them no ` +
        'longer work.',
    ],
    action: TWO_STEP_LINK,
    footer: `If you did this, no action is needed. ${NOT_YOU}`,
  })

export const wrongCodesEmail = ({ user, at = new Date() }: TwoStepNotice): Email =>
  render({
    subject: SUBJECTS.wrongCodes,
    preheader: 'If this was not you, someone knows your password.',
    heading: 'Too many wrong codes',
    greeting: greetingFor(user),
    paragraphs: [
      `Ten wrong codes were typed for your membership. The last one was on ${stampOf(at)}, by someone who had passed the first step of signing in. ` +
        'They did not get in. No code is accepted for up to 15 minutes.',
      'If it was not you, that person may know your password, or have your Apple or Google account. ' +
        'Change the password there and here.',
    ],
    action: { href: `${WEB_ORIGIN}/forgot-password`, label: 'Reset your password' },
    footer: 'If it was you, wait 15 minutes, then try again.',
  })

export const wrongCodesInSettingsEmail = ({ user, at = new Date() }: TwoStepNotice): Email =>
  render({
    subject: SUBJECTS.wrongCodesInSettings,
    preheader: 'If this was not you, reset your password now.',
    heading: 'Too many wrong codes',
    greeting: greetingFor(user),
    paragraphs: [
      `Ten wrong codes were typed for your membership. The last one was in Settings on ${stampOf(at)}, by someone who is signed in. ` +
        'Nothing was changed. No code is accepted for up to 15 minutes.',
      'If it was not you, reset your password. That signs out every device.',
    ],
    action: { href: `${WEB_ORIGIN}/forgot-password`, label: 'Reset your password' },
    footer: 'If it was you, wait 15 minutes, then try again.',
  })

export const membershipDeletedEmail = ({ at = new Date() }: { at?: Date } = {}): Email =>
  render({
    subject: SUBJECTS.deleted,
    preheader: 'Everything in your ledger has been erased.',
    heading: 'Your membership was deleted',
    paragraphs: [
      `Your Portofoliu membership and everything in its ledger were deleted on ${stampOf(at)}. ` +
        'Backup copies age out on their own, none kept beyond about twelve months.',
      'Signing up again starts a new, empty ledger.',
    ],
    footer: `If you did not delete it, write to ${SUPPORT_ADDRESS}.`,
  })

export const newAccountEmail = ({
  email,
  name,
  id,
}: {
  email: string
  name: string | null
  id: number | string
}): Email =>
  render({
    subject: `${NEW_ACCOUNT_SUBJECT_PREFIX}${email}`,
    preheader: 'A new member confirmed their address.',
    heading: 'A new membership is set up',
    paragraphs: [
      `${email}${name === null || name.trim() === '' ? '' : ` (${name.trim()})`} confirmed the ` +
        'address and set a password. The membership is active and holds an empty ledger.',
    ],
    action: { href: `${CMS_ORIGIN}/admin/collections/users/${id}`, label: 'Open the user' },
    footer:
      'For your records. Nothing needs doing: registration is open. To stop a membership, set ' +
      'its status to Suspended.',
  })
