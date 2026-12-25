import { describe, expect, it } from 'bun:test'
import { en, ro } from '@/i18n/messages'
import { ApiError } from './api'
import { CANCELLED, errorText, signInCodeOf, signInErrorText } from './errors'

const SERVER_TEXT = 'That is more units than the holding has.'

describe('errorText', () => {
  it('names the currency of the cost, and keeps the words of the server when it was not sent', () => {
    const refused = (about: string | null) =>
      new ApiError('In USD.', 400, 'trade-currency', {}, about)
    expect(errorText(refused('USD'), ro)).toContain('Scrie suma în USD')
    expect(errorText(refused(null), ro)).toBe('In USD.')
  })

  it('has the same refusals in both languages', () => {
    expect(Object.keys(ro.common.failures)).toEqual(Object.keys(en.common.failures))
  })

  it('says a refusal it knows in the language of the app', () => {
    const refused = new ApiError(SERVER_TEXT, 400, 'trade-too-many')
    expect(errorText(refused, ro)).toContain('Sunt mai multe unități')
    expect(errorText(refused, en)).toContain('more units than the holding has')
  })

  it('keeps the words of the server for a refusal it does not know', () => {
    expect(errorText(new ApiError(SERVER_TEXT, 400, 'newer-than-this-app'), ro)).toBe(SERVER_TEXT)
    expect(errorText(new ApiError(SERVER_TEXT, 400), ro)).toBe(SERVER_TEXT)
  })
})

describe('signInCodeOf', () => {
  const callback = (query: string) => `portofoliu://auth-callback?${query}`

  it('gives the code of this sign-in', () => {
    expect(signInCodeOf(callback('code=abc&state=s1'), 's1')).toBe('abc')
  })

  // Both the sign-in screen and the check before a deletion show this text. It throws before a
  // code is exchanged, so a failure cannot leave a session behind.
  it.each([
    ['error=provider_error&state=s1', 'failed'],
    ['error=sign_in_failed&state=s1', 'failed'],
    ['error=access_denied&state=other', 'failed'],
    ['code=abc&state=other', 'failed'],
    ['state=s1', 'failed'],
    ['error=access_denied&state=s1', null],
    ['error=rate_limited&state=s1', 'too-many-attempts'],
    ['error=registration_full&state=s1', 'registration-full'],
    ['error=account_suspended&state=s1', 'account-suspended'],
  ] as const)('tells %s as %s in both languages', (query, told) => {
    for (const t of [en, ro]) {
      for (const failed of [t.auth.browserFailed, t.auth.socialFailed]) {
        let text: string | null = 'no error'
        try {
          signInCodeOf(callback(query), 's1')
        } catch (error) {
          text = signInErrorText(error, t, failed)
        }
        const known: Readonly<Record<string, string>> = t.common.failures
        expect(text).toBe(told === null ? null : told === 'failed' ? failed : (known[told] ?? ''))
      }
    }
  })
})

describe('signInErrorText', () => {
  it('says a refusal in the language of the app, and nothing when the member closed the window', () => {
    const suspended = new ApiError('Suspended.', 403, 'account-suspended')
    expect(signInErrorText(suspended, ro, 'otherwise')).toContain('suspendat')
    expect(signInErrorText(new Error(CANCELLED), ro, 'otherwise')).toBeNull()
    expect(signInErrorText(new Error('ASAuthorization 1000'), ro, 'otherwise')).toBe('otherwise')
  })
})
