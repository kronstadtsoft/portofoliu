import {
  API_KEY_MARKER,
  FRONT_DOOR_HEADER,
  MAX_API_KEY_LABEL,
  MCP_KEY_LABEL_PREFIX,
  sealConsentRequest,
} from '@portfolio/shared'
import { sealConsentGrant } from '@portfolio/shared/consent-signing'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CONSENT_REFUSAL, connectionLabel } from '../src/auth/mcpGrant'
import { MEMBER_DOCUMENT_QUOTAS } from '../src/hooks/quota'
import {
  AGENT,
  approvalFor,
  attempt,
  BAD_REQUEST,
  BOB,
  CLIENT,
  CREATED,
  errorOf,
  FORBIDDEN,
  FRONT_DOOR,
  GRANT_PUBLIC_KEY,
  heldKeys,
  IMPOSTOR_SIGNING_KEY,
  OTHER_SECRET,
  SUSPENDED,
  sealedFor,
} from './fakes/grantRequest'

const REQUEST_SECRET = 'the-symmetric-secret-that-seals-the-consent-request'

const EXPIRED_SECONDS = 121

const GONE = 999

const OTHER_ACCOUNT = 92

beforeEach(() => {
  vi.stubEnv('MCP_FRONT_DOOR_SECRET', FRONT_DOOR)
  vi.stubEnv('SIGNUP_SECRET', OTHER_SECRET)
  vi.stubEnv('MCP_GRANT_PUBLIC_KEY', GRANT_PUBLIC_KEY)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('the front door on POST /api/api-keys/grant', () => {
  it('refuses a caller that presents no front-door secret at all', async () => {
    const { creates, run } = attempt({
      body: { grant: await sealedFor(BOB), label: 'Claude' },
      frontDoor: '',
    })

    const response = await run()

    expect(response.status).toBe(FORBIDDEN)
    expect(creates).toHaveLength(0)
  })

  it('refuses a caller that presents the wrong front-door secret', async () => {
    const { creates, run } = attempt({
      body: { grant: await sealedFor(BOB), label: 'Claude' },
      frontDoor: OTHER_SECRET,
    })

    const response = await run()

    expect(response.status).toBe(FORBIDDEN)
    expect(creates).toHaveLength(0)
  })

  it('refuses a caller presenting only the web SIGNUP_SECRET header', async () => {
    const { creates, run } = attempt({
      body: { grant: await sealedFor(BOB), label: 'Claude' },
      frontDoor: '',
      headers: { [FRONT_DOOR_HEADER]: OTHER_SECRET },
    })
    const response = await run()

    expect(response.status).toBe(FORBIDDEN)
    expect(creates).toHaveLength(0)
  })

  it('refuses the front door too when no grant public key is configured here', async () => {
    vi.stubEnv('MCP_GRANT_PUBLIC_KEY', '')
    const { creates, run } = attempt({ body: { grant: await sealedFor(BOB), label: 'Claude' } })

    const response = await run()

    expect(response.status).toBe(FORBIDDEN)
    expect(await errorOf(response)).toBe(CONSENT_REFUSAL)
    expect(creates).toHaveLength(0)
  })
})

describe('the consent grant on POST /api/api-keys/grant', () => {
  it('refuses a token signed by any private key other than the web app one', async () => {
    const sealed = await sealConsentGrant(
      {
        approval: await approvalFor(BOB),
        clientId: CLIENT,
        scope: 'read',
        txn: 'txn-abc',
        userId: BOB,
      },
      IMPOSTOR_SIGNING_KEY,
      new Date(),
    )
    const { creates, run } = attempt({ body: { grant: sealed, label: 'Claude' } })

    const response = await run()

    expect(response.status).toBe(FORBIDDEN)
    expect(await errorOf(response)).toBe(CONSENT_REFUSAL)
    expect(creates).toHaveLength(0)
  })

  it('refuses a token whose two-minute window has passed', async () => {
    const { creates, run } = attempt({
      body: { grant: await sealedFor(BOB, 'read', EXPIRED_SECONDS), label: 'Claude' },
    })

    const response = await run()

    expect(response.status).toBe(FORBIDDEN)
    expect(creates).toHaveLength(0)
  })

  it('refuses a consent request replayed as a consent grant', async () => {
    const ask = await sealConsentRequest(
      {
        clientId: CLIENT,
        clientName: 'Claude',
        redirectHost: 'client.example',
        scope: 'read-write',
        txn: 'txn-abc',
      },
      REQUEST_SECRET,
      new Date(),
    )
    const { creates, run } = attempt({ body: { grant: ask, label: 'Claude' } })

    const response = await run()

    expect(response.status).toBe(FORBIDDEN)
    expect(creates).toHaveLength(0)
  })

  it('refuses a body that carries no grant at all', async () => {
    const { creates, run } = attempt({ body: { label: 'Claude' } })

    const response = await run()

    expect(response.status).toBe(FORBIDDEN)
    expect(creates).toHaveLength(0)
  })
})

describe('the account a grant names', () => {
  it('refuses a suspended account', async () => {
    const { creates, run } = attempt({
      body: { grant: await sealedFor(SUSPENDED), label: 'Claude' },
    })

    const response = await run()

    expect(response.status).toBe(FORBIDDEN)
    expect(creates).toHaveLength(0)
  })

  it('refuses the agent identity, which holds no personal key', async () => {
    const { creates, run } = attempt({ body: { grant: await sealedFor(AGENT), label: 'Claude' } })

    const response = await run()

    expect(response.status).toBe(FORBIDDEN)
    expect(creates).toHaveLength(0)
  })

  it('refuses an account that no longer exists', async () => {
    const { creates, run } = attempt({ body: { grant: await sealedFor(GONE), label: 'Claude' } })

    const response = await run()

    expect(response.status).toBe(FORBIDDEN)
    expect(creates).toHaveLength(0)
  })
})

describe('the key a grant mints', () => {
  it('answers in the same shape /mint does, with the plaintext key once', async () => {
    const { creates, run } = attempt({ body: { grant: await sealedFor(BOB), label: 'Claude' } })

    const response = await run()
    const body = (await response.json()) as { doc: Record<string, unknown>; key: string }

    expect(response.status).toBe(CREATED)
    expect(body.key.startsWith(API_KEY_MARKER)).toBe(true)
    expect(Object.keys(body.doc).sort()).toEqual([
      'createdAt',
      'id',
      'keyPrefix',
      'label',
      'lastUsedAt',
      'scope',
    ])
    expect(creates).toHaveLength(1)
  })

  it('owns the key to the account the grant names, not to the caller', async () => {
    const { creates, run } = attempt({ body: { grant: await sealedFor(BOB), label: 'Claude' } })

    await run()

    expect(creates[0]?.collection).toBe('api-keys')
    expect(creates[0]?.data['owner']).toBe(BOB)
  })

  it('takes the scope from the signed token and ignores any scope in the body', async () => {
    const { creates, run } = attempt({
      body: { grant: await sealedFor(BOB, 'read'), label: 'Claude', scope: 'read-write' },
    })

    await run()

    expect(creates[0]?.data['scope']).toBe('read')
  })

  it('carries the read-write scope through when that is what was approved', async () => {
    const { creates, run } = attempt({
      body: { grant: await sealedFor(BOB, 'read-write'), label: 'Claude' },
    })

    await run()

    expect(creates[0]?.data['scope']).toBe('read-write')
  })

  it('labels the row so the settings list shows it as a connection', async () => {
    const { creates, run } = attempt({ body: { grant: await sealedFor(BOB), label: 'Claude' } })

    await run()

    expect(creates[0]?.data['label']).toBe(`${MCP_KEY_LABEL_PREFIX}Claude`)
  })

  it('refuses a body that names the connection with nothing but space', async () => {
    const { creates, run } = attempt({ body: { grant: await sealedFor(BOB), label: '   ' } })

    const response = await run()

    expect(response.status).toBe(BAD_REQUEST)
    expect(creates).toHaveLength(0)
  })
})

describe('the document quota on the grant path', () => {
  it('refuses once the account already holds every key it may', async () => {
    const { creates, run } = attempt({
      body: { grant: await sealedFor(BOB), label: 'Claude' },
      rows: heldKeys(MEMBER_DOCUMENT_QUOTAS['api-keys']),
    })

    const response = await run()

    expect(response.status).toBe(BAD_REQUEST)
    expect(await errorOf(response)).toMatch(
      new RegExp(`limit of ${MEMBER_DOCUMENT_QUOTAS['api-keys']} API keys`),
    )
    expect(creates).toHaveLength(0)
  })

  it('still mints when the keys at the limit belong to another account', async () => {
    const { creates, run } = attempt({
      body: { grant: await sealedFor(BOB), label: 'Claude' },
      rows: heldKeys(MEMBER_DOCUMENT_QUOTAS['api-keys'], OTHER_ACCOUNT),
    })

    const response = await run()

    expect(response.status).toBe(CREATED)
    expect(creates).toHaveLength(1)
  })
})

describe('connectionLabel', () => {
  it('marks a plain client name, and does not mark an already marked one twice', () => {
    expect(connectionLabel('Claude')).toBe(`${MCP_KEY_LABEL_PREFIX}Claude`)
    expect(connectionLabel(`${MCP_KEY_LABEL_PREFIX}Claude`)).toBe(`${MCP_KEY_LABEL_PREFIX}Claude`)
  })

  it('keeps the marked label inside the length the column allows', () => {
    const marked = connectionLabel('N'.repeat(MAX_API_KEY_LABEL))

    expect(marked).toHaveLength(MAX_API_KEY_LABEL)
    expect(marked?.startsWith(MCP_KEY_LABEL_PREFIX)).toBe(true)
  })

  it('names nothing when the client names nothing', () => {
    expect(connectionLabel('')).toBeNull()
    expect(connectionLabel(undefined)).toBeNull()
    expect(connectionLabel(42)).toBeNull()
  })
})
