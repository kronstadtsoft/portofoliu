import {
  asFiniteNumber,
  asNonEmptyString,
  asRecord,
  describeError,
  parseJson,
} from '@portfolio/shared'
import type { BackupSummary } from './backup'
import { log } from './log'
import { requireSecret, requireVar } from './secrets'

const STATE_KEY = 'state/backup-alerts.json'

const FROM_NAME = 'Portofoliu ops'

const SUBJECT_PREFIX = '[portofoliu]'

const HOUR_MS = 60 * 60 * 1000

const REPEAT_HOURS = 12

const REPEAT_MS = REPEAT_HOURS * HOUR_MS

const TAIL = 'wrangler tail --name portfolio-backup'

interface AlertRecord {
  readonly firstSeenAt: string
  readonly lastNotifiedAt: string | null
  readonly occurrences: number
}

const readRecord = async (bucket: R2Bucket): Promise<AlertRecord | null> => {
  const object = await bucket.get(STATE_KEY)

  if (object === null) {
    return null
  }

  const record = asRecord(parseJson(await object.text()))
  const firstSeenAt = asNonEmptyString(record?.['firstSeenAt'])

  if (firstSeenAt === undefined) {
    return null
  }

  return {
    firstSeenAt,
    lastNotifiedAt: asNonEmptyString(record?.['lastNotifiedAt']) ?? null,
    occurrences: asFiniteNumber(record?.['occurrences']) ?? 1,
  }
}

const writeRecord = async (bucket: R2Bucket, record: AlertRecord | null): Promise<void> => {
  if (record === null) {
    await bucket.delete(STATE_KEY)

    return
  }

  await bucket.put(STATE_KEY, JSON.stringify(record), {
    httpMetadata: { contentType: 'application/json' },
  })
}

const sendAlertMail = async (
  env: Env,
  subject: string,
  lines: readonly string[],
): Promise<void> => {
  const to = requireSecret(env.ALERT_TO, 'ALERT_TO')
  const from = requireVar(env.ALERT_FROM, 'ALERT_FROM')

  await env.EMAIL.send({
    to,
    from: { email: from, name: FROM_NAME },
    subject: `${SUBJECT_PREFIX} ${subject}`,
    text: `${lines.join('\n')}\n`,
  })
}

const guarded = async (what: string, deliver: () => Promise<void>): Promise<void> => {
  try {
    await deliver()
  } catch (error) {
    log('error', 'the alert could not be delivered', { what, error: describeError(error) })
  }
}

const shouldNotify = (previous: AlertRecord | null, now: Date): boolean => {
  if (previous === null || previous.lastNotifiedAt === null) {
    return true
  }

  return now.getTime() - Date.parse(previous.lastNotifiedAt) >= REPEAT_MS
}

const reportBackupFailure = (env: Env, message: string): Promise<void> =>
  guarded('backup-failed', async () => {
    const now = new Date()
    const previous = await readRecord(env.BACKUPS)
    const next: AlertRecord =
      previous === null
        ? {
            firstSeenAt: now.toISOString(),
            lastNotifiedAt: null,
            occurrences: 1,
          }
        : {
            ...previous,
            occurrences: previous.occurrences + 1,
          }

    await writeRecord(env.BACKUPS, next)

    if (!shouldNotify(previous, now)) {
      log('info', 'alert withheld', { kind: 'backup-failed', occurrences: next.occurrences })

      return
    }

    await sendAlertMail(env, 'the nightly D1 backup failed', [
      'The nightly D1 export to R2 failed. No new off-site copy was taken.',
      '',
      `error: ${message}`,
      '',
      'D1 Time Travel still covers the last 30 days at minute granularity, so this is',
      'not yet a data-loss situation — but it is the only thing standing between you',
      'and one, so fix it before the window matters.',
      '',
      'Where to look:',
      `  ${TAIL}`,
      '  docs/operations.md#backups-and-restore',
      '',
      `first seen ${next.firstSeenAt} — ${next.occurrences} occurrence(s) since.`,
      `While this lasts you will hear about it at most every ${REPEAT_HOURS}h.`,
      'A run that clears it sends one recovery notice and then silence.',
    ])
    await writeRecord(env.BACKUPS, { ...next, lastNotifiedAt: now.toISOString() })
    log('info', 'alert sent', { kind: 'backup-failed' })
  })

const reportBackupSuccess = (env: Env, summary: BackupSummary): Promise<void> =>
  guarded('backup-failed', async () => {
    const previous = await readRecord(env.BACKUPS)

    if (previous === null) {
      return
    }

    await writeRecord(env.BACKUPS, null)

    if (previous.lastNotifiedAt === null) {
      return
    }

    await sendAlertMail(env, 'recovered — backup-failed', [
      `The D1 backup succeeded again: ${summary.key} (${summary.bytes} bytes).`,
      '',
      `The condition was first seen ${previous.firstSeenAt}.`,
    ])
    log('info', 'recovery sent', { kind: 'backup-failed' })
  })

export { reportBackupFailure, reportBackupSuccess, STATE_KEY }
