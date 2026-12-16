import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { INVALID_CURRENT_PASSWORD_CODE } from '../src/auth/currentPassword'
import {
  attempt,
  BAD_REQUEST,
  BOB,
  CREATED,
  FRONT_DOOR,
  GRANT_PUBLIC_KEY,
  sealedFor,
  selfMint,
} from './fakes/grantRequest'

const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  vi.stubEnv('MCP_FRONT_DOOR_SECRET', FRONT_DOOR)
  vi.stubEnv('MCP_GRANT_PUBLIC_KEY', GRANT_PUBLIC_KEY)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('a key minted from Settings', () => {
  it('needs the current password, and mints nothing without it', async () => {
    const { creates, mailed, run } = selfMint({
      body: { currentPassword: 'not the password at all', label: 'A script', scope: 'read' },
    })

    const response = await run()
    await settled()

    expect(response.status).toBe(BAD_REQUEST)
    expect(((await response.json()) as { code?: string }).code).toBe(INVALID_CURRENT_PASSWORD_CODE)
    expect(creates).toHaveLength(0)
    expect(mailed).toHaveLength(0)
  })

  it('tells the member a key was created', async () => {
    const { mailed, run } = selfMint({ body: { label: 'A script', scope: 'read' } })

    expect((await run()).status).toBe(CREATED)
    await settled()

    expect(mailed).toEqual(['A new API key was created for your Portofoliu membership'])
  })
})

describe('a connection an assistant was granted', () => {
  it('tells the member an assistant was connected, without asking a password', async () => {
    const { mailed, run } = attempt({ body: { grant: await sealedFor(BOB), label: 'Claude' } })

    expect((await run()).status).toBe(CREATED)
    await settled()

    expect(mailed).toEqual(['An assistant was connected to your Portofoliu membership'])
  })
})
