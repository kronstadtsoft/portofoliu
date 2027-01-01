import { expect, it } from 'vitest'
import { currentLanguage } from '../app/i18n/language'
import { inLanguageOf } from '../app/i18n/language.server'

const answeredIn = (path: string): string =>
  inLanguageOf(
    new Request(`https://portofoliu.test${path}`, { headers: { 'Accept-Language': 'ro' } }),
    currentLanguage,
  )

it('answers the phone in the language it names, and in English when it names none', () => {
  expect(answeredIn('/api/mobile/return?lang=ro')).toBe('ro')
  expect(answeredIn('/api/mobile/return')).toBe('en')
  expect(answeredIn('/api/other?lang=ro')).toBe('en')
  expect(answeredIn('/welcome')).toBe('ro')
})
