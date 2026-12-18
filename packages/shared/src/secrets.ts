const FRONT_DOOR_HEADER = 'x-signup-secret'

const MCP_FRONT_DOOR_HEADER = 'x-mcp-front-door'

const HEX = 16

const HEX_DIGITS = 2

const binaryOf = (bytes: Uint8Array): string => {
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return binary
}

const base64Of = (bytes: Uint8Array): string => btoa(binaryOf(bytes))

const bytesFromBase64 = (encoded: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(encoded.replaceAll('-', '+').replaceAll('_', '/')), (glyph) =>
    glyph.charCodeAt(0),
  )

const base64url = (bytes: Uint8Array): string =>
  base64Of(bytes).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')

const NONCE_BYTES = 16

/** A fresh value for a Content-Security-Policy's `'nonce-…'`. */
const freshNonce = (): string => base64Of(crypto.getRandomValues(new Uint8Array(NONCE_BYTES)))

const digestOf = async (value: string): Promise<ArrayBuffer> =>
  crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))

const hexOf = (bytes: ArrayBuffer): string =>
  Array.from(new Uint8Array(bytes))
    .map((byte) => byte.toString(HEX).padStart(HEX_DIGITS, '0'))
    .join('')

const sha256Hex = async (value: string): Promise<string> => hexOf(await digestOf(value))

const hexDigestsMatch = (presented: string, expected: string): boolean => {
  if (presented.length !== expected.length) {
    return false
  }
  let mismatches = 0
  for (let index = 0; index < expected.length; index += 1) {
    mismatches += Math.abs(presented.charCodeAt(index) - expected.charCodeAt(index))
  }
  return mismatches === 0
}

const secretAccepted = async (
  presented: string,
  expected: string | undefined,
): Promise<boolean> => {
  if (expected === undefined || expected === '') {
    return false
  }
  const [left, right] = await Promise.all([sha256Hex(presented), sha256Hex(expected)])
  return hexDigestsMatch(left, right)
}

const ADDRESS_LIMIT_DOMAIN = 'portofoliu/address-limit/v1'

/**
 * The key a per-address rate limit counts under: an HMAC of the normalised address under a
 * secret the worker holds, separated by purpose. The limiter never sees the address, nor a plain
 * hash of it that anyone could recompute from a list of addresses.
 */
const addressLimitKey = async (
  secret: string,
  purpose: string,
  address: string,
): Promise<string> => {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const message = `${ADDRESS_LIMIT_DOMAIN}\n${purpose}\n${address.trim().toLowerCase()}`
  return `${purpose}:${hexOf(await crypto.subtle.sign('HMAC', key, encoder.encode(message)))}`
}

export {
  addressLimitKey,
  base64Of,
  base64url,
  bytesFromBase64,
  FRONT_DOOR_HEADER,
  freshNonce,
  hexDigestsMatch,
  hexOf,
  MCP_FRONT_DOOR_HEADER,
  secretAccepted,
  sha256Hex,
}
