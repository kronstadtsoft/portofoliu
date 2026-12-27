import type { APIRequestContext } from '@playwright/test'
import { expect, test } from './support/fixtures'
import {
  createTenant,
  destroyTenant,
  ownerContext,
  TENANT_PASSWORD,
  type Tenant,
} from './support/tenants'

const PHONE = { platform: 'ios', token: 'ab'.repeat(32), locale: 'ro' }

/** Signs in as the app does, and answers how it then calls the server. */
async function onPhone(request: APIRequestContext, { email }: Tenant) {
  const login = await request.post('/api/mobile/auth/login', {
    data: { email, password: TENANT_PASSWORD },
  })
  expect(login.ok(), await login.text()).toBe(true)
  const { token } = (await login.json()) as { token: string }
  return async (path: string, data: object): Promise<number> => {
    const response = await request.post(`/api/mobile/${path}`, {
      data,
      headers: { Authorization: `Bearer ${token}` },
    })
    return response.status()
  }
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
