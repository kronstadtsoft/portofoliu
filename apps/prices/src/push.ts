import {
  asFiniteNumber,
  asNonEmptyString,
  asRecord,
  describeError,
  firedText,
  type LabelLocale,
  PUSH_ALERT_SOURCE,
  type PushPlatform,
  parseJson,
} from '@portfolio/shared'
import type { PendingFiring } from './alertRetry'
import type { PushDeviceDoc } from './cmsAlerts'
import { requireSecret } from './secrets'

/** The app's id in both stores, which Apple calls the topic. */
const APP_ID = 'ro.kronstadtsoft.portofoliu'

const CHANNEL_ID = 'portofoliu-alerts'

const APNS_HOST = 'https://api.push.apple.com'

const APNS_SANDBOX_HOST = 'https://api.sandbox.push.apple.com'

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token'

const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging'

const PUSH_TIMEOUT_MS = 5000

const ERROR_EXCERPT = 500

const GONE = 410

const NOT_FOUND = 404

/** A price alert nobody saw for a day is history; the inbox and the email still hold it. */
const TTL_SECONDS = 86_400

// Apple refuses a key token older than an hour, and refuses new ones made more often than every
// 20 minutes. A start rounded to the half hour gives every isolate the same one.
const APNS_TOKEN_SECONDS = 1800

const GOOGLE_TOKEN_SECONDS = 3600

const EXPIRY_MARGIN_MS = 300_000

/** Above this many at once, one notification that counts them says more than a stack. */
const MAX_SEPARATE = 3

interface PushNote {
  readonly title: string
  readonly body: string
  readonly link: string
  /** A later note with the same key takes the place of this one on the phone. */
  readonly key: string
}

type Sent = 'sent' | 'gone'

type Sender = (token: string, note: PushNote) => Promise<Sent>

const base64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')

const encoded = (value: object): string =>
  base64Url(new TextEncoder().encode(JSON.stringify(value)))

const keyBytes = (pem: string): Uint8Array =>
  Uint8Array.from(atob(pem.replaceAll(/-----[A-Z ]+-----|\s|\\n/g, '')), (char) =>
    char.charCodeAt(0),
  )

