import { headersKey, learnImport, NO_IMPORT_MEMORY } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { IMPORT_MEMORY_REFUSED, UserSettings } from '../src/collections/UserSettings'

const field = UserSettings.fields.find(
  (entry) => 'name' in entry && entry.name === 'importMemory',
) as unknown as { validate: (value: unknown) => true | string }

describe('user-settings importMemory', () => {
  it('takes what an import learns, and null to forget it', () => {
    const learnt = learnImport(NO_IMPORT_MEMORY, {
      layout: {
        list: 'holdings',
        headers: headersKey(['Product', 'Code']) ?? '',
        columns: { isin: 1, name: 0 },
        decimalMark: ',',
        currency: 'EUR',
      },
      guessed: false,
      symbols: { US0378331005: 'AAPL' },
    })
    expect(field.validate(learnt)).toBe(true)
    expect(field.validate(null)).toBe(true)
  })

  it('refuses anything else', () => {
    for (const value of ['notes', { layouts: [] }, { layouts: [], symbols: { a: 'b' } }]) {
      expect(field.validate(value), JSON.stringify(value)).toBe(IMPORT_MEMORY_REFUSED)
    }
  })
})
