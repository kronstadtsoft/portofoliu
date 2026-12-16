import { CMS_ORIGIN } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { listByOwner } from '../src/cmsQuery'
import { toHolding } from '../src/cmsTypes'

interface Page {
  readonly docs: readonly unknown[]
  readonly hasNextPage?: boolean
}

const capture = (pages: readonly Page[]) => {
  const calls: URLSearchParams[] = []
  const request = (_method: string, path: string): Promise<unknown> => {
    calls.push(new URL(`${CMS_ORIGIN}${path}`).searchParams)

    return Promise.resolve(pages[Math.min(calls.length - 1, pages.length - 1)])
  }

  return { request, calls }
}

const namesByOwner = async (pages: readonly Page[], owners: readonly number[]) => {
  const { request, calls } = capture(pages)
  const grouped = await listByOwner(request, 'holdings', {}, owners, toHolding)

  return {
    calls,
    names: [...grouped.entries()].map(([owner, rows]): [number, readonly string[]] => [
      owner,
      rows.map((row) => row.name),
    ]),
  }
}

describe('listByOwner', () => {
  it('gives each member back only their own rows from the one query', async () => {
    const { calls, names } = await namesByOwner(
      [
        {
          docs: [
            { id: 10, owner: 4, name: 'Apple' },
            { id: 11, owner: 9, name: 'Sanofi' },
            { id: 12, owner: 4, name: 'Cash' },
          ],
        },
      ],
      [4, 9, 7],
    )

    expect(calls.map((call) => call.get('where[owner][in]'))).toEqual(['4,9,7'])
    expect(names).toEqual([
      [4, ['Apple', 'Cash']],
      [9, ['Sanofi']],
      [7, []],
    ])
  })

  it('drops a row whose owner is missing or was not asked for', async () => {
    const { names } = await namesByOwner(
      [
        {
          docs: [
            { id: 10, name: 'Unowned' },
            { id: 11, owner: 5, name: 'Stranger' },
            { id: 12, owner: { id: 4 }, name: 'Mine' },
          ],
        },
      ],
      [4],
    )

    expect(names).toEqual([[4, ['Mine']]])
  })

  it('reads the next page, in id order, while the CMS says there is one', async () => {
    const { calls, names } = await namesByOwner(
      [
        { docs: [{ id: 1, owner: 4, name: 'First' }], hasNextPage: true },
        { docs: [{ id: 2, owner: 4, name: 'Second' }], hasNextPage: false },
      ],
      [4],
    )

    expect(calls.map((call) => [call.get('page'), call.get('sort')])).toEqual([
      ['1', 'id'],
      ['2', 'id'],
    ])
    expect(names).toEqual([[4, ['First', 'Second']]])
  })

  it('splits a long owner list so no query binds more than 50 owners', async () => {
    const owners = Array.from({ length: 60 }, (_, index) => index + 1)
    const { calls } = await namesByOwner([{ docs: [] }], owners)

    expect(calls.map((call) => call.get('where[owner][in]')?.split(',').length)).toEqual([50, 10])
  })

  it('gives an owner in the second batch the rows that batch returned', async () => {
    const owners = Array.from({ length: 60 }, (_, index) => index + 1)
    const { names } = await namesByOwner(
      [
        { docs: [{ id: 1, owner: 3, name: 'First batch' }] },
        { docs: [{ id: 2, owner: 55, name: 'Second batch' }] },
      ],
      owners,
    )

    expect(names.filter(([, rows]) => rows.length > 0)).toEqual([
      [3, ['First batch']],
      [55, ['Second batch']],
    ])
  })
})
