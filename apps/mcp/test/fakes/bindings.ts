import type { AuthRequest, ClientInfo, OAuthHelpers } from '@cloudflare/workers-oauth-provider'

interface PutCall {
  readonly key: string
  readonly expirationTtl: number | undefined
  readonly expiration: number | undefined
}

interface FakeKv {
  readonly kv: KVNamespace
  readonly store: Map<string, string>
  readonly deleted: string[]
  readonly puts: PutCall[]
}

interface Reading {
  readonly type?: string
}

interface Listing {
  readonly prefix?: string
  readonly limit?: number
  readonly cursor?: string
}

const read = (store: Map<string, string>, key: string, asked?: Reading): unknown => {
  const raw = store.get(key) ?? null

  return raw !== null && asked?.type === 'json' ? JSON.parse(raw) : raw
}

const listing = (store: Map<string, string>, asked: Listing | undefined) => {
  const named = [...store.keys()]
    .filter((key) => key.startsWith(asked?.prefix ?? ''))
    .sort((left, right) => left.localeCompare(right))
  const from = Number(asked?.cursor ?? 0)
  const page = named.slice(from, from + (asked?.limit ?? named.length))
  const spent = from + page.length
  const complete = spent >= named.length

  return {
    keys: page.map((name) => ({ name })),
    list_complete: complete,
    ...(complete ? {} : { cursor: String(spent) }),
  }
}

const fakeKv = (): FakeKv => {
  const store = new Map<string, string>()
  const deleted: string[] = []
  const puts: PutCall[] = []

  const kv = {
    get: (key: string, asked?: Reading) => Promise.resolve(read(store, key, asked)),
    list: (asked?: Listing) => Promise.resolve(listing(store, asked)),
    put: (key: string, value: string, options?: KVNamespacePutOptions) => {
      store.set(key, value)
      puts.push({
        key,
        expirationTtl: options?.expirationTtl,
        expiration: options?.expiration,
      })

      return Promise.resolve()
    },
    delete: (key: string) => {
      deleted.push(key)
      store.delete(key)

      return Promise.resolve()
    },
  }

  return { kv: kv as unknown as KVNamespace, store, deleted, puts }
}

interface FakeLimiter {
  readonly limiter: RateLimit
  readonly keys: string[]
}

const fakeLimiter = (success: boolean): FakeLimiter => {
  const keys: string[] = []

  const limiter = {
    limit: ({ key }: { key: string }) => {
      keys.push(key)

      return Promise.resolve({ success })
    },
  }

  return { limiter: limiter as unknown as RateLimit, keys }
}

const brokenLimiter = (): RateLimit =>
  ({
    limit: () => Promise.reject(new Error('the rate limit binding is unavailable')),
  }) as unknown as RateLimit

interface Completed {
  readonly userId: string
  readonly scope: readonly string[]
  readonly props: Record<string, unknown>
  readonly metadata: unknown
}

interface FakeProvider {
  readonly helpers: OAuthHelpers
  readonly completed: Completed[]
}

const REDIRECT_BACK = 'https://client.example/callback?code=granted'

const fakeClient = (over: Partial<ClientInfo> = {}): ClientInfo =>
  ({
    clientId: 'client-1',
    clientName: 'Claude Desktop',
    redirectUris: ['https://client.example/callback'],
    tokenEndpointAuthMethod: 'none',
    ...over,
  }) as ClientInfo

const authRequest = (over: Partial<AuthRequest> = {}): AuthRequest =>
  ({
    responseType: 'code',
    clientId: 'client-1',
    redirectUri: 'https://client.example/callback',
    scope: ['read'],
    state: 'opaque-state',
    codeChallenge: 'challenge',
    codeChallengeMethod: 'S256',
    ...over,
  }) as AuthRequest

const fakeProvider = (
  asked: AuthRequest,
  client: ClientInfo | null = fakeClient(),
): FakeProvider => {
  const completed: Completed[] = []

  const helpers = {
    parseAuthRequest: () => Promise.resolve(asked),
    lookupClient: () => Promise.resolve(client),
    completeAuthorization: (options: {
      userId: string
      scope: string[]
      props: Record<string, unknown>
      metadata: unknown
    }) => {
      completed.push({
        userId: options.userId,
        scope: options.scope,
        props: options.props,
        metadata: options.metadata,
      })

      return Promise.resolve({ redirectTo: REDIRECT_BACK })
    },
  }

  return { helpers: helpers as unknown as OAuthHelpers, completed }
}

const executionContext = (props: Record<string, unknown> = {}): ExecutionContext =>
  ({
    waitUntil: () => undefined,
    passThroughOnException: () => undefined,
    props,
  }) as unknown as ExecutionContext

export type { FakeKv, FakeLimiter, FakeProvider, PutCall }
export {
  authRequest,
  brokenLimiter,
  executionContext,
  fakeClient,
  fakeKv,
  fakeLimiter,
  fakeProvider,
  REDIRECT_BACK,
}
