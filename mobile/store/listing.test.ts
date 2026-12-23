import { describe, expect, test } from 'bun:test'
import listing from './listing.json' with { type: 'json' }

const DISCLAIMERS: Record<keyof typeof listing, string> = {
  en: 'Nothing here is financial advice. Portofoliu is a personal record and does not execute trades, hold custody of funds, or provide brokerage or lending services.',
  ro: 'Nimic din aplicație nu reprezintă consultanță financiară. Portofoliu este un registru personal și nu execută tranzacții, nu păstrează fonduri și nu oferă servicii de brokeraj sau creditare.',
}

// Google Play limits: title <= 30, shortDescription <= 80, fullDescription <= 4000.
describe.each(Object.entries(listing))('the %s store listing', (language, text) => {
  test('fits Google Play and App Store character limits', () => {
    expect(text.title.length).toBeLessThanOrEqual(30)
    expect(text.shortDescription.length).toBeLessThanOrEqual(80)
    expect(text.fullDescription.length).toBeLessThanOrEqual(4000)
  })

  test('uses clean typography and proper Romanian diacritics (never cedillas)', () => {
    const all = `${text.title} ${text.shortDescription} ${text.fullDescription}`
    expect(all).not.toMatch(/[–—]/)
    expect(all).not.toMatch(/[şţŞŢ]/)
  })

  test('explicitly disclaims financial advice and brokerage', () => {
    expect(text.fullDescription).toContain(DISCLAIMERS[language as keyof typeof listing])
  })
})

describe('store compliance documents', () => {
  const folder = new URL('./', import.meta.url).pathname
  const documents = [...new Bun.Glob('*.md').scanSync(folder)]

  test('includes checklist, privacy/data safety, and reviewer access notes', () => {
    expect(documents).toContain('CHECKLIST.md')
    expect(documents).toContain('privacy-and-data-safety.md')
    expect(documents).toContain('REVIEWER-ACCESS.md')
  })
})
