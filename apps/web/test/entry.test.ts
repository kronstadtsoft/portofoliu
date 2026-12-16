import { describe, expect, it } from 'vitest'
import * as entry from '../workers/app'

describe('the worker entry module', () => {
  it('exports only the handler and classes, which is all wrangler accepts at runtime', () => {
    const plain = Object.entries(entry)
      .filter(([name, value]) => name !== 'default' && typeof value !== 'function')
      .map(([name]) => name)

    expect(plain).toEqual([])
  })
})
