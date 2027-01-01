import type { APIRequestContext } from '@playwright/test'
import { expect, test } from './support/fixtures'
import {
  createDoc,
  createTenant,
  destroyTenant,
  ownerContext,
  TENANT_PASSWORD,
  type Tenant,
} from './support/tenants'

const PHONE = { platform: 'ios', token: 'ab'.repeat(32), locale: 'ro' }

/** Signs in as the app does, and answers the headers it then sends. */
async function signedIn(request: APIRequestContext, { email }: Tenant) {
  const login = await request.post('/api/mobile/auth/login', {
    data: { email, password: TENANT_PASSWORD },
  })
  expect(login.ok(), await login.text()).toBe(true)
  const { token } = (await login.json()) as { token: string }
  return { Authorization: `Bearer ${token}` }
}

async function onPhone(request: APIRequestContext, tenant: Tenant) {
  const headers = await signedIn(request, tenant)
  return async (path: string, data: object): Promise<number> =>
    (await request.post(`/api/mobile/${path}`, { data, headers })).status()
}

test('a phone gets the alerts of whoever signed in on it last, until they sign out', async ({
  playwright,
  request,
}) => {
  const owner = await ownerContext(playwright)
  const run = String(Date.now())
  const first = await createTenant(playwright, owner, 'phone-a', run)
  const second = await createTenant(playwright, owner, 'phone-b', run)
  const phonesOf = async ({ api }: Tenant): Promise<number> => {
    const found = await api.get('/api/push-devices')
    expect(found.ok(), await found.text()).toBe(true)
    return ((await found.json()) as { totalDocs: number }).totalDocs
  }

  try {
    const asFirst = await onPhone(request, first)
    expect(await asFirst('push-device', { platform: 'ios' })).toBe(400)
    expect(await asFirst('push-device', PHONE)).toBe(201)
    expect(await asFirst('push-device', PHONE)).toBe(201)
    expect(await phonesOf(first)).toBe(1)

    const asSecond = await onPhone(request, second)
    expect(await asSecond('push-device', PHONE)).toBe(201)
    expect([await phonesOf(first), await phonesOf(second)]).toEqual([0, 1])

    // The member before cannot end the alerts of the next one.
    expect(await asFirst('auth/logout', { pushToken: PHONE.token })).toBe(200)
    expect(await phonesOf(second)).toBe(1)
    expect(await asSecond('auth/logout', { pushToken: PHONE.token })).toBe(200)
    expect(await phonesOf(second)).toBe(0)
  } finally {
    await destroyTenant(owner, first)
    await destroyTenant(owner, second)
    await owner.dispose()
  }
})

test('a phone lists every alert, clears several at once and reads the summary', async ({
  playwright,
  request,
}) => {
  const owner = await ownerContext(playwright)
  const tenant = await createTenant(playwright, owner, 'phone-list', String(Date.now()))
  try {
    const note = await createDoc(tenant.api, 'research', {
      company: 'Brewery',
      status: 'watchlist',
      quoteSymbol: 'BREW.TEST',
      buyZone: { low: 10, high: 12, currency: 'EUR' },
    })
    const alert = await createDoc(tenant.api, 'alerts', { research: note, rule: 'enters-buy-zone' })
    for (const price of [11, 12, 13]) {
      await createDoc(owner, 'alert-events', {
        owner: tenant.id,
        alert,
        message: `Brewery at ${price}`,
        price,
        currency: 'EUR',
        firedAt: new Date().toISOString(),
      })
    }
    const headers = await signedIn(request, tenant)
    const read = async (path: string) => {
      const response = await request.get(`/api/mobile/${path}`, { headers })
      expect(response.status(), await response.text()).toBe(200)
      return await response.json()
    }

    const before = await read('alerts')
    expect(before).toMatchObject({
      inbox: { more: 0, unavailable: false },
      cleared: { rows: [] },
      watched: [{ name: 'Brewery', unwatched: null, rows: [{ id: alert, paused: false }] }],
      driftPoints: null,
    })
    const ids = (before.inbox.rows as { id: number }[]).map(({ id }) => id)
    expect(ids).toHaveLength(3)

    const cleared = await request.post('/api/mobile/alerts/acknowledge', {
      data: { ids: ids.slice(0, 2) },
      headers,
    })
    expect(cleared.status(), await cleared.text()).toBe(200)
    const after = await read('alerts')
    expect(after.inbox.rows).toMatchObject([{ id: ids[2] }])
    expect(after.cleared.rows).toHaveLength(2)

    const targets = { allocationTargets: { equities: 100 }, driftPoints: 5 }
    const saved = await request.patch('/api/mobile/settings', { data: targets, headers })
    expect(saved.status(), await saved.text()).toBe(200)
    expect((await read('settings')).settings).toMatchObject({ driftPoints: 5 })
    expect((await read('alerts')).driftPoints).toBe(5)

    for (const period of ['7d', '30d', 'last-month']) {
      expect(await read(`summary?period=${period}`)).toMatchObject({ period, empty: true })
    }
  } finally {
    await destroyTenant(owner, tenant)
    await owner.dispose()
  }
})
