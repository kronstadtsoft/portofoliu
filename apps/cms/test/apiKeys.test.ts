import {
  API_KEY_BODY_LENGTH,
  API_KEY_BYTES,
  API_KEY_MARKER,
  API_KEY_PREFIX_LENGTH,
  apiKeyPrefixOf,
  bearerApiKey,
  hexDigestsMatch,
  mintApiKeyToken,
  sha256Hex,
} from '@portfolio/shared'
import { describe, expect, it } from 'vitest'

const BITS_PER_BYTE = 8

const SAMPLE = 500

const BASE64URL = /^[A-Za-z0-9_-]+$/

const sent = (value: string): Headers => new Headers({ authorization: value })

const many = (): string[] => Array.from({ length: SAMPLE }, () => mintApiKeyToken())

describe('the token a personal key is minted from', () => {
  it('is a pat_ marker in front of 256 bits of randomness', () => {
    const token = mintApiKeyToken()

    expect(API_KEY_BYTES * BITS_PER_BYTE).toBe(256)
    expect(token.startsWith(API_KEY_MARKER)).toBe(true)
    expect(token).toHaveLength(API_KEY_MARKER.length + API_KEY_BODY_LENGTH)
    expect(token.slice(API_KEY_MARKER.length)).toMatch(BASE64URL)
  })

  it('never mints the same token twice', () => {
    expect(new Set(many()).size).toBe(SAMPLE)
  })

  it('derives a prefix short enough to show and long enough to find one row by', () => {
    const tokens = many()

    for (const token of tokens) {
      const prefix = apiKeyPrefixOf(token)
      expect(prefix).toHaveLength(API_KEY_MARKER.length + API_KEY_PREFIX_LENGTH)
      expect(token.startsWith(prefix)).toBe(true)
      expect(prefix.length).toBeLessThan(token.length)
    }
    expect(new Set(tokens.map(apiKeyPrefixOf)).size).toBe(SAMPLE)
  })
})

describe('the Authorization header the strategy answers to', () => {
  it('reads a pat_ bearer, whatever case the scheme is written in', () => {
    const token = mintApiKeyToken()

    expect(bearerApiKey(sent(`Bearer ${token}`))).toBe(token)
    expect(bearerApiKey(sent(`bearer ${token}`))).toBe(token)
    expect(bearerApiKey(sent(`BEARER ${token}`))).toBe(token)
  })

  it('ignores the agent key scheme and a session JWT alike', () => {
    const token = mintApiKeyToken()

    expect(bearerApiKey(sent(`users API-Key ${token}`))).toBeNull()
    expect(
      bearerApiKey(sent('Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.signature')),
    ).toBeNull()
    expect(bearerApiKey(sent(`Bearer  ${token}`))).toBeNull()
    expect(bearerApiKey(sent(token))).toBeNull()
    expect(bearerApiKey(new Headers())).toBeNull()
  })

  it('refuses a token of the wrong length, so a probe never reaches the database', () => {
    const body = mintApiKeyToken().slice(API_KEY_MARKER.length)

    expect(bearerApiKey(sent(`Bearer ${API_KEY_MARKER}${body.slice(1)}`))).toBeNull()
    expect(bearerApiKey(sent(`Bearer ${API_KEY_MARKER}${body}A`))).toBeNull()
    expect(bearerApiKey(sent(`Bearer ${API_KEY_MARKER}${body.slice(1)}+`))).toBeNull()
  })

  it('refuses a prefix presented on its own', () => {
    const prefix = apiKeyPrefixOf(mintApiKeyToken())

    expect(bearerApiKey(sent(`Bearer ${prefix}`))).toBeNull()
    expect(bearerApiKey(sent(`Bearer ${API_KEY_MARKER}`))).toBeNull()
  })
})

describe('comparing a presented token against a stored hash', () => {
  it('matches only when every hex character does', async () => {
    const token = mintApiKeyToken()
    const stored = await sha256Hex(token)

    expect(hexDigestsMatch(await sha256Hex(token), stored)).toBe(true)
    expect(hexDigestsMatch(await sha256Hex(mintApiKeyToken()), stored)).toBe(false)
    expect(
      hexDigestsMatch(`${stored.slice(0, -1)}${stored.endsWith('0') ? '1' : '0'}`, stored),
    ).toBe(false)
    expect(hexDigestsMatch(`${stored.startsWith('0') ? '1' : '0'}${stored.slice(1)}`, stored)).toBe(
      false,
    )
  })

  it('refuses a hash of the wrong length without reading past it', () => {
    const stored = 'a'.repeat(64)

    expect(hexDigestsMatch(stored, stored)).toBe(true)
    expect(hexDigestsMatch(stored.slice(0, -1), stored)).toBe(false)
    expect(hexDigestsMatch(`${stored}a`, stored)).toBe(false)
    expect(hexDigestsMatch('', stored)).toBe(false)
  })
})
