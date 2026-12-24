import { describe, expect, it } from 'bun:test'
import { en, ro } from '@/i18n/messages'
import { ApiError } from './api'
import { errorText } from './errors'

const SERVER_TEXT = 'That is more units than the holding has.'

describe('errorText', () => {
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
