import * as shared from '@portfolio/shared'
import { sealConsentGrant } from '@portfolio/shared/consent-signing'
import { describe, expect, it } from 'vitest'
import { APPROVAL, CLIENT_ID, consentEnv } from './fakes/consent'

const USER_ID = 7

const GRANT = {
  approval: APPROVAL,
  clientId: CLIENT_ID,
  scope: 'read-write',
  txn: 'txn-abc',
  userId: USER_ID,
} as const

describe('the package barrel this worker imports from', () => {
  it('exports no way to seal a consent grant', () => {
    expect(Object.keys(shared)).not.toContain('sealConsentGrant')
    expect(Object.keys(shared)).not.toContain('newGrantKeypair')
  })

  it('exports only the verifying half of the grant leg', () => {
    expect(Object.keys(shared)).toContain('openConsentGrant')
    expect(Object.keys(shared)).toContain('sealConsentRequest')
  })
})

describe('the key material this worker holds', () => {
  it('holds a public key that cannot sign, so a compromise here mints nothing', async () => {
    const { env } = consentEnv()

    await expect(
      sealConsentGrant(GRANT, env.MCP_GRANT_PUBLIC_KEY ?? '', new Date()),
    ).rejects.toThrow()
  })
})
