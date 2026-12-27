import { TWO_STEP_ISSUER } from '@portfolio/shared'

// RFC 6238 with the parameters every authenticator app supports: SHA-1, six digits, 30 seconds.
const STEP_SECONDS = 30

const DIGITS = 6

// One step either way, for a phone whose clock is a little off or a code typed at its last second.
const DRIFT_STEPS = 1

const SECRET_BYTES = 20

const RECOVERY_BYTES = 10

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

const BITS_PER_CHARACTER = 5

const BITS_PER_BYTE = 8

const base32 = (bytes: Uint8Array): string => {
  let bits = ''
  for (const byte of bytes) {
    bits += byte.toString(2).padStart(BITS_PER_BYTE, '0')
  }
  let text = ''
  for (let at = 0; at < bits.length; at += BITS_PER_CHARACTER) {
    const group = bits.slice(at, at + BITS_PER_CHARACTER).padEnd(BITS_PER_CHARACTER, '0')
    text += BASE32.charAt(Number.parseInt(group, 2))
  }
  return text
}

const bytesFromBase32 = (text: string): Uint8Array<ArrayBuffer> => {
  let bits = ''
  for (const character of text) {
    bits += BASE32.indexOf(character).toString(2).padStart(BITS_PER_CHARACTER, '0')
  }
  const bytes = new Uint8Array(Math.floor(bits.length / BITS_PER_BYTE))
  for (let at = 0; at < bytes.length; at += 1) {
    bytes[at] = Number.parseInt(bits.slice(at * BITS_PER_BYTE, (at + 1) * BITS_PER_BYTE), 2)
  }
  return bytes
}

const random = (length: number): Uint8Array => crypto.getRandomValues(new Uint8Array(length))

const mintTotpSecret = (): string => base32(random(SECRET_BYTES))

/** Sixteen characters, 80 bits: enough that a plain digest of it cannot be guessed back. */
const mintRecoveryCode = (): string => base32(random(RECOVERY_BYTES))

const stepAt = (now: Date): number => Math.floor(now.getTime() / 1000 / STEP_SECONDS)

const codeForStep = async (key: CryptoKey, step: number): Promise<string> => {
  const counter = new DataView(new ArrayBuffer(8))
  counter.setBigUint64(0, BigInt(step))
  const mac = new DataView(await crypto.subtle.sign('HMAC', key, counter.buffer))
  const offset = mac.getUint8(mac.byteLength - 1) & 0x0f
  const number = mac.getUint32(offset) & 0x7f_ff_ff_ff
  return String(number % 10 ** DIGITS).padStart(DIGITS, '0')
}

const signingKey = (secret: string): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', bytesFromBase32(secret), { name: 'HMAC', hash: 'SHA-1' }, false, [
    'sign',
  ])

const totpAt = async (secret: string, now: Date): Promise<string> =>
  codeForStep(await signingKey(secret), stepAt(now))

/** The 30-second step a code belongs to, or null when it is not a current code of this secret. */
const matchingStep = async (secret: string, code: string, now: Date): Promise<number | null> => {
  const key = await signingKey(secret)
  const current = stepAt(now)
  for (let step = current - DRIFT_STEPS; step <= current + DRIFT_STEPS; step += 1) {
    if ((await codeForStep(key, step)) === code) {
      return step
    }
  }
  return null
}

/** What the QR code holds, in the format authenticator apps read. */
const otpauthUri = (secret: string, account: string): string =>
  `otpauth://totp/${encodeURIComponent(`${TWO_STEP_ISSUER}:${account}`)}?` +
  new URLSearchParams({ secret, issuer: TWO_STEP_ISSUER }).toString()

export { base32, matchingStep, mintRecoveryCode, mintTotpSecret, otpauthUri, totpAt }
