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

export {
  base64Of,
  base64url,
  bytesFromBase64,
  FRONT_DOOR_HEADER,
  hexDigestsMatch,
  hexOf,
  MCP_FRONT_DOOR_HEADER,
  secretAccepted,
  sha256Hex,
}
