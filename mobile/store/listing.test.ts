import { describe, expect, test } from 'bun:test'
import listing from './listing.json' with { type: 'json' }

// Google Play limits: title <= 30, shortDescription <= 80, fullDescription <= 4000.
describe.each(Object.entries(listing))('the %s store listing', (_language, text) => {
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
    expect(text.fullDescription.toLowerCase()).toMatch(/advice|consultanță/)
  })
})
