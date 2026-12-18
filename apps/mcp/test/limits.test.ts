import type { CallToolResult } from '@modelcontextprotocol/server'
import { describe, expect, it } from 'vitest'
import type { Reply } from './fakes/cms'
import { called, textOf, toolsAnswering } from './fakes/server'

const BURST_MESSAGE =
  'This key is sending requests faster than the free plan allows (60 a minute). ' +
  'Wait a moment and try again.'

const BUDGET_MESSAGE =
  'This account has used all 1,000 API operations its free plan allows today. ' +
  'The count resets at midnight UTC.'

const burst: Reply = {
  status: 429,
  body: { errors: [{ message: BURST_MESSAGE }] },
  headers: {
    'Retry-After': '60',
    'RateLimit-Limit': '1000',
    'RateLimit-Remaining': '812',
    'RateLimit-Reset': '43200',
  },
}

const budget: Reply = {
  status: 429,
  body: { errors: [{ message: BUDGET_MESSAGE }] },
  headers: {
    'Retry-After': '43200',
    'RateLimit-Limit': '1000',
    'RateLimit-Remaining': '0',
    'RateLimit-Reset': '43200',
  },
}

const refusalFor = (reply: Reply): Promise<CallToolResult> =>
  called(toolsAnswering(() => reply).tools, 'list_accounts')

describe('a 429 from the CMS', () => {
  it('comes back as a tool error, not as a value the model might read as data', async () => {
    const result = await refusalFor(burst)

    expect(result.isError).toBe(true)
  })

  it("repeats the CMS's own words rather than inventing new ones", async () => {
    expect(textOf(await refusalFor(burst))).toContain(BURST_MESSAGE)
    expect(textOf(await refusalFor(budget))).toContain(BUDGET_MESSAGE)
  })

  it('names the burst limit as the kind that clears by itself, and surfaces Retry-After', async () => {
    const text = textOf(await refusalFor(burst))

    expect(text).toContain('per-minute burst limit')
    expect(text).toContain('Retry-After: 60')
    expect(text).toContain('Wait 60 seconds')
  })

  it('names the daily budget as the kind that will not clear for hours', async () => {
    const text = textOf(await refusalFor(budget))

    expect(text).toContain('daily operation budget')
    expect(text).toContain('does not clear for 12 hours')
    expect(text).toContain('Retry-After: 43200')
    expect(text).toContain('midnight UTC')
    expect(text).toContain('1000 operations a day and has 0 left')
  })

  it('tells the model to stop calling when the budget is gone, not to retry', async () => {
    const text = textOf(await refusalFor(budget))

    expect(text).toContain('Stop calling this server')
    expect(text).not.toContain('per-minute burst limit')
  })
})

describe('other refusals', () => {
  it('reads a revoked key as revoked, and says not to retry', async () => {
    const result = await refusalFor({ status: 401, body: { errors: [{ message: 'no' }] } })

    expect(result.isError).toBe(true)
    expect(textOf(result)).toContain('removed this connection')
    expect(textOf(result)).toContain('Do not retry')
  })

  it('reads a 403 on a read as a tenancy refusal and repeats the detail', async () => {
    const result = await refusalFor({
      status: 403,
      body: { errors: [{ message: 'You are not allowed to perform this action.' }] },
    })

    expect(textOf(result)).toContain('another ledger')
    expect(textOf(result)).not.toContain('reading only')
    expect(textOf(result)).toContain('not allowed to perform this action')
  })

  it('passes a quota refusal through in the words the CMS chose', async () => {
    const message = 'You have reached the limit of 300 holdings on this account.'
    const result = await refusalFor({ status: 400, body: { errors: [{ message }] } })

    expect(textOf(result)).toContain(message)
  })
})
