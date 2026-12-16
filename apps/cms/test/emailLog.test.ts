import type { Payload } from 'payload'
import { describe, expect, it, vi } from 'vitest'
import { cloudflareEmailAdapter } from '../src/email/cloudflare'
import { emailTemplateName, resetPasswordEmail, verifyEmail } from '../src/email/templates'

const verifyEmailSubject = (): string => verifyEmail({ token: 't' }).subject

const resetPasswordSubject = (): string =>
  resetPasswordEmail({ minutesLeft: 60, token: 't', user: null }).subject

const APPLICANT = 'applicant@gmail.com'

const send = vi.fn(async () => ({ messageId: 'mid' }))

const harness = () => {
  const info = vi.fn()
  send.mockClear()
  const adapter = cloudflareEmailAdapter({
    binding: () => ({ send }) as unknown as SendEmail,
    defaultFromAddress: 'no-reply@portofoliu.app',
    defaultFromName: 'Portofoliu',
  })({ payload: { logger: { info } } as unknown as Payload })
  return { adapter, info }
}

describe('emailTemplateName', () => {
  it('names each template without repeating the subject it was built from', () => {
    expect(emailTemplateName(verifyEmailSubject())).toBe('verify-email')
    expect(emailTemplateName(resetPasswordSubject())).toBe('reset-password')
  })

  it('falls back to a constant rather than echoing an unrecognised subject', () => {
    expect(emailTemplateName(`Something else about ${APPLICANT}`)).toBe('unnamed')
  })
})

describe('the cloudflare adapter log line', () => {
  it('logs the template and the recipient count, never the subject or an address', async () => {
    const { adapter, info } = harness()

    await adapter.sendEmail({
      to: 'owner@portofoliu.app',
      subject: `A note about ${APPLICANT}`,
      html: '<p>signed up</p>',
    })

    expect(info).toHaveBeenCalledTimes(1)
    expect(info).toHaveBeenCalledWith({
      msg: 'email sent',
      template: 'unnamed',
      recipients: 1,
    })
  })

  it('keeps the subject out of the dropped-recipient line too', async () => {
    const { adapter, info } = harness()

    const result = await adapter.sendEmail({
      to: 'typo@example.com',
      subject: 'A note about typo@example.com',
      html: '<p>signed up</p>',
    })

    expect(result).toEqual({ messageId: '' })
    expect(send).not.toHaveBeenCalled()
    expect(info).toHaveBeenCalledWith({
      msg: 'email dropped: reserved recipient domain',
      template: 'unnamed',
      recipients: 1,
    })
  })

  it('still sends the real subject to the mail binding', async () => {
    const { adapter } = harness()

    await adapter.sendEmail({
      to: 'member@gmail.com',
      subject: verifyEmailSubject(),
      html: '<p>confirm</p>',
    })

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ subject: verifyEmailSubject(), to: ['member@gmail.com'] }),
    )
  })
})
