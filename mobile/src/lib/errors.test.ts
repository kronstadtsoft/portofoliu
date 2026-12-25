import { describe, expect, it } from 'bun:test'
import { en, ro } from '@/i18n/messages'
import { ApiError } from './api'
import { CANCELLED, callbackError, errorText, signInErrorText } from './errors'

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

describe('callbackError', () => {
  it('is silent only when the member turned back', () => {
    const said = (name: string | null) => signInErrorText(callbackError(name), ro, 'otherwise')
    expect(said('access_denied')).toBeNull()
    expect(said('rate_limited')).toContain('Prea multe încercări')
    expect(said('registration_full')).toContain('Înscrierile')
    expect(said('provider_error')).toBe('otherwise')
    expect(said(null)).toBe('otherwise')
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
