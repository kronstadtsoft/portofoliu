import { asArray, asNonEmptyString, asRecord, parseJson, sleep } from '@portfolio/shared'
import { log } from './log'
import {
  type BackupPruneResult,
  listStored,
  type PruneResult,
  pruneBackups,
  pruneErasureLedger,
} from './retention'
import { requireSecret, requireVar } from './secrets'

const API_ROOT = 'https://api.cloudflare.com/client/v4'

const BACKUP_PREFIX = 'd1/portfolio-db/'

const BACKUP_CONTENT_TYPE = 'application/sql'

const ERROR_BODY_EXCERPT = 300

const EXPORT_TIMEOUT_MS = 30_000

const DOWNLOAD_TIMEOUT_MS = 120_000

const POLL_INTERVAL_MS = 2000

const POLL_LIMIT = 90

const MS_PER_SECOND = 1000

const ISO_SECONDS = 19

interface ExportConfig {
  readonly accountId: string
  readonly databaseId: string
  readonly token: string
}

interface ExportPoll {
  readonly bookmark: string | undefined
  readonly signedUrl: string | undefined
  readonly failure: string | undefined
}

interface BackupSummary {
  readonly key: string
  readonly bytes: number
  readonly polls: number
  readonly takenAt: string
  readonly durationMs: number
  readonly retention: BackupPruneResult
  readonly erasureLedger: PruneResult
}

interface BackupListing {
  readonly key: string
  readonly bytes: number
  readonly uploaded: string
}

const describeApiErrors = (envelope: Record<string, unknown> | undefined): string | undefined => {
  const errors = asArray(envelope?.['errors'])

  if (errors === undefined || errors.length === 0) {
    return undefined
  }

  return errors
    .map((entry) => asNonEmptyString(asRecord(entry)?.['message']) ?? JSON.stringify(entry))
    .join(' | ')
}

const describeJobFailure = (job: Record<string, unknown> | undefined): string | undefined => {
  if (asNonEmptyString(job?.['status']) !== 'error') {
    return undefined
  }

  return asNonEmptyString(job?.['error']) ?? 'the export job reported an error'
}

const readPoll = (payload: unknown): ExportPoll => {
  const envelope = asRecord(payload)
  const job = asRecord(envelope?.['result'])

  return {
    bookmark: asNonEmptyString(job?.['at_bookmark']),
    signedUrl: asNonEmptyString(asRecord(job?.['result'])?.['signed_url']),
    failure: describeApiErrors(envelope) ?? describeJobFailure(job),
  }
}

const callExport = async (config: ExportConfig, body: unknown): Promise<unknown> => {
  const response = await fetch(
    `${API_ROOT}/accounts/${config.accountId}/d1/database/${config.databaseId}/export`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${config.token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(EXPORT_TIMEOUT_MS),
    },
  )
  const text = await response.text()

  if (!response.ok) {
    throw new Error(
      `the D1 export API answered ${response.status}: ${text.slice(0, ERROR_BODY_EXCERPT)}`,
    )
  }

  return parseJson(text)
}

const exportDump = async (config: ExportConfig): Promise<{ url: string; polls: number }> => {
  let poll = readPoll(await callExport(config, { output_format: 'polling' }))

  for (let attempt = 1; attempt <= POLL_LIMIT; attempt += 1) {
    if (poll.failure !== undefined) {
      throw new Error(`the D1 export failed: ${poll.failure}`)
    }

    if (poll.signedUrl !== undefined) {
      return { url: poll.signedUrl, polls: attempt }
    }

    if (poll.bookmark === undefined) {
      throw new Error('the D1 export API returned neither a bookmark nor a download URL')
    }

    await sleep(POLL_INTERVAL_MS)

    poll = readPoll(
      await callExport(config, { output_format: 'polling', current_bookmark: poll.bookmark }),
    )
  }

  throw new Error(
    `the D1 export did not finish within ${(POLL_LIMIT * POLL_INTERVAL_MS) / MS_PER_SECOND}s of polling`,
  )
}

const stampOf = (at: Date): string =>
  `${at.toISOString().slice(0, ISO_SECONDS).replaceAll('-', '').replaceAll(':', '')}Z`

const keyFor = (at: Date): string => `${BACKUP_PREFIX}portfolio-db-${stampOf(at)}.sql`

const declaredLength = (response: Response): number | null => {
  const header = response.headers.get('content-length')

  if (header === null) {
    return null
  }

  const parsed = Number(header)

  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null
}

const storeDump = async (
  bucket: R2Bucket,
  url: string,
  key: string,
  takenAt: Date,
): Promise<number> => {
  const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) })

  if (!response.ok) {
    throw new Error(`the signed export URL answered ${response.status}`)
  }

  if (response.body === null) {
    throw new Error('the signed export URL answered with an empty body')
  }

  const declared = declaredLength(response)

  const stored = await bucket.put(key, response.body, {
    httpMetadata: { contentType: BACKUP_CONTENT_TYPE },
    customMetadata: { takenAt: takenAt.toISOString() },
  })

  if (stored === null) {
    throw new Error(`R2 refused to store ${key}`)
  }

  if (stored.size === 0) {
    await bucket.delete(key)

    throw new Error(`the export stored as zero bytes — ${key} was deleted rather than kept`)
  }

  if (declared !== null && stored.size !== declared) {
    await bucket.delete(key)

    throw new Error(
      `the export stored ${stored.size} bytes against the ${declared} it declared — ` +
        `${key} was deleted rather than kept as a truncated dump`,
    )
  }

  if (declared === null) {
    log('warn', 'the signed export URL declared no length, so the dump size went unverified', {
      key,
      bytes: stored.size,
    })
  }

  return stored.size
}

const backupDatabase = async (env: Env): Promise<BackupSummary> => {
  const takenAt = new Date()
  const config: ExportConfig = {
    accountId: requireSecret(env.CF_ACCOUNT_ID, 'CF_ACCOUNT_ID'),
    token: requireSecret(env.CF_API_TOKEN, 'CF_API_TOKEN'),
    databaseId: requireVar(env.D1_DATABASE_ID, 'D1_DATABASE_ID'),
  }
  const key = keyFor(takenAt)
  const { url, polls } = await exportDump(config)
  const bytes = await storeDump(env.BACKUPS, url, key, takenAt)
  const retention = await pruneBackups(env.BACKUPS, BACKUP_PREFIX, takenAt)
  const erasureLedger = await pruneErasureLedger(env.ERASURE_LEDGER, retention.oldestKept, takenAt)

  return {
    key,
    bytes,
    polls,
    takenAt: takenAt.toISOString(),
    durationMs: Date.now() - takenAt.getTime(),
    retention,
    erasureLedger,
  }
}

const listBackups = async (bucket: R2Bucket): Promise<readonly BackupListing[]> =>
  [...(await listStored(bucket, BACKUP_PREFIX))]
    .sort((left, right) => right.uploaded.getTime() - left.uploaded.getTime())
    .map((stored) => ({
      key: stored.key,
      bytes: stored.size,
      uploaded: stored.uploaded.toISOString(),
    }))

export type { BackupListing, BackupSummary }
export { BACKUP_PREFIX, backupDatabase, keyFor, listBackups }
