import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PendingFiring } from '../src/alertRetry'
import type { PushDeviceDoc } from '../src/cmsAlerts'
import { pushConfigured, pushFirings } from '../src/push'

const NOW = new Date('2026-12-27T12:10:00.000Z')

const HALF_HOUR = Date.parse('2026-12-27T12:00:00.000Z') / 1000

const IOS: PushDeviceDoc = { id: 1, platform: 'ios', token: 'a'.repeat(64), locale: 'en' }

const ANDROID: PushDeviceDoc = {
  id: 2,
  platform: 'android',
  token: 'fcm-token-of-a-phone:APA91',
  locale: 'ro',
}

const firing = (over: Partial<PendingFiring> = {}): PendingFiring => ({
  owner: 7,
  alert: 11,
  firedAt: NOW.toISOString(),
  message: 'ASML.AS crossed below 600.00 at 599.50 EUR',
  price: 599.5,
  currency: 'EUR',
  link: '/research/3',
  ...over,
})

const pemOf = async (key: CryptoKey): Promise<string> => {
  const bytes = new Uint8Array((await crypto.subtle.exportKey('pkcs8', key)) as ArrayBuffer)
  return `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...bytes))}\n-----END PRIVATE KEY-----`
}

const ec = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
  'sign',
  'verify',
])) as CryptoKeyPair

const rsa = (await crypto.subtle.generateKey(
  {
    name: 'RSASSA-PKCS1-v1_5',
    hash: 'SHA-256',
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
  },
  true,
  ['sign', 'verify'],
)) as CryptoKeyPair

const apnsKey = await pemOf(ec.privateKey)

const googleKey = await pemOf(rsa.privateKey)

// Tokens are kept between runs by key, so every test has its own keys.
let run = 0

const envOf = (): Env => {
  run += 1
  return {
    APNS_KEY: apnsKey,
    APNS_KEY_ID: `KEY${run}`,
    APNS_TEAM_ID: 'TEAM',
    FCM_SERVICE_ACCOUNT: JSON.stringify({
      project_id: 'phones',
      client_email: `sender-${run}@phones.example`,
      private_key: googleKey,
    }),
  } as Env
}

interface Call {
  readonly url: string
  readonly headers: Headers
  readonly body: string
}

let calls: Call[] = []
let answers: Record<string, () => Response> = {}

const bytesOf = (part: string): Uint8Array =>
  Uint8Array.from(atob(part.replaceAll('-', '+').replaceAll('_', '/')), (char) =>
    char.charCodeAt(0),
  )

const jsonOf = (part: string | undefined): unknown =>
  JSON.parse(new TextDecoder().decode(bytesOf(part ?? '')))

const to = (host: string): readonly Call[] => calls.filter(({ url }) => url.includes(host))

