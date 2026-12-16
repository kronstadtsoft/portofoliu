import { describe, expect, it } from 'vitest'
import { inBatches } from '../src/inList'

const numbered = (count: number): readonly number[] =>
  Array.from({ length: count }, (_, index) => index + 1)

describe('inBatches', () => {
  it('gives no batch for no values, so the caller sends no query', () => {
    expect(inBatches([])).toEqual([])
  })

  it('keeps 50 values in one batch', () => {
    expect(inBatches(numbered(50)).map((batch) => [batch[0], batch.at(-1)])).toEqual([[1, 50]])
  })

  it('splits 120 values into batches of 50, 50 and 20 in their order', () => {
    const batches = inBatches(numbered(120))

    expect(batches.map((batch) => [batch.length, batch[0], batch.at(-1)])).toEqual([
      [50, 1, 50],
      [50, 51, 100],
      [20, 101, 120],
    ])
  })

  it('binds a repeated value once', () => {
    expect(inBatches(['AAPL', 'SNN.RO', 'AAPL'])).toEqual([['AAPL', 'SNN.RO']])
  })
})
