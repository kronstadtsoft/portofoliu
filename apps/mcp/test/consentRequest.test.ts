import { describe, expect, it } from 'vitest'
import { validateRedirectUri } from '../src/redirectUri'
import { fakeClient } from './fakes/bindings'
import { askedBy, authorize, CLIENT_ID, consentEnv } from './fakes/consent'

const NAME_CAP = 60

const BAD_REQUEST = 400

const RIGHT_TO_LEFT_OVERRIDE = '‮'

const ZERO_WIDTH_SPACE = '​'

const askingFrom = (redirectUri: string) => consentEnv({ asked: { redirectUri } })

const askingAs = (clientName: string) => consentEnv({ client: fakeClient({ clientName }) })

const askingBy = (clientId: string) =>
  consentEnv({ asked: { clientId }, client: fakeClient({ clientId }) })

describe('the destination sealed into a consent request', () => {
  it('is the verified scheme and host of the redirect, never the path or query', async () => {
    const { env } = askingFrom('https://attacker.example/cb?next=%2Fsteal')

    expect((await askedBy(env))?.redirectHost).toBe('https://attacker.example')
  })

  it('keeps the port, because a port is part of what the member has to recognise', async () => {
    const { env } = askingFrom('https://client.example:8443/cb')

    expect((await askedBy(env))?.redirectHost).toBe('https://client.example:8443')
  })

  it('shows a loopback client with its scheme and host', async () => {
    for (const [uri, expected] of [
      ['http://127.0.0.1:6274/oauth/callback', 'http://127.0.0.1:6274'],
      ['http://[::1]:8787/cb', 'http://[::1]:8787'],
      ['http://localhost:3000/cb', 'http://localhost:3000'],
      ['https://127.0.0.1:8443/cb', 'https://127.0.0.1:8443'],
    ] as const) {
      const { env } = askingFrom(uri)

      expect((await askedBy(env))?.redirectHost, uri).toBe(expected)
    }
  })

  it('refuses invalid schemes, plaintext non-loopback http, IP literals, userinfo and fragments', async () => {
    for (const badUri of [
      'not-a-url-at-all',
      'customapp://claude.ai/cb',
      'evilapp://callback',
      'javascript:alert(1)',
      'data:text/html,hi',
      'http://claude.ai/cb',
      'http://192.168.1.10/cb',
      'http://0.0.0.0:8787/cb',
      'https://192.168.1.10/cb',
      'https://[2001:db8::1]/cb',
      'https://[::ffff:127.0.0.1]/cb',
      'https://intranet/cb',
      Object.assign(new URL('https://claude.ai/cb'), { username: 'u', password: 'p' }).href,
      'https://claude.ai/cb#fragment',
      'https://claude.ai/cb#',
    ]) {
      expect(validateRedirectUri(badUri).ok, badUri).toBe(false)

      const { env, kv } = askingFrom(badUri)
      const response = await authorize(env)

      expect(response.status, badUri).toBe(BAD_REQUEST)
      expect(kv.store.size, badUri).toBe(0)
    }
  })
})

describe('the client name sealed into a consent request', () => {
  it('is capped, so no name can be padded out to swamp the copy around it', async () => {
    const { env } = askingAs('A'.repeat(500))

    expect((await askedBy(env))?.clientName).toBe('A'.repeat(NAME_CAP))
  })

  it('carries no control character, newline or bidi override', async () => {
    const { env } = askingAs(
      `Portofoliu  Sync\n\nWhere approving${RIGHT_TO_LEFT_OVERRIDE}sends this`,
    )
    const ask = await askedBy(env)

    expect(ask?.clientName).toBe('Portofoliu Sync Where approving sends this')
    expect(ask?.clientName).not.toMatch(/[\p{Cc}\p{Cf}]/u)
  })

  it('falls back to the client id when the name is nothing but padding', async () => {
    const { env } = askingAs(`${ZERO_WIDTH_SPACE} \n\t `)

    expect((await askedBy(env))?.clientName).toBe(CLIENT_ID)
  })
})

describe('the client id sealed into a consent request', () => {
  it('is the registered id, which is what a reconnection is matched on', async () => {
    const { env } = askingBy('client-9')

    expect((await askedBy(env))?.clientId).toBe('client-9')
  })

  it('is untouched by the display name, so two clients named alike stay apart', async () => {
    const [one, two] = await Promise.all([
      askedBy(askingBy('client-9').env),
      askedBy(askingBy('client-8').env),
    ])

    expect(one?.clientName).toBe(two?.clientName)
    expect(one?.clientId).not.toBe(two?.clientId)
  })
})
