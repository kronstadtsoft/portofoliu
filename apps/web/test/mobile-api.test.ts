import {
  ACCOUNT_SUSPENDED_CODE,
  APP_SURFACE_HEADER,
  CURRENT_UPDATED_AT,
  EXPECTED_UPDATED_AT_HEADER,
  MEMBER_SURFACE,
} from '@portfolio/shared'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { handleMobileApi } from '../app/lib/mobile-api.server'
import { pkceChallengeOf, sealMobileAuthCode } from '../app/lib/mobile-auth.server'

const SIGNUP_SECRET = 'test-signup-secret-32-bytes-minimum'
const ACTIVE_USER = {
  id: 7,
  email: 'member@example.invalid',
  name: 'Alex',
  role: 'owner',
  status: 'active',
  _verified: true,
  plan: 'free',
}

const cms = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
const loginLimit = vi.fn()
const addressLimit = vi.fn()
const exportLimit = vi.fn()

function makeEnv(): Env {
  return {
    SIGNUP_SECRET,
    CMS: { fetch: cms },
    LOGIN_LIMITER: { limit: loginLimit },
    LOGIN_ACCOUNT_LIMITER: { limit: addressLimit },
    EXPORT_LIMITER: { limit: exportLimit },
  } as unknown as Env
}

function call(splat: string, init?: RequestInit): Promise<Response> {
  return handleMobileApi(
    makeEnv(),
    new Request(`https://portofoliu.app/api/mobile/${splat}`, init),
    splat,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  loginLimit.mockResolvedValue({ success: true })
  addressLimit.mockResolvedValue({ success: true })
  exportLimit.mockResolvedValue({ success: true })
  cms.mockImplementation((url) => {
    const pathname = new URL(url).pathname
    if (pathname === '/api/users/me') {
      return Promise.resolve(Response.json({ user: ACTIVE_USER }))
    }
    if (pathname === '/api/user-settings/mine') {
      return Promise.resolve(Response.json({ id: 1, baseCurrency: 'EUR', timeZone: 'UTC' }))
    }
    return Promise.resolve(Response.json({ docs: [] }))
  })
})

describe('mobile auth endpoints', () => {
  it('signs in through the CMS front door and returns a revocable session token', async () => {
    cms.mockResolvedValueOnce(
      Response.json({ token: 'session-jwt', exp: 1_900_000_000, user: ACTIVE_USER }),
    )
    const response = await call('auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'member@example.invalid', password: 'correct-horse-battery' }),
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      token: 'session-jwt',
      exp: 1_900_000_000,
      user: { id: 7, email: 'member@example.invalid' },
    })
    const [, sentInit] = cms.mock.calls[0] ?? []
    expect(new Headers(sentInit?.headers).get(APP_SURFACE_HEADER)).toBe(MEMBER_SURFACE)
  })

  it('returns challenge-required when the per-address login limiter triggers', async () => {
    addressLimit.mockResolvedValueOnce({ success: false })
    const response = await call('auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'member@example.invalid', password: 'wrong' }),
    })
    expect(response.status).toBe(429)
    expect(await response.json()).toMatchObject({ code: 'challenge-required' })
    expect(cms).not.toHaveBeenCalled()
  })

  it('exchanges a PKCE-verified code for a session token', async () => {
    const verifier = 'verifier-0123456789-abcdefghijklmnopqrstuvwxyz-ABCDEFGHIJKLMNOPQRSTUVWXYZ'
    const challenge = await pkceChallengeOf(verifier)
    const code = await sealMobileAuthCode(
      SIGNUP_SECRET,
      { token: 'pkce-jwt', exp: 1_900_000_000, challenge, userId: 7 },
      new Date(),
    )
    const response = await call('auth/exchange', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, codeVerifier: verifier }),
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ token: 'pkce-jwt', user: { id: 7 } })
  })

  it('never authenticates from Cookie headers alone', async () => {
    const response = await call('auth/me', {
      headers: { Cookie: '__Host-payload-token=browser-cookie' },
    })
    expect(response.status).toBe(401)
    expect(cms).not.toHaveBeenCalled()
  })

  it('blocks suspended memberships with account-suspended code', async () => {
    cms.mockResolvedValueOnce(Response.json({ user: { ...ACTIVE_USER, status: 'suspended' } }))
    const response = await call('auth/me', { headers: { Authorization: 'Bearer tok' } })
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ code: ACCOUNT_SUSPENDED_CODE })
  })
})

