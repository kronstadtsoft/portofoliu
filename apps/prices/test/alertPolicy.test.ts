import { describe, expect, it } from 'vitest'
import {
  type AlertBook,
  type AlertKind,
  degradedReasons,
  markNotified,
  noteFailing,
  noteHealthy,
} from '../src/alertPolicy'
import type { RunSummary } from '../src/run'
import { cleanRun, degradedRun, NOW } from './fixtures/runs'

const MINUTE_MS = 60_000

const HOUR_MS = 60 * MINUTE_MS

const later = (ms: number): Date => new Date(NOW.getTime() + ms)

const tickOf = (book: AlertBook, kind: AlertKind, now: Date): AlertBook => {
  const decision = noteFailing(book, kind, now)

  return decision.notify ? markNotified(decision.book, kind, now) : decision.book
}

const quietDay: RunSummary = { ...cleanRun, pricesWritten: 0, fxWritten: 0 }

describe('degradedReasons', () => {
  it('says nothing about a clean run', () => {
    expect(degradedReasons(cleanRun)).toEqual([])
  })

  it('reuses the run summary rather than recomputing what went wrong', () => {
    expect(degradedReasons(degradedRun)[0]).toContain('1 of 2 held symbols')
    expect(degradedReasons({ ...cleanRun, partial: true })).toHaveLength(1)
    expect(degradedReasons({ ...cleanRun, snapshotsKept: 1 })).toHaveLength(1)
    expect(degradedReasons({ ...cleanRun, snapshotsSkipped: 1 })).toHaveLength(1)
    expect(degradedReasons({ ...cleanRun, snapshotsFailed: 1 })).toHaveLength(1)
    expect(degradedReasons({ ...cleanRun, errors: ['fx write for EUR/USD: 500'] })).toHaveLength(1)
  })

  it('counts an ordinary quiet day as clean', () => {
    expect(degradedReasons(quietDay)).toEqual([])
  })
})

describe('noteFailing', () => {
  it('holds a degraded run back until it has persisted past the grace window', () => {
    const first = noteFailing({}, 'run-degraded', NOW)

    expect(first.notify).toBe(false)

    const second = noteFailing(first.book, 'run-degraded', later(30 * MINUTE_MS))

    expect(second.notify).toBe(false)
    expect(second.seen.occurrences).toBe(2)

    const third = noteFailing(second.book, 'run-degraded', later(HOUR_MS))

    expect(third.notify).toBe(true)
  })

  it('does not repeat a degraded alert inside its repeat window', () => {
    const raised = tickOf({}, 'run-degraded', new Date(NOW.getTime() - 2 * HOUR_MS))
    const notified = tickOf(raised, 'run-degraded', NOW)

    expect(noteFailing(raised, 'run-degraded', NOW).notify).toBe(true)
    expect(noteFailing(notified, 'run-degraded', later(HOUR_MS)).notify).toBe(false)
    expect(noteFailing(notified, 'run-degraded', later(25 * HOUR_MS)).notify).toBe(true)
  })

  it('holds one aborted run back and sends on the second in a row', () => {
    const first = noteFailing({}, 'run-failed', NOW)

    expect(first.notify).toBe(false)

    const second = noteFailing(first.book, 'run-failed', later(15 * MINUTE_MS))

    expect(second.notify).toBe(true)
  })

  it('does not repeat an aborted-run alert inside its repeat window', () => {
    const once = tickOf({}, 'run-failed', NOW)
    const notified = tickOf(once, 'run-failed', NOW)

    expect(noteFailing(notified, 'run-failed', later(MINUTE_MS)).notify).toBe(false)
    expect(noteFailing(notified, 'run-failed', later(7 * HOUR_MS)).notify).toBe(true)
  })

  it('sends on the first failed backup, with no grace at all', () => {
    expect(noteFailing({}, 'backup-failed', NOW).notify).toBe(true)
  })

  it('hands back a book that claims no delivery, however loudly it wants one', () => {
    const decision = noteFailing({}, 'backup-failed', NOW)

    expect(decision.notify).toBe(true)
    expect(decision.book['backup-failed']?.lastNotifiedAt).toBeNull()
  })
})

describe('markNotified', () => {
  it('is the only thing that stamps a delivery, and stamps just the one kind', () => {
    const failing = noteFailing({}, 'run-failed', NOW).book
    const both = noteFailing(failing, 'run-degraded', NOW).book
    const stamped = markNotified(both, 'run-failed', NOW)

    expect(stamped['run-failed']?.lastNotifiedAt).toBe(NOW.toISOString())
    expect(stamped['run-degraded']?.lastNotifiedAt).toBeNull()
  })

  it('has nothing to stamp for a kind the book does not carry', () => {
    expect(markNotified({}, 'run-failed', NOW)).toEqual({})
  })

  it('keeps the occurrence count the withheld ticks accumulated', () => {
    const once = noteFailing({}, 'run-failed', NOW).book
    const twice = noteFailing(once, 'run-failed', NOW).book

    expect(markNotified(twice, 'run-failed', NOW)['run-failed']?.occurrences).toBe(2)
  })
})

describe('noteHealthy', () => {
  it('forgets a condition nobody was told about', () => {
    const seen = noteFailing({}, 'run-degraded', NOW)
    const cleared = noteHealthy(seen.book, 'run-degraded', NOW)

    expect(cleared.recovered).toBe(false)
    expect(cleared.book['run-degraded']).toBeUndefined()
  })

  it('announces a recovery only when an alert actually went out', () => {
    const once = tickOf({}, 'run-failed', NOW)

    expect(noteHealthy(once, 'run-failed', NOW).recovered).toBe(false)
    expect(noteHealthy(tickOf(once, 'run-failed', NOW), 'run-failed', NOW).recovered).toBe(true)
  })

  it('remembers an unsent aborted run across clean runs for six hours', () => {
    const once = noteFailing({}, 'run-failed', NOW).book
    const kept = noteHealthy(once, 'run-failed', later(5 * HOUR_MS))

    expect(kept.book['run-failed']?.occurrences).toBe(1)
    expect(noteFailing(kept.book, 'run-failed', later(5 * HOUR_MS)).notify).toBe(true)
    expect(noteHealthy(once, 'run-failed', later(7 * HOUR_MS)).book['run-failed']).toBeUndefined()
  })

  it('leaves the other kinds alone', () => {
    const failed = noteFailing({}, 'run-failed', NOW)
    const degraded = noteFailing(failed.book, 'run-degraded', NOW)

    expect(noteHealthy(degraded.book, 'run-degraded', NOW).book['run-failed']).toBeDefined()
  })
})
