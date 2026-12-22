import { describe, expect, test } from 'bun:test'
import { formatMoney, formatSignedPct, formatWeight, parseDecimalInput } from './format'

describe('editorial money and percentage formatting', () => {
  test('uses typographic minus U+2212 for negative and owed figures', () => {
    expect(formatMoney(96_500, 'EUR', { whole: true, owed: true })).toBe('\u221296,500\u00A0EUR')
    expect(formatMoney(-12.5, 'USD')).toBe('\u221212.50\u00A0USD')
    expect(formatMoney(-0.001, 'EUR')).toBe('0.00\u00A0EUR')
  })

  test('formats signed percentages with neutral zero', () => {
    expect(formatSignedPct(4.26)).toBe('+4.3%')
    expect(formatSignedPct(-1.24)).toBe('\u22121.2%')
    expect(formatSignedPct(-0.01)).toBe('0.0%')
  })

  test('computes asset weights against gross assets', () => {
    expect(formatWeight(25_000, 100_000)).toBe('25.0%')
    expect(formatWeight(null, 100_000)).toBe('—')
    expect(formatWeight(100, 0)).toBe('—')
  })

  test('parses both dot and comma decimals', () => {
    expect(parseDecimalInput('1250,50')).toBe(1250.5)
    expect(parseDecimalInput(' 42.75 ')).toBe(42.75)
    expect(parseDecimalInput('')).toBeNull()
    expect(parseDecimalInput('abc')).toBeNull()
  })
})
