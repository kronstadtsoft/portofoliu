import { describe, expect, it } from 'vitest'
import { importKind, priceDigits } from '../src'

describe('priceDigits', () => {
  it.each([
    [0, 2],
    [12.345, 2],
    [0.5, 2],
    [0.05, 2],
    [0.345, 3],
    [0.003, 3],
    [-0.0354, 4],
    [0.000_012_34, 7],
  ])('shows %d with %d decimals', (price, digits) => {
    expect(priceDigits(price)).toBe(digits)
  })
})

describe('importKind', () => {
  it('takes a fund for a fund by its name when the list does not say', () => {
    const kindOf = (name: string, symbol: string | null = 'X') =>
      importKind({ kind: null, name, symbol } as Parameters<typeof importKind>[0])
    expect(kindOf('Vanguard FTSE All-World UCITS ETF')).toBe('etf')
    expect(kindOf('iShares Core MSCI World')).toBe('etf')
    expect(kindOf('Vanguard FTSE All-World UCITS USD Acc')).toBe('etf')
    expect(kindOf('AMUNDI MSCI WORLD')).toBe('etf')
    expect(kindOf('Growth Fund of America')).toBe('fund')
    expect(kindOf('MSCI Inc.')).toBe('stock')
    expect(kindOf('MSCI, Inc.')).toBe('stock')
    expect(kindOf('MSCI')).toBe('stock')
    expect(kindOf('Fondul Proprietatea')).toBe('stock')
    expect(kindOf('Gold coins etc.')).toBe('stock')
    expect(kindOf('ETC', 'ETC')).toBe('stock')
    expect(kindOf('Nvidia')).toBe('stock')
    expect(kindOf('Vanguard fund', null)).toBe('other')
  })
})
