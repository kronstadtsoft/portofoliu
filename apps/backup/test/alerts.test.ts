import { describe, expect, it } from 'vitest'
import { reportBackupFailure, reportBackupSuccess, STATE_KEY } from '../src/alerts'
import type { BackupSummary } from '../src/backup'
import { createFakeBucket, createFakeMailer, type FakeMailer } from './fakes/bindings'

const SAMPLE_SUMMARY: BackupSummary = {
  key: 'd1/portfolio-db/portfolio-db-20260801T031200Z.sql',
  bytes: 12_345,
  polls: 2,
  takenAt: '2026-08-01T03:12:00.000Z',
  durationMs: 420,
  retention: { kept: 1, deleted: [], oldestKept: new Date('2026-08-01T03:12:00.000Z') },
  erasureLedger: { kept: 0, deleted: [] },
}

const envWith = (bucket: R2Bucket, mailer: FakeMailer): { env: Env; mailer: FakeMailer } => ({
  env: {
    BACKUPS: bucket,
    EMAIL: mailer.binding,
    ALERT_FROM: 'alerts@example.invalid',
    ALERT_TO: 'owner@example.invalid',
  } as unknown as Env,
  mailer,
})

const refusingEnv = (bucket: R2Bucket): { env: Env; attempts: () => number } => {
  let tried = 0

  return {
    env: {
      BACKUPS: bucket,
      EMAIL: {
        send: () => {
          tried += 1

          return Promise.reject(new Error('email is not onboarded'))
        },
      },
      ALERT_FROM: 'alerts@example.invalid',
      ALERT_TO: 'owner@example.invalid',
    } as unknown as Env,
    attempts: () => tried,
  }
}

const stateIn = (objects: Map<string, { body: string }>): Record<string, unknown> | null => {
  const raw = objects.get(STATE_KEY)?.body

  return raw === undefined ? null : (JSON.parse(raw) as Record<string, unknown>)
}

describe('backup alerts', () => {
  it('mails on the first failed backup and suppresses repeats inside the repeat window', async () => {
    const { bucket, objects } = createFakeBucket()
    const { env, mailer } = envWith(bucket, createFakeMailer())

    await reportBackupFailure(env, 'the export API answered 403')
    await reportBackupFailure(env, 'the export API answered 403')

    expect(mailer.sent).toHaveLength(1)
    expect(mailer.sent[0]?.subject).toContain('backup')
    expect(stateIn(objects)?.['occurrences']).toBe(2)
    expect(stateIn(objects)?.['lastNotifiedAt']).not.toBeNull()
  })

  it('sends one recovery notice once a backup succeeds again, then clears state', async () => {
    const { bucket, objects } = createFakeBucket()
    const { env, mailer } = envWith(bucket, createFakeMailer())

    await reportBackupFailure(env, 'the export API answered 403')
    await reportBackupSuccess(env, SAMPLE_SUMMARY)
    await reportBackupSuccess(env, SAMPLE_SUMMARY)

    expect(mailer.sent).toHaveLength(2)
    expect(mailer.sent[1]?.subject).toContain('recovered')
    expect(stateIn(objects)).toBeNull()
  })

  it('does not stamp a delivery or throw when mail delivery fails or ALERT_TO is missing', async () => {
    const { bucket, objects } = createFakeBucket()
    const { env, attempts } = refusingEnv(bucket)

    await expect(reportBackupFailure(env, 'the export API answered 403')).resolves.toBeUndefined()
    await expect(reportBackupFailure(env, 'the export API answered 403')).resolves.toBeUndefined()

    expect(attempts()).toBe(2)
    expect(stateIn(objects)?.['occurrences']).toBe(2)
    expect(stateIn(objects)?.['lastNotifiedAt']).toBeNull()

    const without = { ...env, ALERT_TO: undefined } as unknown as Env

    await expect(
      reportBackupFailure(without, 'the export API answered 403'),
    ).resolves.toBeUndefined()
  })
})
