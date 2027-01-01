import { describe, expect, it } from 'vitest'
import { driftSentence, driftsFrom, driftText, firedText, readDrift, sameDrift } from '../src'

const held = [
  { kind: 'etf', value: 750 },
  { kind: 'cash', value: 250 },
] as const

describe('a drift from the targets', () => {
  const said = driftsFrom(held, { equities: 60, cash: 27.5, bonds: 12.5 }, 5).map(driftSentence)

  it('still reads a sentence stored before crypto had its own category', () => {
    expect(driftText('Crypto and other: 6.0 points above the target of 5%', 'ro')).toBe(
      'Altele: cu 6,0 puncte peste ținta de 5%',
    )
  })

  it('names each category that is far enough away, held or not', () => {
    expect(said).toEqual([
      'Stocks and funds: 15.0 points above the target of 60%',
      'Bonds: 12.5 points below the target of 12.5%',
    ])
    expect(driftsFrom(held, { equities: 75, cash: 25 }, 1)).toEqual([])
    expect(driftsFrom([], { equities: 75, cash: 25 }, 1)).toEqual([])
  })

  it('counts a category at the limit itself', () => {
    expect(driftsFrom(held, { equities: 70, cash: 30 }, 5)).toHaveLength(2)
    // 93 less 92 is a little under 1 in binary.
    const nearly = [
      { kind: 'etf', value: 93 },
      { kind: 'cash', value: 7 },
    ] as const
    expect(driftsFrom(nearly, { equities: 92, cash: 8 }, 1)).toHaveLength(2)
  })

  it('reads back what it wrote, in both languages', () => {
    for (const sentence of said) {
      expect(readDrift(sentence)).not.toBeNull()
      expect(driftText(sentence, 'en')).toBe(sentence)
    }
    expect(firedText(said[1] ?? '', 'ro')).toBe('Obligațiuni: cu 12,5 puncte sub ținta de 12,5%')
  })

  it('leaves other sentences alone', () => {
    for (const other of [
      'NWR crossed above 20.00 at 21.00 EUR',
      'Silver: 2.0 points above it',
      '',
    ]) {
      expect(readDrift(other)).toBeNull()
      expect(driftText(other, 'ro')).toBeNull()
    }
  })

  it('is the same one whatever its size, until its side or its target changes', () => {
    const drift = { key: 'gold', points: 6, above: true, target: 5 } as const
    expect(sameDrift(drift, { ...drift, points: 9 })).toBe(true)
    expect(sameDrift(drift, { ...drift, above: false })).toBe(false)
    expect(sameDrift(drift, { ...drift, target: 10 })).toBe(false)
  })
})
