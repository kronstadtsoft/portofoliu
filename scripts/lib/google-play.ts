import { createSign } from 'node:crypto'

const b64url = (input: string | Buffer): string => Buffer.from(input).toString('base64url')

/** Signed JWT assertion a Google Play service account exchanges for an OAuth access token. */
function serviceAccountAssertion(
  account: { client_email: string; private_key: string },
  now = Math.floor(Date.now() / 1000),
): string {
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = b64url(
    JSON.stringify({
      iss: account.client_email,
      scope: 'https://www.googleapis.com/auth/androidpublisher',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }),
  )
  const signature = createSign('RSA-SHA256').update(`${header}.${claims}`).sign(account.private_key)
  return `${header}.${claims}.${b64url(signature)}`
}

export { serviceAccountAssertion }
