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

  it('counts the failed symbols against everything held', () => {
    expect(degradedReasons(degradedRun)[0]).toBe(
      '1 of 2 held symbols could not be priced by any source',
    )
  })

  it.each([
    ['deferredHeldCount', 1, '1 held symbol was deferred by scheduling caps'],
    ['deferredHeldCount', 2, '2 held symbols were deferred by scheduling caps'],
    ['quotesRejected', 2, '2 price observations were rejected'],
    ['partial', true, 'the run deadline passed before every stage finished'],
    [
      'snapshotsKept',
      1,
      '1 of 3 tenants kept an earlier snapshot, because this run lost valuations the stored row had',
    ],
    [
      'snapshotsSkipped',
      1,
      '1 of 3 tenants got no snapshot, because this run could not read their holdings at all',
    ],
    ['snapshotsFailed', 1, '1 snapshot upserts failed'],
    ['errors', ['fx write for EUR/USD: 500'], '1 non-fatal errors were collected'],
  ] as const)('explains %s of %j on its own', (field, value, reason) => {
    expect(degradedReasons({ ...cleanRun, tenants: 3, [field]: value })).toEqual([reason])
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

  it('hands back a book that claims no delivery, however loudly it wants one', () => {
    const first = noteFailing({}, 'run-failed', NOW)
    const decision = noteFailing(first.book, 'run-failed', later(15 * MINUTE_MS))

    expect(decision.notify).toBe(true)
    expect(decision.book['run-failed']?.lastNotifiedAt).toBeNull()
  })

  it('respects the 1h grace window during 45 minutes of continuous degradation (4 consecutive ticks)', () => {
    let book: AlertBook = {}
    const notifiedAt: number[] = []

    for (const index of [0, 1, 2, 3, 4]) {
      const at = later(index * 15 * MINUTE_MS)
      const decision = noteFailing(book, 'run-degraded', at)

      book = decision.notify ? markNotified(decision.book, 'run-degraded', at) : decision.book

      if (decision.notify) {
        notifiedAt.push(index)
      }
    }

    // 0m, 15m, 30m, 45m stay quiet; 60m (tick 4) notifies once 1h grace has elapsed.
    expect(notifiedAt).toEqual([4])
  })

  it('notifies on flapping 3-degraded / 1-clean ticks once 4 of the last 8 ticks degrade, while respecting the 24h repeat window', () => {
    let book: AlertBook = {}
    const ticks: readonly boolean[] = [true, true, true, false, true, true, true, false, true]
    const notifiedAtTicks: number[] = []

    for (const [index, isDegraded] of ticks.entries()) {
      const at = later(index * 15 * MINUTE_MS)

      if (isDegraded) {
        const decision = noteFailing(book, 'run-degraded', at)

        book = decision.notify ? markNotified(decision.book, 'run-degraded', at) : decision.book

        if (decision.notify) {
          notifiedAtTicks.push(index)
        }
      } else {
        ;({ book } = noteHealthy(book, 'run-degraded', at))
      }
    }

    // Tick 4 is the 4th degraded run in the rolling window (after 3 degraded + 1 clean).
    // Subsequent flapping ticks stay quiet inside the 24h repeat window.
    expect(notifiedAtTicks).toEqual([4])
    expect(book['run-degraded']?.lastNotifiedAt).not.toBeNull()
  })

  it('does not falsely recover or re-alert every 2 hours on repeating DDCC flapping cycles', () => {
    let book: AlertBook = {}
    const pattern: readonly boolean[] = [true, true, false, false]
    const alerts: number[] = []
    const recoveries: number[] = []

    // Simulate 10 hours (40 ticks) of DDCCDDCC...
    for (let index = 0; index < 40; index += 1) {
      const at = later(index * 15 * MINUTE_MS)
      const isDegraded = pattern[index % pattern.length] ?? false

      if (isDegraded) {
        const decision = noteFailing(book, 'run-degraded', at)

        book = decision.notify ? markNotified(decision.book, 'run-degraded', at) : decision.book

        if (decision.notify) {
          alerts.push(index)
        }
      } else {
        const decision = noteHealthy(book, 'run-degraded', at)

        ;({ book } = decision)

        if (decision.recovered) {
          recoveries.push(index)
        }
      }
    }

    expect(alerts).toEqual([5])
    expect(recoveries).toEqual([])
  })

  it('requires both 2 consecutive clean ticks AND the rolling window to clear before recovering', () => {
    let book: AlertBook = {}

    for (const [index, isDegraded] of [true, true, true, false, true].entries()) {
      const at = later(index * 15 * MINUTE_MS)

      if (isDegraded) {
        const decision = noteFailing(book, 'run-degraded', at)

        book = decision.notify ? markNotified(decision.book, 'run-degraded', at) : decision.book
      } else {
        ;({ book } = noteHealthy(book, 'run-degraded', at))
      }
    }

    // Clean ticks 1-3 still leave 4 degraded ticks inside the 8-tick rolling window.
    for (const offset of [5, 6, 7]) {
      const clean = noteHealthy(book, 'run-degraded', later(offset * 15 * MINUTE_MS))

      expect(clean.recovered).toBe(false)
      expect(clean.book['run-degraded']).toBeDefined()
      ;({ book } = clean)
    }

    // Clean tick 4 drops degraded count to 3 (< 4) with 4 trailing clean ticks -> recovers and resets.
    const recovered = noteHealthy(book, 'run-degraded', later(8 * 15 * MINUTE_MS))

    expect(recovered.recovered).toBe(true)
    expect(recovered.book['run-degraded']).toBeUndefined()
    expect(recovered.book.recentDegraded).toBeUndefined()

    // One isolated degraded run after recovery must not immediately re-alert.
    expect(noteFailing(recovered.book, 'run-degraded', later(9 * 15 * MINUTE_MS)).notify).toBe(
      false,
    )
  })

  it('requires 2 consecutive clean ticks even when fewer than 4 degraded ticks were recorded', () => {
    const first = noteFailing({}, 'run-degraded', NOW)
    const second = noteFailing(first.book, 'run-degraded', later(HOUR_MS))
    const notified = markNotified(second.book, 'run-degraded', later(HOUR_MS))

    const clean1 = noteHealthy(notified, 'run-degraded', later(75 * MINUTE_MS))

    expect(clean1.recovered).toBe(false)
    expect(clean1.book['run-degraded']).toBeDefined()

    const clean2 = noteHealthy(clean1.book, 'run-degraded', later(90 * MINUTE_MS))

    expect(clean2.recovered).toBe(true)
    expect(clean2.book['run-degraded']).toBeUndefined()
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
