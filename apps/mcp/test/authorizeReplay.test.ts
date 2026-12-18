import { sealConsentGrant } from '@portfolio/shared/consent-signing'
import { describe, expect, it } from 'vitest'
import { fakeCms, type Reply } from './fakes/cms'
import { APPROVAL, CLIENT_ID, callback, consentEnv, GRANT_SIGNING_KEY } from './fakes/consent'

const USER_ID = 7

const TXN = 'txn-already-spent'

const CONFLICT = 409

const SERVER_ERROR = 500

const FORBIDDEN = 403

const SPENT =
  'That approval has already been used. An approval works exactly once, and a key was minted ' +
  'the first time. Start the connection again from your MCP client.'

const replayed = async (reply: Reply) => {
  const { env, provider } = consentEnv({ cms: fakeCms(() => reply), spent: TXN })
  const grant = await sealConsentGrant(
    { approval: APPROVAL, clientId: CLIENT_ID, scope: 'read', txn: TXN, userId: USER_ID },
    GRANT_SIGNING_KEY,
    new Date(),
  )

  return { provider, response: await callback(env, grant) }
}

const refusedBy = (status: number, message: string): Reply => ({
  status,
  body: { errors: [{ message }] },
})

describe('a replayed callback that the CMS refuses on the unique transaction', () => {
  it('tells the member the approval was already used, rather than breaking', async () => {
    const { response } = await replayed(refusedBy(CONFLICT, SPENT))

    expect(response.status).toBe(FORBIDDEN)
    expect(await response.text()).toContain('an approval works exactly once')
  })

  it('completes no authorization, so the client is handed nothing', async () => {
    const { provider } = await replayed(refusedBy(CONFLICT, SPENT))

    expect(provider.completed).toHaveLength(0)
  })

  it('still reports any other CMS failure as a fault rather than a spent approval', async () => {
    const { provider, response } = await replayed(
      refusedBy(SERVER_ERROR, 'the database is unreachable'),
    )

    expect(response.status).toBe(SERVER_ERROR)
    expect(await response.text()).toContain('nothing was connected')
    expect(provider.completed).toHaveLength(0)
  })
})
