import { describe, expect, it } from 'vitest'
import { STRICT_TRANSPORT, withStrictTransport } from '../src/transport'

describe('withStrictTransport', () => {
  it('adds HSTS to a response whose headers cannot be changed', () => {
    const fetched = Response.redirect('https://portofoliu.app/', 302)
    expect(() => fetched.headers.set('x', 'y')).toThrow()
    const sent = withStrictTransport(fetched)
    expect(sent.headers.get('Strict-Transport-Security')).toBe(STRICT_TRANSPORT)
    expect(sent.status).toBe(302)
    expect(sent.headers.get('Location')).toBe('https://portofoliu.app/')
  })

  it('keeps the body and status', async () => {
    const sent = withStrictTransport(Response.json({ ok: true }, { status: 201 }))
    expect(sent.status).toBe(201)
    expect(await sent.json()).toEqual({ ok: true })
  })
})
