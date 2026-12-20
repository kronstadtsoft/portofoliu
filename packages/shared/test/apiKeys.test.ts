import {
  connectionExpiryCutoff,
  isExpiredConnection,
  MCP_CONNECTION_TTL_DAYS,
  MCP_CONNECTION_TTL_MS,
  MCP_CONNECTION_TTL_SECONDS,
} from '@portfolio/shared'
import { describe, expect, it } from 'vitest'

const NOW = new Date('2026-12-20T12:00:00.000Z')

describe('assistant connection lifetime', () => {
  it('defines one 90-day lifetime shared by OAuth grants and CMS keys', () => {
    expect(MCP_CONNECTION_TTL_DAYS).toBe(90)
    expect(MCP_CONNECTION_TTL_SECONDS).toBe(7_776_000)
    expect(MCP_CONNECTION_TTL_MS).toBe(7_776_000_000)
    expect(connectionExpiryCutoff(NOW)).toBe('2026-09-21T12:00:00.000Z')
  })

  it('marks a connection expired at and past 90 days, never before', () => {
    expect(
      isExpiredConnection({ grantTxn: 'txn-1', createdAt: '2026-09-21T12:00:01.000Z' }, NOW),
    ).toBe(false)
    expect(
      isExpiredConnection({ grantTxn: 'txn-1', createdAt: '2026-09-21T12:00:00.000Z' }, NOW),
    ).toBe(true)
    expect(
      isExpiredConnection({ grantTxn: 'txn-1', createdAt: '2026-06-01T00:00:00.000Z' }, NOW),
    ).toBe(true)
  })

  it('never expires a personal API key minted in Settings, however old', () => {
    expect(isExpiredConnection({ createdAt: '2020-01-01T00:00:00.000Z' }, NOW)).toBe(false)
    expect(
      isExpiredConnection({ grantTxn: null, createdAt: '2020-01-01T00:00:00.000Z' }, NOW),
    ).toBe(false)
    expect(isExpiredConnection({ grantTxn: '', createdAt: '2020-01-01T00:00:00.000Z' }, NOW)).toBe(
      false,
    )
  })

  it('does not treat a row with a missing or unreadable timestamp as expired', () => {
    expect(isExpiredConnection({ grantTxn: 'txn-1' }, NOW)).toBe(false)
    expect(isExpiredConnection({ grantTxn: 'txn-1', createdAt: null }, NOW)).toBe(false)
    expect(isExpiredConnection({ grantTxn: 'txn-1', createdAt: 'not-a-date' }, NOW)).toBe(false)
  })
})
