import { chunks, ERASURE_LEDGER_PREFIX, MS_PER_DAY } from '@portfolio/shared'

const DAILY_DAYS = 35

const MONTHLY_MONTHS = 12

const FLOOR = 7

const TIME_TRAVEL_DAYS = 30

const DELETE_BATCH = 100

const MONTH_KEY_LENGTH = 7

const MONTHS_PER_YEAR = 12

interface StoredBackup {
  readonly key: string
  readonly uploaded: Date
  readonly size: number
}

interface PruneResult {
  readonly kept: number
  readonly deleted: readonly string[]
}

interface BackupPruneResult extends PruneResult {
  readonly oldestKept: Date | null
}

const monthOf = (at: Date): string => at.toISOString().slice(0, MONTH_KEY_LENGTH)

const monthsBetween = (from: Date, to: Date): number =>
  (to.getUTCFullYear() - from.getUTCFullYear()) * MONTHS_PER_YEAR +
  (to.getUTCMonth() - from.getUTCMonth())

const newestFirst = (left: StoredBackup, right: StoredBackup): number =>
  right.uploaded.getTime() - left.uploaded.getTime()

const monthlyKeepers = (backups: readonly StoredBackup[], now: Date): ReadonlySet<string> => {
  const oldestPerMonth = new Map<string, StoredBackup>()

  const recent = backups.filter((backup) => monthsBetween(backup.uploaded, now) < MONTHLY_MONTHS)

  for (const backup of recent) {
    const month = monthOf(backup.uploaded)
    const known = oldestPerMonth.get(month)

    if (known === undefined || backup.uploaded.getTime() < known.uploaded.getTime()) {
      oldestPerMonth.set(month, backup)
    }
  }

  return new Set([...oldestPerMonth.values()].map((backup) => backup.key))
}

const expendable = (backups: readonly StoredBackup[], now: Date): readonly string[] => {
  const ordered = [...backups].sort(newestFirst)
  const monthlies = monthlyKeepers(ordered, now)
  const dailyCutoff = now.getTime() - DAILY_DAYS * MS_PER_DAY

  return ordered
    .slice(FLOOR)
    .filter((backup) => backup.uploaded.getTime() < dailyCutoff && !monthlies.has(backup.key))
    .map((backup) => backup.key)
}

const listStored = async (bucket: R2Bucket, prefix: string): Promise<readonly StoredBackup[]> => {
  const stored: StoredBackup[] = []
  let cursor: string | undefined

  do {
    const page = await bucket.list({
      prefix,
      ...(cursor === undefined ? {} : { cursor }),
    })

    for (const object of page.objects) {
      stored.push({ key: object.key, uploaded: object.uploaded, size: object.size })
    }

    cursor = page.truncated ? page.cursor : undefined
  } while (cursor !== undefined)

  return stored
}

const deleteKeys = async (bucket: R2Bucket, keys: readonly string[]): Promise<void> => {
  for (const batch of chunks(keys, DELETE_BATCH)) {
    await bucket.delete([...batch])
  }
}

const oldestOf = (stored: readonly StoredBackup[]): Date | null =>
  stored.reduce<Date | null>(
    (oldest, backup) => (oldest === null || backup.uploaded < oldest ? backup.uploaded : oldest),
    null,
  )

const pruneBackups = async (
  bucket: R2Bucket,
  prefix: string,
  now: Date,
): Promise<BackupPruneResult> => {
  const stored = await listStored(bucket, prefix)
  const deleted = expendable(stored, now)
  const doomed = new Set(deleted)

  await deleteKeys(bucket, deleted)

  return {
    kept: stored.length - deleted.length,
    deleted,
    oldestKept: oldestOf(stored.filter((backup) => !doomed.has(backup.key))),
  }
}

// An erasure must outlive every copy of the database that still holds the account: each dump
// taken before it, and the Time Travel window.
const settledErasures = (
  erasures: readonly StoredBackup[],
  oldestDump: Date | null,
  now: Date,
): readonly string[] => {
  const travelCutoff = now.getTime() - TIME_TRAVEL_DAYS * MS_PER_DAY
  const cutoff = oldestDump === null ? travelCutoff : Math.min(oldestDump.getTime(), travelCutoff)

  return erasures
    .filter((erasure) => erasure.uploaded.getTime() < cutoff)
    .map((erasure) => erasure.key)
}

const pruneErasureLedger = async (
  bucket: R2Bucket,
  oldestDump: Date | null,
  now: Date,
): Promise<PruneResult> => {
  const erasures = await listStored(bucket, ERASURE_LEDGER_PREFIX)
  const deleted = settledErasures(erasures, oldestDump, now)

  await deleteKeys(bucket, deleted)

  return { kept: erasures.length - deleted.length, deleted }
}

export type { BackupPruneResult, PruneResult, StoredBackup }
export {
  DAILY_DAYS,
  expendable,
  FLOOR,
  listStored,
  MONTHLY_MONTHS,
  pruneBackups,
  pruneErasureLedger,
}
