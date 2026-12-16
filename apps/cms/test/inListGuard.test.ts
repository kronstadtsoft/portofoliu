import { NextRequest } from 'next/server'
import { describe, expect, it } from 'vitest'
import { middleware } from '../src/middleware'

const CMS = 'https://cms.portofoliu.app'

const symbols = (count: number): string =>
  Array.from({ length: count }, (_, index) => `S${index + 1}`).join(',')

const messageOf = async (
  search: URLSearchParams,
): Promise<{ status: number; message: unknown }> => {
  const response = await middleware(new NextRequest(`${CMS}/api/prices?${search}`))
  const body: { errors?: { message?: unknown }[] } = await response.json()

  return { status: response.status, message: body.errors?.[0]?.message }
}

describe('the [in] guard in the CMS middleware', () => {
  it('passes 50 comma-separated values and refuses 51 with a 400 that names the list', async () => {
    const fifty = new URLSearchParams({ 'where[symbol][in]': symbols(50) })
    const passed = await middleware(new NextRequest(`${CMS}/api/prices?${fifty}`))
    expect(passed.headers.get('x-middleware-next')).toBe('1')

    const search = new URLSearchParams({ 'where[symbol][in]': symbols(51), limit: '510' })

    await expect(messageOf(search)).resolves.toEqual({
      status: 400,
      message:
        '51 [in] values in where[symbol][in]. A query takes at most 50; split the values into ' +
        'several requests.',
    })
  })

  it('counts indexed values and nested [not_in] lists the same way', async () => {
    const search = new URLSearchParams(
      Array.from({ length: 51 }, (_, index) => [`where[and][0][id][not_in][${index}]`, `${index}`]),
    )

    await expect(messageOf(search)).resolves.toEqual({
      status: 400,
      message:
        '51 [in] values in where[and][0][id][not_in]. A query takes at most 50; split the ' +
        'values into several requests.',
    })
  })

  it('adds up a repeated key and every list in the query', async () => {
    const search = new URLSearchParams([
      ['where[symbol][in]', symbols(20)],
      ['where[symbol][in]', symbols(20)],
      ['where[quote][in][]', 'USD,EUR,RON,GBP,CHF,JPY,SEK,NOK,DKK,PLN,HUF'],
    ])

    await expect(messageOf(search)).resolves.toEqual({
      status: 400,
      message:
        '51 [in] values in where[symbol][in], where[quote][in]. A query takes at most 50; ' +
        'split the values into several requests.',
    })
  })
})
