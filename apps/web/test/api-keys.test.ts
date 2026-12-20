import {
  API_PLAN_LIMITS,
  MAX_API_KEY_LABEL,
  MCP_KEY_LABEL_PREFIX,
  usageDayOf,
} from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import {
  apiKeyBody,
  apiKeyProblem,
  apiKeySection,
  apiKeyUsageQuery,
  connectionQuery,
  hasConnection,
  operationsNote,
  planNote,
  readApiKeys,
  readMintedKey,
} from '../app/lib/api-keys'

const formOf = (values: Record<string, string>): FormData => {
  const form = new FormData()
  for (const [key, value] of Object.entries(values)) {
    form.set(key, value)
  }
  return form
}

const NO_USAGE: ReadonlyMap<number, number> = new Map()

const KEY_DOC = { id: 7, label: 'Laptop scripts', scope: 'read', keyPrefix: 'pat_ab12cd34' }

const A_DAY = [
  { id: 1, apiKey: 7, operations: 100 },
  { id: 2, apiKey: 7, operations: 42 },
  { id: 3, apiKey: 7, operations: 'lots' },
  { id: 4, apiKey: 8, operations: 58 },
  { id: 5, apiKey: null, operations: 9 },
]

describe('readApiKeys', () => {
  it('reads a key list and drops a row that names no prefix', () => {
    const rows = readApiKeys(
      [
        {
          id: 7,
          label: 'Laptop scripts',
          scope: 'read-write',
          keyPrefix: 'pat_ab12cd34',
          lastUsedAt: '2026-08-05T09:00:00.000Z',
          createdAt: '2026-08-01T09:00:00.000Z',
        },
        { id: 8, label: 'Half a row', scope: 'read' },
        { label: 'No id either', keyPrefix: 'pat_zz99yy88', scope: 'read' },
        { id: 9, keyPrefix: 'pat_ef56gh78', scope: 'vibes' },
      ],
      new Map([[7, 142]]),
    )
    expect(rows).toEqual([
      {
        id: 7,
        label: 'Laptop scripts',
        scope: 'read-write',
        keyPrefix: 'pat_ab12cd34',
        lastUsedAt: '2026-08-05T09:00:00.000Z',
        createdAt: '2026-08-01T09:00:00.000Z',
        operationsToday: 142,
        connection: false,
      },
      {
        id: 9,
        label: 'pat_ef56gh78',
        scope: null,
        keyPrefix: 'pat_ef56gh78',
        lastUsedAt: null,
        createdAt: null,
        operationsToday: 0,
        connection: false,
      },
    ])
  })

  it('marks a key minted by approving a connection, so the list can say so', () => {
    const rows = readApiKeys(
      [
        {
          id: 12,
          label: `${MCP_KEY_LABEL_PREFIX}Claude`,
          scope: 'read',
          keyPrefix: 'pat_mn34op56',
          grantTxn: 'txn-abc',
        },
        { id: 13, label: 'MCP · laptop', scope: 'read', keyPrefix: 'pat_qr78st90', grantTxn: null },
      ],
      NO_USAGE,
    )

    expect(rows[0]?.connection).toBe(true)
    expect(rows[1]?.connection).toBe(false)
  })

  it('shows a scope it does not recognise rather than calling it read only', () => {
    const rows = readApiKeys(
      [{ id: 11, label: 'Minted by a later build', scope: 'admin', keyPrefix: 'pat_ij90kl12' }],
      NO_USAGE,
    )
    expect(rows[0]?.id, 'an unknown scope dropped the row, leaving the key un-revokable').toBe(11)
    expect(rows[0]?.scope).toBeNull()
  })

  it('hides expired assistant connections while keeping live connections and old personal keys', () => {
    const now = new Date('2026-12-20T12:00:00.000Z')
    const rows = readApiKeys(
      [
        {
          id: 21,
          label: `${MCP_KEY_LABEL_PREFIX}Expired`,
          scope: 'read',
          keyPrefix: 'pat_ex111111',
          grantTxn: 'txn-expired',
          createdAt: '2026-09-21T12:00:00.000Z',
        },
        {
          id: 22,
          label: `${MCP_KEY_LABEL_PREFIX}Live`,
          scope: 'read',
          keyPrefix: 'pat_lv222222',
          grantTxn: 'txn-live',
          createdAt: '2026-09-21T12:00:01.000Z',
        },
        {
          id: 23,
          label: 'Old script',
          scope: 'read',
          keyPrefix: 'pat_ps333333',
          grantTxn: null,
          createdAt: '2025-01-01T00:00:00.000Z',
        },
      ],
      NO_USAGE,
      now,
    )

    expect(rows.map((row) => row.id)).toEqual([22, 23])
  })
})

