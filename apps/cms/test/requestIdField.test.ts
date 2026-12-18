import type { TextFieldSingleValidation } from 'payload'
import { describe, expect, it } from 'vitest'
import { requestIdField } from '../src/fields/requestId'

const validate = requestIdField.validate as TextFieldSingleValidation

const verdict = (value: string | null | undefined) =>
  validate(value, {} as Parameters<TextFieldSingleValidation>[1])

describe('the requestId a create carries', () => {
  it('takes the ids the MCP server accepts, and none at all', () => {
    expect(verdict('f2c1a8f0-7d2e-4c55-9a51-0b3e1d2c4f6a')).toBe(true)
    expect(verdict(undefined)).toBe(true)
    expect(verdict(null)).toBe(true)
  })

  it('refuses one too short, too long or with other characters', () => {
    expect(verdict('short')).toEqual(expect.any(String))
    expect(verdict('x'.repeat(65))).toEqual(expect.any(String))
    expect(verdict('has spaces in it')).toEqual(expect.any(String))
  })
})