beforeEach(() => {
  calls = []
  answers = {
    'oauth2.googleapis.com': () => Response.json({ access_token: 'google', expires_in: 3599 }),
  }
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    calls.push({ url, headers: new Headers(init.headers), body: String(init.body) })
    const answer = Object.entries(answers).find(([host]) => new URL(url).host === host)
    return Promise.resolve(answer?.[1]() ?? Response.json({}))
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('sending price alerts to phones', () => {
  it('sends to an iPhone with a key token that Apple can check', async () => {
    const env = envOf()
    const outcome = await pushFirings(env, [IOS], [firing()], NOW)

    expect(outcome).toEqual({ pushed: 1, gone: [], errors: [] })
    const [call] = calls
    expect(call?.url).toBe(`https://api.push.apple.com/3/device/${IOS.token}`)
    expect(call?.headers.get('apns-topic')).toBe('ro.kronstadtsoft.portofoliu')
    expect(call?.headers.get('apns-push-type')).toBe('alert')
    expect(JSON.parse(call?.body ?? '')).toEqual({
      aps: {
        alert: { title: 'Price alert', body: 'ASML.AS crossed below 600.00, at 599.50\u00A0EUR' },
      },
      body: { source: 'portofoliu-price-alert', link: '/research/3' },
    })

    const token = call?.headers.get('authorization')?.replace('bearer ', '') ?? ''
    const [header, claims, signature] = token.split('.')
    expect(jsonOf(header)).toEqual({ alg: 'ES256', kid: env.APNS_KEY_ID })
    expect(jsonOf(claims)).toEqual({ iss: 'TEAM', iat: HALF_HOUR })
    expect(
      await crypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        ec.publicKey,
        bytesOf(signature ?? ''),
        new TextEncoder().encode(`${header}.${claims}`),
      ),
    ).toBe(true)
  })

  it('sends to an Android phone in its own language, with one sign-in for all', async () => {
    const second = { ...ANDROID, id: 3, token: 'fcm-token-of-another:APA91' }
    const env = envOf()
    await pushFirings(env, [ANDROID, second], [firing(), firing({ alert: 12 })], NOW)
    await pushFirings(env, [second], [firing()], NOW)

    expect(to('oauth2')).toHaveLength(1)
    const [first] = to('fcm.googleapis.com')
    expect(first?.url).toBe('https://fcm.googleapis.com/v1/projects/phones/messages:send')
    expect(first?.headers.get('authorization')).toBe('Bearer google')
    const { message } = JSON.parse(first?.body ?? '') as {
      message: { token: string; data: Record<string, string> }
    }
    expect(message.token).toBe(ANDROID.token)
    expect(message.data).toMatchObject({
      channelId: 'portofoliu-alerts',
      title: 'Alertă de preț',
      message: 'ASML.AS a scăzut sub 600,00, la 599,50\u00A0EUR',
    })
    expect(JSON.parse(String(message.data['body']))).toEqual({
      source: 'portofoliu-price-alert',
      link: '/research/3',
    })
  })

  it('tries a sign-in that fails once, for all phones', async () => {
    answers['oauth2.googleapis.com'] = () => new Response('', { status: 503 })
    const second = { ...ANDROID, id: 3 }

    const outcome = await pushFirings(
      envOf(),
      [ANDROID, second],
      [firing(), firing({ alert: 12 })],
      NOW,
    )
    expect(calls).toHaveLength(1)
    expect(outcome).toMatchObject({ pushed: 0, gone: [] })
    expect(outcome.errors).toEqual([expect.stringContaining('Google sign-in answered 503')])
  })

  it('keeps every phone when the keys belong to another app', async () => {
    answers['fcm.googleapis.com'] = () =>
      Response.json({ error: { details: [{ errorCode: 'SENDER_ID_MISMATCH' }] } }, { status: 403 })
    answers['api.push.apple.com'] = () =>
      Response.json({ reason: 'DeviceTokenNotForTopic' }, { status: 400 })

    const outcome = await pushFirings(envOf(), [IOS, ANDROID], [firing()], NOW)
    expect(outcome).toMatchObject({ pushed: 0, gone: [] })
    expect(outcome.errors).toHaveLength(2)
  })

  it('counts many alerts in one notification', async () => {
    const many = [1, 2, 3, 4].map((alert) => firing({ alert }))
    await pushFirings(envOf(), [IOS], many, NOW)

    expect(calls).toHaveLength(1)
    expect(calls[0]?.body).toContain('4 price alerts fired')
  })

  it('names the phones that no longer take alerts', async () => {
    answers['api.push.apple.com'] = () => Response.json({ reason: 'Unregistered' }, { status: 410 })
    answers['fcm.googleapis.com'] = () =>
      Response.json({ error: { details: [{ errorCode: 'UNREGISTERED' }] } }, { status: 404 })

    const outcome = await pushFirings(envOf(), [IOS, ANDROID], [firing()], NOW)
    expect(outcome.pushed).toBe(0)
    expect([...outcome.gone].sort()).toEqual([1, 2])
    expect(outcome.errors).toEqual([])
  })

  it('reaches a build signed for development through the test service', async () => {
    const unknown = () => Response.json({ reason: 'BadDeviceToken' }, { status: 400 })
    answers['api.push.apple.com'] = unknown
    expect(await pushFirings(envOf(), [IOS], [firing()], NOW)).toMatchObject({ pushed: 1 })

    answers['api.sandbox.push.apple.com'] = unknown
    expect(await pushFirings(envOf(), [IOS], [firing()], NOW)).toMatchObject({
      pushed: 0,
      gone: [1],
    })
  })

  it('keeps a phone when only the test service has a fault', async () => {
    answers['api.push.apple.com'] = () =>
      Response.json({ reason: 'BadDeviceToken' }, { status: 400 })
    answers['api.sandbox.push.apple.com'] = () => new Response('', { status: 503 })

    const outcome = await pushFirings(envOf(), [IOS], [firing()], NOW)
    expect(outcome).toMatchObject({ pushed: 0, gone: [] })
    expect(outcome.errors).toEqual([expect.stringContaining('APNs sandbox answered 503')])
  })

  it('sends the other alerts when one of them fails', async () => {
    let first = true
    answers['api.push.apple.com'] = () => {
      const status = first ? 500 : 200
      first = false
      return new Response('{}', { status })
    }

    const outcome = await pushFirings(envOf(), [IOS], [firing(), firing({ alert: 12 })], NOW)
    expect(calls).toHaveLength(2)
    expect(outcome).toMatchObject({ pushed: 1, gone: [] })
    expect(outcome.errors).toHaveLength(1)
  })

  it('keeps a phone, and the others, when a service fails', async () => {
    answers['api.push.apple.com'] = () => Response.json({ reason: 'Shutdown' }, { status: 503 })

    const outcome = await pushFirings(envOf(), [IOS, ANDROID], [firing()], NOW)
    expect(outcome).toMatchObject({ pushed: 1, gone: [] })
    expect(outcome.errors).toEqual([expect.stringContaining('APNs answered 503')])
    expect(outcome.errors.join()).not.toContain(IOS.token)
  })

  it('sends nothing to a platform without keys', async () => {
    const { APNS_KEY, APNS_KEY_ID, APNS_TEAM_ID } = envOf()
    const applesOnly = { APNS_KEY, APNS_KEY_ID, APNS_TEAM_ID } as Env

    expect(await pushFirings(applesOnly, [ANDROID], [firing()], NOW)).toEqual({
      pushed: 0,
      gone: [],
      errors: [],
    })
    expect(calls).toEqual([])
    expect(pushConfigured(applesOnly)).toBe(true)
    expect(pushConfigured({} as Env)).toBe(false)
  })
})