describe('hasConnection and connectionQuery', () => {
  const now = new Date('2026-12-20T12:00:00.000Z')

  it('is true only when an unexpired connection exists', () => {
    expect(hasConnection({ docs: [KEY_DOC] }, now)).toBe(false)
    expect(
      hasConnection(
        {
          docs: [
            {
              id: 9,
              label: 'Claude',
              scope: 'read-write',
              keyPrefix: 'pat_x',
              grantTxn: 't1',
              createdAt: '2026-09-21T12:00:00.000Z',
            },
          ],
        },
        now,
      ),
    ).toBe(false)
    expect(
      hasConnection(
        {
          docs: [
            {
              id: 9,
              label: 'Claude',
              scope: 'read-write',
              keyPrefix: 'pat_x',
              grantTxn: 't1',
              createdAt: '2026-09-21T12:00:01.000Z',
            },
          ],
        },
        now,
      ),
    ).toBe(true)
    expect(hasConnection(null, now)).toBe(false)
  })

  it('asks the CMS only for connections created within the last 90 days', () => {
    const path = decodeURIComponent(connectionQuery(now))
    expect(path.startsWith('/api/api-keys?')).toBe(true)
    expect(path).toContain('where[grantTxn][exists]=true')
    expect(path).toContain('where[createdAt][greater_than]=2026-09-21T12:00:00.000Z')
  })
})

describe('apiKeyProblem', () => {
  it('refuses a key with no label, and one longer than the field holds', () => {
    expect(apiKeyProblem(formOf({ label: '   ', scope: 'read' }))['label']).toBe(
      'Give the key a name, so you can tell it from the others later.',
    )
    expect(
      apiKeyProblem(formOf({ label: 'x'.repeat(MAX_API_KEY_LABEL + 1), scope: 'read' }))['label'],
    ).toBe(`Use at most ${MAX_API_KEY_LABEL} characters.`)
    expect(apiKeyProblem(formOf({ label: 'x'.repeat(MAX_API_KEY_LABEL), scope: 'read' }))).toEqual(
      {},
    )
    expect(apiKeyBody(formOf({ label: '  Laptop scripts  ', scope: 'read-write' }))).toEqual({
      label: 'Laptop scripts',
      scope: 'read-write',
    })
  })

  it('refuses a scope that is neither read nor read-write', () => {
    expect(apiKeyProblem(formOf({ label: 'Laptop', scope: 'admin' }))['scope']).toBe(
      'A key is read only, or read and write.',
    )
    expect(apiKeyProblem(formOf({ label: 'Laptop' }))['scope']).toBeDefined()
    expect(apiKeyProblem(formOf({ label: 'Laptop', scope: 'read' }))).toEqual({})
    expect(
      readMintedKey({ doc: { label: 'Laptop', scope: 'admin' }, key: 'pat_whatever' }),
    ).toBeNull()
    expect(readMintedKey({ doc: { label: 'Laptop', scope: 'read' } })).toBeNull()
    expect(readMintedKey({ doc: { label: 'Laptop', scope: 'read' }, key: 'pat_whatever' })).toEqual(
      { key: 'pat_whatever', label: 'Laptop', scope: 'read' },
    )
  })
})

describe('the usage query the settings screen sends', () => {
  it('asks the CMS for today, in UTC', () => {
    const path = apiKeyUsageQuery(new Date('2026-08-06T23:59:59.000Z'))
    expect(path.startsWith('/api/api-key-usage?')).toBe(true)
    expect(decodeURIComponent(path)).toContain('where[day][equals]=2026-08-06')
    expect(decodeURIComponent(path)).toContain('depth=0')
    expect(apiKeyUsageQuery(new Date())).toContain(usageDayOf(new Date()))
  })
})

describe('apiKeySection', () => {
  it('sums the rows of one key, and ignores a count that will not read as a number', () => {
    const section = apiKeySection({ docs: [KEY_DOC] }, { docs: A_DAY }, 'plus')
    expect(
      section.keys.map((row) => row.id),
      'a key that is no longer listed became a row',
    ).toEqual([7])
    expect(
      section.keys[0]?.operationsToday,
      'the day did not sum, or a row with an unreadable count was counted anyway',
    ).toBe(142)
    expect(section.plan).toBe('plus')
  })

  it('counts a revoked key towards the account total it lists no row for', () => {
    const section = apiKeySection({ docs: [KEY_DOC] }, { docs: A_DAY }, 'plus')
    expect(section.operationsToday, 'the account total forgot the keys it no longer lists').toBe(
      209,
    )
  })

  it('reads a key with no usage row as zero, and falls back to the free plan', () => {
    const section = apiKeySection({ docs: [KEY_DOC] }, { docs: [] }, undefined)
    expect(section.keys[0]?.operationsToday, 'an unused key read blank rather than 0').toBe(0)
    expect(section.operationsToday).toBe(0)
    expect(section.plan).toBe('free')
  })
})

describe('the copy that states a plan', () => {
  it('names both limits, the day used so far, and that the day is UTC', () => {
    const note = planNote('free', 142)
    expect(note).toContain('Free plan')
    expect(note).toContain(`${String(API_PLAN_LIMITS.free.burstPerMinute)} requests a minute`)
    expect(note).toContain('1,000 operations a day')
    expect(note).toContain('used 142 today')
    expect(note).toContain('midnight UTC')
    expect(note, 'the screen implied a plan can be bought').toContain('nothing to buy')
    expect(planNote('plus', 0)).toContain('20,000 operations a day')
  })

  it('counts a key that has done nothing today as none rather than blank', () => {
    expect(operationsNote(0)).toBe('No operations today')
    expect(operationsNote(1)).toBe('1 operation today')
    expect(operationsNote(1042)).toBe('1,042 operations today')
  })
})