const EC = { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' } as const

const RSA = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const

const signedToken = async (
  pem: string,
  algorithm: typeof EC | typeof RSA,
  header: object,
  claims: object,
): Promise<string> => {
  const key = await crypto.subtle.importKey('pkcs8', keyBytes(pem), algorithm, false, ['sign'])
  const text = `${encoded(header)}.${encoded(claims)}`
  const signature = await crypto.subtle.sign(algorithm, key, new TextEncoder().encode(text))

  return `${text}.${base64Url(new Uint8Array(signature))}`
}

interface Kept {
  readonly value: string
  readonly until: number
}

// Values and never promises: a worker may not wait on the I/O of another request.
const kept = new Map<string, Kept>()

const reused = async (name: string, now: number, make: () => Promise<Kept>): Promise<string> => {
  const held = kept.get(name)

  if (held !== undefined && held.until > now) {
    return held.value
  }

  const made = await make()
  kept.set(name, made)

  return made.value
}

const post = (url: string, headers: Record<string, string>, body: string): Promise<Response> =>
  fetch(url, {
    method: 'POST',
    headers,
    body,
    signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
  })

const refusal = async (service: string, response: Response): Promise<Error> =>
  new Error(
    `${service} answered ${response.status}: ${(await response.text()).slice(0, ERROR_EXCERPT)}`,
  )

const apnsSender = (env: Env, now: Date): Sender => {
  const pem = requireSecret(env.APNS_KEY, 'APNS_KEY')
  const kid = requireSecret(env.APNS_KEY_ID, 'APNS_KEY_ID')
  const iss = requireSecret(env.APNS_TEAM_ID, 'APNS_TEAM_ID')
  const seconds = Math.floor(now.getTime() / 1000)
  const iat = seconds - (seconds % APNS_TOKEN_SECONDS)

  return async (token, note) => {
    const bearer = await reused(`apns:${kid}`, now.getTime(), async () => ({
      value: await signedToken(pem, EC, { alg: 'ES256', kid }, { iss, iat }),
      until: (iat + APNS_TOKEN_SECONDS) * 1000,
    }))
    const send = (host: string): Promise<Response> =>
      post(
        `${host}/3/device/${token}`,
        {
          authorization: `bearer ${bearer}`,
          'apns-topic': APP_ID,
          'apns-push-type': 'alert',
          'apns-expiration': String(seconds + TTL_SECONDS),
          'apns-collapse-id': note.key,
        },
        JSON.stringify({
          aps: { alert: { title: note.title, body: note.body } },
          body: { source: PUSH_ALERT_SOURCE, link: note.link },
        }),
      )
    const response = await send(APNS_HOST)

    if (response.ok) {
      return 'sent'
    }

    if (response.status === GONE) {
      return 'gone'
    }

    const refused = await refusal('APNs', response)

    if (!refused.message.includes('BadDeviceToken')) {
      throw refused
    }

    // A build signed for development has a token that only Apple's test service knows.
    const second = await send(APNS_SANDBOX_HOST)

    return second.ok ? 'sent' : 'gone'
  }
}

interface ServiceAccount {
  readonly project: string
  readonly email: string
  readonly key: string
}

const serviceAccount = (secret: string): ServiceAccount => {
  const record = asRecord(parseJson(secret))
  const project = asNonEmptyString(record?.['project_id'])
  const email = asNonEmptyString(record?.['client_email'])
  const key = asNonEmptyString(record?.['private_key'])

  if (project === undefined || email === undefined || key === undefined) {
    throw new Error('FCM_SERVICE_ACCOUNT is not the JSON key of a Google service account')
  }

  return { project, email, key }
}

const googleToken = async ({ email, key }: ServiceAccount, now: Date): Promise<Kept> => {
  const iat = Math.floor(now.getTime() / 1000)
  const assertion = await signedToken(
    key,
    RSA,
    { alg: 'RS256', typ: 'JWT' },
    { iss: email, scope: FCM_SCOPE, aud: GOOGLE_TOKEN_URL, iat, exp: iat + GOOGLE_TOKEN_SECONDS },
  )
  const response = await post(
    GOOGLE_TOKEN_URL,
    { 'content-type': 'application/x-www-form-urlencoded' },
    new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  )

  if (!response.ok) {
    throw await refusal('Google sign-in', response)
  }

  const answer = asRecord(parseJson(await response.text()))
  const value = asNonEmptyString(answer?.['access_token'])

  if (value === undefined) {
    throw new Error('Google sign-in answered without a token')
  }

  const lifetime = asFiniteNumber(answer?.['expires_in']) ?? 0

  return { value, until: now.getTime() + lifetime * 1000 - EXPIRY_MARGIN_MS }
}

const fcmSender = (env: Env, now: Date): Sender => {
  const account = serviceAccount(requireSecret(env.FCM_SERVICE_ACCOUNT, 'FCM_SERVICE_ACCOUNT'))

  return async (token, note) => {
    const bearer = await reused(`fcm:${account.email}`, now.getTime(), () =>
      googleToken(account, now),
    )
    const response = await post(
      `https://fcm.googleapis.com/v1/projects/${account.project}/messages:send`,
      { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
      JSON.stringify({
        message: {
          token,
          // Data only: the app's own service then draws it, in its channel and with its icon.
          data: {
            channelId: CHANNEL_ID,
            title: note.title,
            message: note.body,
            tag: note.key,
            body: JSON.stringify({ source: PUSH_ALERT_SOURCE, link: note.link }),
          },
          android: { priority: 'HIGH', ttl: `${TTL_SECONDS}s` },
        },
      }),
    )

    if (response.ok) {
      return 'sent'
    }

    const refused = await refusal('FCM', response)

    if (response.status === NOT_FOUND && refused.message.includes('UNREGISTERED')) {
      return 'gone'
    }

    throw refused
  }
}

/** What each platform needs before anything is sent to its phones. */
const SECRETS: Record<PushPlatform, readonly (keyof Env)[]> = {
  ios: ['APNS_KEY', 'APNS_KEY_ID', 'APNS_TEAM_ID'],
  android: ['FCM_SERVICE_ACCOUNT'],
}

const SENDERS: Record<PushPlatform, (env: Env, now: Date) => Sender> = {
  ios: apnsSender,
  android: fcmSender,
}

const pushesTo = (env: Env, platform: PushPlatform): boolean =>
  SECRETS[platform].some((name) => env[name] !== undefined)

const TITLES: Record<LabelLocale, string> = { en: 'Price alert', ro: 'Alertă de preț' }

const COUNTED: Record<LabelLocale, (count: number) => string> = {
  en: (count) => `${count} price alerts fired`,
  ro: (count) =>
    `S-au declanșat ${count}${count % 100 >= 20 || count % 100 === 0 ? ' de' : ''} alerte de preț`,
}

const notesFor = (firings: readonly PendingFiring[], locale: LabelLocale): readonly PushNote[] =>
  firings.length > MAX_SEPARATE
    ? [{ title: 'Portofoliu', body: COUNTED[locale](firings.length), link: '/', key: 'alerts' }]
    : firings.map((firing) => ({
        title: TITLES[locale],
        body: firedText(firing.message, locale),
        link: firing.link,
        key: `alert-${firing.alert}`,
      }))

interface PushOutcome {
  readonly pushed: number
  /** Rows of phones that Apple or Google no longer delivers to. */
  readonly gone: readonly number[]
  readonly errors: readonly string[]
}

/** Sends the alerts to every phone. One that fails keeps no other from getting them. */
const pushFirings = async (
  env: Env,
  devices: readonly PushDeviceDoc[],
  firings: readonly PendingFiring[],
  now: Date,
): Promise<PushOutcome> => {
  const errors = new Set<string>()
  const gone: number[] = []
  let pushed = 0

  await Promise.all(
    devices
      .filter(({ platform }) => pushesTo(env, platform))
      .map(async (device) => {
        try {
          const send = SENDERS[device.platform](env, now)

          for (const note of notesFor(firings, device.locale)) {
            if ((await send(device.token, note)) === 'gone') {
              gone.push(device.id)

              return
            }
          }

          pushed += 1
        } catch (error) {
          errors.add(`alert push to ${device.platform}: ${describeError(error)}`)
        }
      }),
  )

  return { pushed, gone, errors: [...errors] }
}

const pushConfigured = (env: Env): boolean => pushesTo(env, 'ios') || pushesTo(env, 'android')

export type { PushOutcome }
export { pushConfigured, pushFirings }