describe('mobile ledger and account endpoints', () => {
  it('enforces member surface and forwards optimistic-concurrency headers on writes', async () => {
    cms.mockResolvedValueOnce(Response.json({ user: ACTIVE_USER })).mockResolvedValueOnce(
      Response.json(
        {
          errors: [
            {
              message: 'Stale write',
              data: { [CURRENT_UPDATED_AT]: '2026-12-20T10:00:00.000Z' },
            },
          ],
        },
        { status: 409 },
      ),
    )

    const response = await call('holdings/12', {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer tok',
        'Content-Type': 'application/json',
        [EXPECTED_UPDATED_AT_HEADER]: '2026-12-19T10:00:00.000Z',
      },
      body: JSON.stringify({ name: 'VWCE' }),
    })
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({
      code: 'stale-write',
      currentUpdatedAt: '2026-12-20T10:00:00.000Z',
    })
    const [, patchInit] = cms.mock.calls[1] ?? []
    const headers = new Headers(patchInit?.headers)
    expect(headers.get(APP_SURFACE_HEADER)).toBe(MEMBER_SURFACE)
    expect(headers.get(EXPECTED_UPDATED_AT_HEADER)).toBe('2026-12-19T10:00:00.000Z')
  })

  it('requires matching email and current password before forwarding membership deletion', async () => {
    const mismatch = await call('delete-membership', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmEmail: 'wrong@example.invalid', currentPassword: 'secret' }),
    })
    expect(mismatch.status).toBe(400)
    expect(cms).toHaveBeenCalledTimes(1)

    cms
      .mockResolvedValueOnce(Response.json({ user: ACTIVE_USER }))
      .mockResolvedValueOnce(Response.json({ ok: true }))
    const confirmed = await call('delete-membership', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmEmail: 'member@example.invalid', currentPassword: 'secret' }),
    })
    expect(confirmed.status).toBe(200)
    expect(cms).toHaveBeenLastCalledWith(
      'https://cms.portofoliu.app/api/users/delete-membership',
      expect.objectContaining({ method: 'POST' }),
    )
  })

  it('rate-limits and streams the ZIP export with no-store headers', async () => {
    cms
      .mockResolvedValueOnce(Response.json({ user: ACTIVE_USER }))
      .mockResolvedValueOnce(new Response('PK-zip-bytes'))
      .mockResolvedValueOnce(Response.json({ id: 1, baseCurrency: 'EUR', timeZone: 'UTC' }))

    const response = await call('export', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok' },
    })
    expect(response.status).toBe(200)
    expect(exportLimit).toHaveBeenCalledWith({ key: 'export:7' })
    expect(response.headers.get('Content-Type')).toBe('application/zip')
    expect(response.headers.get('Cache-Control')).toBe('private, no-store, max-age=0')
    expect(await response.text()).toBe('PK-zip-bytes')
  })

  it('uploads, downloads, and deletes research artifacts through the user CMS reader', async () => {
    cms
      .mockResolvedValueOnce(Response.json({ user: ACTIVE_USER }))
      .mockResolvedValueOnce(Response.json({ doc: { id: 9 } }, { status: 201 }))

    const form = new FormData()
    form.append('type', 'annual-report')
    form.append('file', new File(['%PDF-1.4 sample'], 'asml-2026.pdf', { type: 'application/pdf' }))
    const uploaded = await call('research/1/artifacts', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok' },
      body: form,
    })
    expect(uploaded.status).toBe(201)

    cms
      .mockResolvedValueOnce(Response.json({ user: ACTIVE_USER }))
      .mockResolvedValueOnce(
        Response.json({
          id: 9,
          filename: 'rand-9.pdf',
          originalFilename: 'asml-2026.pdf',
          mimeType: 'application/pdf',
        }),
      )
      .mockResolvedValueOnce(
        new Response('%PDF-1.4 sample', { headers: { 'Content-Type': 'application/pdf' } }),
      )

    const downloaded = await call('artifacts/9/file', {
      headers: { Authorization: 'Bearer tok' },
    })
    expect(downloaded.status).toBe(200)
    expect(downloaded.headers.get('Content-Type')).toBe('application/pdf')
    expect(downloaded.headers.get('Content-Disposition')).toContain('asml-2026.pdf')
    expect(await downloaded.text()).toBe('%PDF-1.4 sample')

    cms
      .mockResolvedValueOnce(Response.json({ user: ACTIVE_USER }))
      .mockResolvedValueOnce(Response.json({ doc: { id: 9 } }))
    const deleted = await call('artifacts/9', {
      method: 'DELETE',
      headers: { Authorization: 'Bearer tok' },
    })
    expect(deleted.status).toBe(200)
  })

  it('reads an individual calendar event with its holding/research relation ids', async () => {
    cms.mockResolvedValueOnce(Response.json({ user: ACTIVE_USER })).mockResolvedValueOnce(
      Response.json({
        id: 14,
        title: 'Q4 Earnings',
        date: '2026-12-21T00:00:00.000Z',
        type: 'earnings',
        done: false,
        notes: 'Check backlog',
        holding: 5,
        research: null,
      }),
    )

    const response = await call('events/14', {
      headers: { Authorization: 'Bearer tok' },
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      id: 14,
      title: 'Q4 Earnings',
      date: '2026-12-21',
      type: 'earnings',
      done: false,
      notes: 'Check backlog',
      holdingId: 5,
      researchId: null,
    })
  })
})
