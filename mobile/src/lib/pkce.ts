import * as Crypto from 'expo-crypto'

const VERIFIER_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~'

export function randomToken(length: number): string {
  const bytes = Crypto.getRandomBytes(length * 2)
  const size = VERIFIER_ALPHABET.length
  const limit = 256 - (256 % size)
  let out = ''
  for (const byte of bytes) {
    if (byte < limit && out.length < length) {
      out += VERIFIER_ALPHABET.charAt(byte % size)
    }
  }
  while (out.length < length) {
    const extra = Crypto.getRandomBytes(length)
    for (const byte of extra) {
      if (byte < limit && out.length < length) {
        out += VERIFIER_ALPHABET.charAt(byte % size)
      }
    }
  }
  return out
}

export async function createPkcePair(): Promise<{
  readonly verifier: string
  readonly challenge: string
  readonly state: string
}> {
  const verifier = randomToken(64)
  const base64 = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, {
    encoding: Crypto.CryptoEncoding.BASE64,
  })
  const challenge = base64.replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
  const state = randomToken(32)
  return { verifier, challenge, state }
}
