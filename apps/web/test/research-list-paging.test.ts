import { describe, expect, it } from 'vitest'
import type { CmsReader } from '../app/lib/cms-read.server'
import { shapeResearchList } from '../app/lib/research-list'
import { readResearchList } from '../app/lib/research-list.server'

const notes = Array.from({ length: 450 }, (_, index) => ({
  id: index + 1,
  company: `Note ${String(index + 1).padStart(3, '0')}`,
  status: 'watchlist',
}))

const answer = (path: string): unknown => {
  const url = new URL(path, 'http://cms.test')
  const limit = Number(url.searchParams.get('limit') ?? 10)
  const start = (Number(url.searchParams.get('page') ?? 1) - 1) * limit
  const rows = url.pathname === '/api/research' ? notes : []
  return {
    docs: rows.slice(start, start + limit),
    hasNextPage: start + limit < rows.length,
    totalPages: Math.max(Math.ceil(rows.length / limit), 1),
  }
}

const cms = {
  fetch: () => Promise.reject(new Error('no writes in this test')),
  read: (path: string) => Promise.resolve(answer(path)),
  readMaybe: (path: string) => Promise.resolve(answer(path)),
} satisfies CmsReader

const shaped = async (search: string) =>
  shapeResearchList({
    ...(await readResearchList(cms)),
    prices: new Map(),
    params: new URLSearchParams(search),
    staleAfterMinutes: 60,
    upsideBasis: 'point',
    now: new Date(),
  })

describe('the research list', () => {
  it('lists and counts every note, however many pages they take', async () => {
    const list = await shaped('')
    expect(list.total).toBe(450)
    expect(list.entries).toHaveLength(450)
  })

  it('finds a note that lies past the first page', async () => {
    const list = await shaped('q=note%20450')
    expect(list.entries.map((entry) => entry.company)).toEqual(['Note 450'])
  })
})
