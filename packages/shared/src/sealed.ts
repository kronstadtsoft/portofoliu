import { base64url, bytesFromBase64 } from './secrets'

const IV_BYTES = 12

/** What a key is for. Text sealed for one purpose does not open for another. */
export interface SealPurpose {
  readonly salt: string
  readonly info: string
}

async function sealingKey(secret: string, { salt, info }: SealPurpose): Promise<CryptoKey> {
  const encoder = new TextEncoder()
  const base = await crypto.subtle.importKey('raw', encoder.encode(secret), 'HKDF', false, [
    'deriveKey',
  ])
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: encoder.encode(salt),
      info: encoder.encode(info),
    },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

/** Encrypts a value with AES-256-GCM, so that nobody without the secret can read or change it. */
export async function sealJson(
  secret: string,
  purpose: SealPurpose,
  value: unknown,
): Promise<string> {
  if (secret === '') {
    throw new Error('A secret is required to seal a value.')
  }
  const key = await sealingKey(secret, purpose)
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const plain = new TextEncoder().encode(JSON.stringify(value))
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain))
  const combined = new Uint8Array(iv.byteLength + cipher.byteLength)
  combined.set(iv, 0)
  combined.set(cipher, iv.byteLength)
  return base64url(combined)
}

/** The value sealJson sealed, or null when the text was changed or sealed for something else. */
export async function openJson(
  secret: string,
  purpose: SealPurpose,
  sealed: string,
): Promise<Record<string, unknown> | null> {
  if (secret === '' || sealed === '') {
    return null
  }
  try {
    const raw = bytesFromBase64(sealed)
    if (raw.byteLength <= IV_BYTES) {
      return null
    }
    const key = await sealingKey(secret, purpose)
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: raw.slice(0, IV_BYTES) },
      key,
      raw.slice(IV_BYTES),
    )
    const parsed: unknown = JSON.parse(new TextDecoder().decode(plain))
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}
