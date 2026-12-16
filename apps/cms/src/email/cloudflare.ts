import type { EmailAdapter } from 'payload'
import { isUndeliverableAddress } from './deliverable'
import { emailTemplateName } from './templates'

const SENDER_PATTERN = /^\s*(?:"([^"]*)"|([^<]*?))\s*<([^>]+)>\s*$/

interface Sender {
  readonly email: string
  readonly name: string
}

function parseSender(value: unknown, fallback: Sender): Sender {
  if (typeof value === 'object' && value !== null) {
    const record = value as { address?: unknown; name?: unknown }
    return {
      email: typeof record.address === 'string' ? record.address : fallback.email,
      name: typeof record.name === 'string' ? record.name : fallback.name,
    }
  }
  if (typeof value !== 'string' || value.trim() === '') {
    return fallback
  }
  const match = SENDER_PATTERN.exec(value)
  if (match === null) {
    return { email: value.trim(), name: fallback.name }
  }
  return { email: (match[3] ?? '').trim(), name: (match[1] ?? match[2] ?? fallback.name).trim() }
}

function toRecipient(value: unknown): string | EmailAddress | null {
  if (typeof value === 'string' && value.trim() !== '') {
    return value.trim()
  }
  if (typeof value === 'object' && value !== null) {
    const record = value as { address?: unknown; name?: unknown }
    if (typeof record.address === 'string') {
      return { email: record.address, name: typeof record.name === 'string' ? record.name : '' }
    }
  }
  return null
}

function toRecipients(value: unknown): (string | EmailAddress)[] {
  const values = Array.isArray(value) ? value : [value]
  return values.map(toRecipient).filter((entry): entry is string | EmailAddress => entry !== null)
}

function toBody(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

const addressOf = (recipient: string | EmailAddress): string =>
  typeof recipient === 'string' ? recipient : recipient.email

const isUndeliverable = (recipient: string | EmailAddress): boolean =>
  isUndeliverableAddress(addressOf(recipient))

interface CloudflareEmailOptions {
  readonly binding: () => SendEmail | undefined
  readonly defaultFromAddress: string
  readonly defaultFromName: string
}

export const cloudflareEmailAdapter =
  ({
    binding,
    defaultFromAddress,
    defaultFromName,
  }: CloudflareEmailOptions): EmailAdapter<EmailSendResult> =>
  ({ payload }) => ({
    name: 'cloudflare',
    defaultFromAddress,
    defaultFromName,
    sendEmail: async (message) => {
      const subject = typeof message['subject'] === 'string' ? message['subject'] : ''
      const template = emailTemplateName(subject)
      const addressed = toRecipients(message['to'])
      if (addressed.length === 0) {
        throw new Error('Refusing to send an email with no recipient.')
      }
      const to = addressed.filter((recipient) => !isUndeliverable(recipient))
      if (to.length === 0) {
        payload.logger.info({
          msg: 'email dropped: reserved recipient domain',
          template,
          recipients: addressed.length,
        })
        return { messageId: '' }
      }
      const email = binding()
      if (email === undefined) {
        throw new Error(
          'The EMAIL binding is not available. Email can only be sent from the deployed ' +
            'Worker; see `send_email` in apps/cms/wrangler.jsonc.',
        )
      }
      const from = parseSender(message.from, {
        email: defaultFromAddress,
        name: defaultFromName,
      })
      const replyTo = toRecipient(message['replyTo'])
      const html = toBody(message['html'])
      const text = toBody(message['text'])
      const result = await email.send({
        to,
        from,
        subject,
        ...(replyTo === null ? {} : { replyTo }),
        ...(html === undefined ? {} : { html }),
        ...(text === undefined ? {} : { text }),
      })
      payload.logger.info({ msg: 'email sent', template, recipients: to.length })
      return result
    },
  })
