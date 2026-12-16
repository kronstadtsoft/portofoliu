import { describe, expect, it } from 'vitest'
import { safeNext } from '../app/lib/cms.server'

describe('safeNext', () => {
  it('falls back to the root for an absent target', () => {
    expect(safeNext(null)).toBe('/')
  })

  it('keeps an ordinary in-app path', () => {
    expect(safeNext('/holdings/new')).toBe('/holdings/new')
    expect(safeNext('/accounts?x=1')).toBe('/accounts?x=1')
    expect(safeNext('/')).toBe('/')
  })

  it('refuses an absolute target on another origin', () => {
    expect(safeNext('https://evil.example/steal')).toBe('/')
    expect(safeNext('//evil.example')).toBe('/')
  })

  it('refuses a path that normalises to a scheme-relative location', () => {
    expect(safeNext('/.//evil.com')).toBe('/')
    expect(safeNext('/..//evil.com')).toBe('/')
    expect(safeNext('/a/../..//evil.com')).toBe('/')
    expect(safeNext('/.//evil.com?x=1')).toBe('/')
  })

  it('drops the origin, hash and credentials of a same-origin absolute target', () => {
    expect(safeNext('https://next.invalid/holdings?a=1#frag')).toBe('/holdings?a=1')
  })
})
