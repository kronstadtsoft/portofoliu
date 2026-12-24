import { describe, expect, it } from 'vitest'
import {
  ambiguityNote,
  BAD_GROUPS,
  echoOf,
  NOT_A_NUMBER,
  parseDecimal,
  parseTotal,
  plainDecimal,
} from '../src/decimal'

const NBSP = String.fromCodePoint(0x00_a0)
const NARROW = String.fromCodePoint(0x20_2f)
const THIN = String.fromCodePoint(0x20_09)

const numberRead = (raw: string): number | null => {
  const entry = parseDecimal(raw)
  return entry.kind === 'number' ? entry.value : null
}

describe('parseDecimal reads both notations to the same number', () => {
  it.each([
    ['1234.56', 1234.56],
    ['1,234.56', 1234.56],
    ['1.234,56', 1234.56],
    ['1 234,56', 1234.56],
    [`1${NBSP}234,56`, 1234.56],
    [`1${NARROW}234.56`, 1234.56],
    [`1${THIN}234,56`, 1234.56],
    ['1 234 567', 1_234_567],
    ['1,5', 1.5],
    ['1.5', 1.5],
    ['0.00012345', 0.000_123_45],
    ['0,00012345', 0.000_123_45],
    ['0,123', 0.123],
    ['0.123', 0.123],
    ['1234,567', 1234.567],
    ['12,3456', 12.3456],
    ['1.234.567', 1_234_567],
    ['1,234,567', 1_234_567],
    ['1,234,567.891', 1_234_567.891],
    ['1.234.567,891', 1_234_567.891],
    ['.5', 0.5],
    [',5', 0.5],
    ['  42  ', 42],
    ['007', 7],
    ['0', 0],
  ])('%j is %d', (raw, expected) => {
    expect(parseDecimal(raw)).toEqual({ kind: 'number', value: expected, ambiguous: null })
  })
})

describe('a stored number goes back into its field in full', () => {
  it.each([
    [0.000_000_5, '0.0000005'],
    [-0.000_000_012_5, '-0.0000000125'],
    [1e21, '1000000000000000000000'],
    [1.5e22, '15000000000000000000000'],
    [1234.56, '1234.56'],
    [0, '0'],
  ])('%d is written %j and read back the same', (value, text) => {
    expect(plainDecimal(value)).toBe(text)
    expect(numberRead(text)).toBe(value)
  })
})

describe('thousands grouped after a zero', () => {
  it.each(['01,234', '01.234', '-01,234', '001,234,567'])('%j is refused', (raw) => {
    expect(parseDecimal(raw)).toEqual({ kind: 'invalid', reason: BAD_GROUPS })
  })

  it('leaves an ordinary leading zero alone', () => {
    expect(numberRead('01,5')).toBe(1.5)
  })
})

describe('negative entries', () => {
  it.each([
    ['-1234.56', -1234.56],
    ['−1.234,56', -1234.56],
    ['- 12,5', -12.5],
    ['-0', 0],
  ])('%j is %d', (raw, expected) => {
    expect(numberRead(raw)).toBe(expected)
  })
})

describe('a single mark before exactly three digits is ambiguous and read as this app writes', () => {
  it('reads 1,234 as one thousand two hundred and thirty-four, and says so', () => {
    expect(parseDecimal('1,234')).toEqual({
      kind: 'number',
      value: 1234,
      ambiguous: { mark: ',', other: 1.234 },
    })
  })

  it('reads 1.234 as one point two three four, and says so', () => {
    expect(parseDecimal('1.234')).toEqual({
      kind: 'number',
      value: 1.234,
      ambiguous: { mark: '.', other: 1234 },
    })
  })

  it('keeps the sign on both readings', () => {
    expect(parseDecimal('-999,000')).toEqual({
      kind: 'number',
      value: -999_000,
      ambiguous: { mark: ',', other: -999 },
    })
  })

  it('writes the warning with both readings in full', () => {
    expect(ambiguityNote(1234, { mark: ',', other: 1.234 })).toBe(
      'Read as 1,234: a single comma before three digits groups thousands. For 1.234, type it with a point.',
    )
    expect(ambiguityNote(1.234, { mark: '.', other: 1234 })).toBe(
      'Read as 1.234: a single point is a decimal point. For 1,234, type it without the point.',
    )
  })
})

describe('what is refused rather than guessed', () => {
  it.each([
    '1e5',
    '1.2E-3',
    '12abc',
    '€12',
    '12 RON',
    '1,234,56',
    '1.23.4',
    '1,23.45',
    '1.234,567.8',
    '1 234.567,8',
    '1  234',
    '5.',
    '5,',
    '--5',
    '+5',
    '-',
    '.',
    'NaN',
    'Infinity',
    "1'234",
  ])('%j', (raw) => {
    expect(parseDecimal(raw).kind).toBe('invalid')
  })

  it('names the reason, so the field can say it', () => {
    expect(parseDecimal('12abc')).toEqual({ kind: 'invalid', reason: NOT_A_NUMBER })
    expect(parseDecimal('1e5')).toEqual({
      kind: 'invalid',
      reason: 'Write the number out in full; 1e5 notation is not read.',
    })
  })
})

describe('empty is its own answer', () => {
  it.each(['', '   ', `${NBSP}`])('%j', (raw) => {
    expect(parseDecimal(raw)).toEqual({ kind: 'empty' })
  })
})

describe('echoOf', () => {
  it('writes every digit the member typed, with a typographic minus', () => {
    expect(echoOf(1234.56)).toBe('1,234.56')
    expect(echoOf(0.000_123_45)).toBe('0.00012345')
    expect(echoOf(-1234.5)).toBe('−1,234.5')
  })
})

describe('parseDecimal on a keypad whose decimal mark is the comma', () => {
  it.each([
    ['1,234', 1.234, 1234],
    ['24.000', 24_000, 24],
  ])('reads %s as %d and names the other reading', (raw, value, other) => {
    expect(parseDecimal(raw, ',')).toMatchObject({ kind: 'number', value, ambiguous: { other } })
  })

  it('reads an unambiguous number as it always does', () => {
    expect(parseDecimal('1.234,56', ',')).toMatchObject({ value: 1234.56, ambiguous: null })
    expect(parseDecimal('12.5', ',')).toMatchObject({ value: 12.5, ambiguous: null })
  })
})

describe('parseTotal reads a sum of money', () => {
  const total = (raw: string, mark: '.' | ',') => {
    const entry = parseTotal(raw, mark)
    return entry.kind === 'number'
      ? [entry.value, entry.ambiguous === null ? null : entry.ambiguous.other]
      : null
  }

  it.each(['.', ','] as const)('as thousands before three digits, on a %s keypad', (mark) => {
    expect(total('24,000', mark)).toEqual([24_000, 24])
    expect(total('24.000', mark)).toEqual([24_000, 24])
    expect(total('-1.234', mark)).toEqual([-1234, -1.234])
  })

  it('and leaves an entry with one reading alone', () => {
    expect(total('24.5', ',')).toEqual([24.5, null])
    expect(total('24.000,50', '.')).toEqual([24_000.5, null])
    expect(total('0.500', '.')).toEqual([0.5, null])
    expect(total('abc', '.')).toBeNull()
  })
})
