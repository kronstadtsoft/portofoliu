import { CURRENT_UPDATED_AT, EXPECTED_UPDATED_AT_HEADER } from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import type { CmsReader } from '../app/lib/cms-read.server'
import { logUpdate } from '../app/lib/research-write.server'

interface Entry {
  readonly date: string
  readonly note: string
}

interface Sent {
  readonly stamp: string | null
  readonly notes: readonly string[]
}

const form = (): FormData => {
  const data = new FormData()
  data.set('date', '2026-12-01')
  data.set('note', 'Mine')
  return data
}

// A note another tab adds an entry to just before each of the first `overtaken` saves.
const noteWith = (overtaken: number): { cms: CmsReader; sent: Sent[] } => {
  const sent: Sent[] = []
  const updates: Entry[] = []
  let version = 1
  const stamp = () => `v${version}`
  const readMaybe = () =>
    Promise.resolve({ id: 7, updatedAt: stamp(), updates: structuredClone(updates) })
  const cms: CmsReader = {
    read: readMaybe,
    readMaybe,
    fetch: (_path, init) => {
      if (sent.length < overtaken) {
        version += 1
        updates.push({ date: '2026-11-30T00:00:00.000Z', note: `Other ${version}` })
      }
      const expected = new Headers(init?.headers).get(EXPECTED_UPDATED_AT_HEADER)
      const body = JSON.parse(String(init?.body)) as { updates: Entry[] }
      sent.push({ stamp: expected, notes: body.updates.map((entry) => entry.note) })
      return Promise.resolve(
        expected === stamp()
          ? Response.json({ doc: { id: 7 } })
          : Response.json(
              { errors: [{ message: 'Changed.', data: { [CURRENT_UPDATED_AT]: stamp() } }] },
              { status: 409 },
            ),
      )
    },
  }
  return { cms, sent }
}

describe('logUpdate', () => {
  it('reads the note again when another tab added an entry first, and keeps both', async () => {
    const { cms, sent } = noteWith(1)
    expect(await logUpdate(cms, '7', form())).toBeNull()
    expect(sent).toEqual([
      { stamp: 'v1', notes: ['Mine'] },
      { stamp: 'v2', notes: ['Other 2', 'Mine'] },
    ])
  })

  it('gives up after a few tries and says the entry was not saved', async () => {
    const { cms, sent } = noteWith(Number.POSITIVE_INFINITY)
    expect(await logUpdate(cms, '7', form())).toContain('not saved')
    expect(sent).toHaveLength(3)
  })
})
