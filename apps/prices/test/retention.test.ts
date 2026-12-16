import { describe, expect, it } from 'vitest'
import {
  DAILY_DAYS,
  expendable,
  FLOOR,
  pruneBackups,
  pruneErasureLedger,
  type StoredBackup,
} from '../src/retention'
import { createFakeBucket } from './fakes/bindings'

const NOW = new Date('2026-08-01T03:07:00.000Z')

const MS_PER_DAY = 86_400_000

const daysAgo = (days: number): Date => new Date(NOW.getTime() - days * MS_PER_DAY)

const backupAt = (uploaded: Date): StoredBackup => ({
  key: `d1/portfolio-db/portfolio-db-${uploaded.toISOString()}.sql`,
  uploaded,
  size: 1024,
})

const dailySeries = (count: number): StoredBackup[] =>
  Array.from({ length: count }, (_unused, index) => backupAt(daysAgo(index)))

describe('expendable', () => {
  it('keeps everything inside the daily window', () => {
    expect(expendable(dailySeries(DAILY_DAYS), NOW)).toEqual([])
  })

  it('never prunes below the floor, however old the backups are', () => {
    const ancient = Array.from({ length: FLOOR }, (_unused, index) =>
      backupAt(daysAgo(900 + index)),
    )

    expect(expendable(ancient, NOW)).toEqual([])
  })

  it('keeps the first backup of each month past the daily window and drops the rest', () => {
    const first = backupAt(new Date('2026-05-01T03:07:00.000Z'))
    const later = backupAt(new Date('2026-05-14T03:07:00.000Z'))
    const dropped = expendable([...dailySeries(FLOOR + 1), first, later], NOW)

    expect(dropped).toEqual([later.key])
  })

  it('keeps a month that holds only one backup, however far past the window it is', () => {
    const lonely = backupAt(daysAgo(DAILY_DAYS + 40))

    expect(expendable([...dailySeries(FLOOR + 1), lonely], NOW)).toEqual([])
  })

  it('lets a monthly go once it is older than a year', () => {
    const old = backupAt(new Date('2025-06-01T03:07:00.000Z'))
    const dropped = expendable([...dailySeries(FLOOR + 1), old], NOW)

    expect(dropped).toEqual([old.key])
  })

  it('is not confused by the order it receives the backups in', () => {
    const stale = backupAt(daysAgo(400))
    const series = [stale, ...dailySeries(FLOOR + 1)]

    expect(expendable(series, NOW)).toEqual([stale.key])
    expect(expendable([...series].reverse(), NOW)).toEqual([stale.key])
  })
})

describe('pruning the erasure ledger', () => {
  const prune = async (oldestDump: Date | null, erasures: Record<string, Date>) => {
    const { bucket, objects } = createFakeBucket(
      Object.entries(erasures).map(
        ([key, uploaded]): [string, { body: string; uploaded: Date }] => [
          key,
          { body: '', uploaded },
        ],
      ),
    )

    const result = await pruneErasureLedger(bucket, oldestDump, NOW)

    return { left: [...objects.keys()], result }
  }

  it('keeps an erasure while a dump taken before it still exists', async () => {
    const { left } = await prune(daysAgo(300), { 'erasures/4/a': daysAgo(200) })

    expect(left).toEqual(['erasures/4/a'])
  })

  it('lets an erasure go once every dump is newer than it and Time Travel has passed it', async () => {
    const { left, result } = await prune(daysAgo(60), {
      'erasures/4/a': daysAgo(90),
      'erasures/5/b': daysAgo(45),
    })

    expect(left).toEqual(['erasures/5/b'])
    expect(result).toEqual({ kept: 1, deleted: ['erasures/4/a'] })
  })

  it('keeps the last thirty days of erasures even when no dump predates them', async () => {
    const { left } = await prune(daysAgo(1), {
      'erasures/4/a': daysAgo(29),
      'erasures/5/b': daysAgo(31),
    })

    expect(left).toEqual(['erasures/4/a'])
  })

  it('falls back to the Time Travel window alone when there is no dump at all', async () => {
    const { left } = await prune(null, {
      'erasures/4/a': daysAgo(29),
      'erasures/5/b': daysAgo(31),
    })

    expect(left).toEqual(['erasures/4/a'])
  })
})

describe('pruning the dumps', () => {
  it('names the oldest dump it kept, which is what the erasure ledger is held against', async () => {
    const seed = [...dailySeries(FLOOR + 1), backupAt(daysAgo(400)), backupAt(daysAgo(200))].map(
      (backup): [string, { body: string; uploaded: Date }] => [
        backup.key,
        { body: 'dump', uploaded: backup.uploaded },
      ],
    )
    const { bucket } = createFakeBucket(seed)

    const result = await pruneBackups(bucket, 'd1/portfolio-db/', NOW)

    expect(result.oldestKept).toEqual(daysAgo(200))
  })
})
