import { FRONT_DOOR_HEADER, MCP_FRONT_DOOR_HEADER, secretAccepted } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'

const SECRET = 'a-front-door-secret-value'

describe('secretAccepted', () => {
  it('accepts the secret it was given', async () => {
    await expect(secretAccepted(SECRET, SECRET)).resolves.toBe(true)
  })

  it('refuses a value of the same length that differs', async () => {
    await expect(secretAccepted(`${SECRET.slice(0, -1)}X`, SECRET)).resolves.toBe(false)
  })

  it('refuses a prefix, a suffix and a much longer guess alike', async () => {
    await expect(secretAccepted(SECRET.slice(0, 5), SECRET)).resolves.toBe(false)
    await expect(secretAccepted(`${SECRET}extra`, SECRET)).resolves.toBe(false)
    await expect(secretAccepted('x'.repeat(4096), SECRET)).resolves.toBe(false)
  })

  it('refuses everything when no secret is configured', async () => {
    await expect(secretAccepted('', '')).resolves.toBe(false)
    await expect(secretAccepted(SECRET, '')).resolves.toBe(false)
    await expect(secretAccepted(SECRET, undefined)).resolves.toBe(false)
  })
})

describe('FRONT_DOOR_HEADER', () => {
  it('is the one spelling both apps read and write', () => {
    expect(new Headers({ [FRONT_DOOR_HEADER]: SECRET }).get('X-Signup-Secret')).toBe(SECRET)
    expect(new Headers({ [MCP_FRONT_DOOR_HEADER]: SECRET }).get('X-Mcp-Front-Door')).toBe(SECRET)
  })
})
