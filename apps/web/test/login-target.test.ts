import { describe, expect, it } from 'vitest'
import { loginTarget, safeNext } from '../app/lib/cms.server'
import { anonymousUrl, loginUrl } from '../app/lib/session.server'

const ASK = 'eyJjbGllbnROYW1lIjoiQ2xhdWRlIn0.9f8e7d6c5b4a39281706'

const CONNECT = `/connect?ask=${ASK}`

function urlOf(pathAndQuery: string): URL {
  return new URL(pathAndQuery, 'https://app.invalid')
}

describe('loginTarget', () => {
  it('strips the single-fetch data suffix and the router routes param', () => {
    expect(loginTarget(urlOf('/settings.data?_routes=root%2Croutes%2Fsettings'))).toBe('/settings')
  })

  it('folds the root data route back to the bare root, which is no target', () => {
    expect(loginTarget(urlOf('/_.data'))).toBe('')
  })

  it('folds the root data route even when a child route was requested alone', () => {
    expect(loginTarget(urlOf('/_.data?_routes=routes%2Fdashboard'))).toBe('')
  })

  it('drops the empty index param an index-route action post carries', () => {
    expect(loginTarget(urlOf('/_.data?index'))).toBe('')
  })

  it('drops the empty index param on a nested index-route action post', () => {
    expect(loginTarget(urlOf('/settings.data?index'))).toBe('/settings')
  })

  it('keeps an index param that carries a value', () => {
    expect(loginTarget(urlOf('/holdings.data?index=1'))).toBe('/holdings?index=1')
  })

  it('treats the bare root as no target', () => {
    expect(loginTarget(urlOf('/'))).toBe('')
  })

  it('keeps an ordinary path and its query untouched', () => {
    expect(loginTarget(urlOf('/holdings?group=category'))).toBe('/holdings?group=category')
  })

  it('strips the data suffix from an action post with no query', () => {
    expect(loginTarget(urlOf('/settings.data'))).toBe('/settings')
  })

  it('leaves a path alone when .data only appears in the middle', () => {
    expect(loginTarget(urlOf('/settings.data.export'))).toBe('/settings.data.export')
  })

  it('drops every copy of a duplicated routes param', () => {
    expect(loginTarget(urlOf('/holdings.data?_routes=root&_routes=routes%2Fholdings'))).toBe(
      '/holdings',
    )
  })

  it('keeps the rest of the query when the routes param sits between other params', () => {
    expect(loginTarget(urlOf('/holdings.data?group=category&_routes=root&sort=name'))).toBe(
      '/holdings?group=category&sort=name',
    )
  })
})

describe('every loginTarget output', () => {
  const singleFetchUrls = [
    '/_.data',
    '/_.data?_routes=routes%2Fdashboard',
    '/_.data?index',
    '/settings.data?index',
    '/settings.data?_routes=root%2Croutes%2Fsettings',
    '/holdings.data?index=1',
    '/holdings?group=category',
    '/settings.data.export',
    '/holdings.data?_routes=root&_routes=routes%2Fholdings',
  ]

  it.each(singleFetchUrls)('round-trips through safeNext unchanged: %s', (raw) => {
    const target = loginTarget(urlOf(raw))
    const expected = target === '' ? '/' : target

    expect(safeNext(target === '' ? null : target)).toBe(expected)
  })
})

describe('the sign-in detour a signed-out visitor is sent on', () => {
  const asked = (path: string): Request => new Request(`https://portofoliu.app${path}`)

  const nextOf = (redirected: string): string | null =>
    new URL(redirected, 'https://portofoliu.app').searchParams.get('next')

  it('keeps the whole consent request, query and all, through /login', () => {
    const detour = anonymousUrl(asked(CONNECT))

    expect(detour.startsWith('/login?')).toBe(true)
    expect(nextOf(detour)).toBe(CONNECT)
    expect(safeNext(nextOf(detour))).toBe(CONNECT)
  })

  it('keeps it on the expired-session detour as well', () => {
    const detour = loginUrl(asked(CONNECT), 'expired')

    expect(nextOf(detour)).toBe(CONNECT)
    expect(new URL(detour, 'https://portofoliu.app').searchParams.get('ended')).toBe('expired')
    expect(safeNext(nextOf(detour))).toBe(CONNECT)
  })

  it('keeps it through the single-fetch data request the router actually sends', () => {
    const detour = anonymousUrl(asked(`/connect.data?ask=${ASK}&_routes=root%2Croutes%2Fconnect`))

    expect(safeNext(nextOf(detour))).toBe(CONNECT)
  })
})
