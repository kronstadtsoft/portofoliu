import { describe, expect, it } from 'vitest'
import { readPages } from '../src/pages'

const pagesOf = (count: number) => (paging: Readonly<Record<'limit' | 'page', string>>) => {
  const page = Number(paging.page)

  return Promise.resolve({ page, limit: paging.limit, hasNextPage: page < count })
}

describe('readPages', () => {
  it('reads until a page says there is no next one', async () => {
    const { payloads, truncated } = await readPages(pagesOf(3))

    expect(payloads).toEqual([
      { page: 1, limit: '200', hasNextPage: true },
      { page: 2, limit: '200', hasNextPage: true },
      { page: 3, limit: '200', hasNextPage: false },
    ])
    expect(truncated).toBe(false)
  })

  it('stops at maxPages and says the read was truncated', async () => {
    const { payloads, truncated } = await readPages(pagesOf(5), { limit: 50, maxPages: 2 })

    expect(payloads).toEqual([
      { page: 1, limit: '50', hasNextPage: true },
      { page: 2, limit: '50', hasNextPage: true },
    ])
    expect(truncated).toBe(true)
  })

  it('stops at totalPages when a page keeps saying there is a next one', async () => {
    const { payloads, truncated } = await readPages(() =>
      Promise.resolve({ hasNextPage: true, totalPages: 2 }),
    )

    expect(payloads).toHaveLength(2)
    expect(truncated).toBe(false)
  })

  it('reads one page when the answer carries no paging fields', async () => {
    const { payloads, truncated } = await readPages(() => Promise.resolve({ docs: [] }))

    expect(payloads).toEqual([{ docs: [] }])
    expect(truncated).toBe(false)
  })
})
