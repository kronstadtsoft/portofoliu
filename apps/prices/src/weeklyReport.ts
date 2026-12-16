import { describeError, MS_PER_DAY } from '@portfolio/shared'
import { readBook } from './alerts'
import { createCmsClient } from './cms'
import { beat } from './heartbeat'
import { log } from './log'
import { buildWeeklyReport, type WeeklyReport } from './report'
import { listStored } from './retention'
import type { RunTrigger } from './run'
import { requireSecret } from './secrets'
import { isoDateOf } from './time'

const REPORT_PREFIX = 'reports/weekly/'

const WINDOW_DAYS = 7

interface StoredReport {
  readonly key: string
  readonly report: WeeklyReport
}

const writeWeeklyReport = async (env: Env, now: Date): Promise<StoredReport> => {
  const apiKey = requireSecret(env.AGENT_API_KEY, 'AGENT_API_KEY')
  const from = new Date(now.getTime() - WINDOW_DAYS * MS_PER_DAY).toISOString()
  const to = now.toISOString()
  const [failures, alerts] = await Promise.all([
    createCmsClient(env.CMS, apiKey).listFetchFailuresSince(from),
    readBook(env.BACKUPS),
  ])
  const report = buildWeeklyReport(failures, alerts, { from, to }, now)
  const key = `${REPORT_PREFIX}${isoDateOf(to)}.json`

  await env.BACKUPS.put(key, JSON.stringify(report), {
    httpMetadata: { contentType: 'application/json' },
  })

  return { key, report }
}

const runWeeklyReport = async (env: Env, trigger: RunTrigger): Promise<WeeklyReport> => {
  try {
    const { key, report } = await writeWeeklyReport(env, new Date())

    log('info', 'weekly report stored', { trigger, key, failedRows: report.failedRows })
    await beat(env, 'report')

    return report
  } catch (error) {
    log('error', 'weekly report failed', { trigger, error: describeError(error) })

    throw error
  }
}

const readLatestReport = async (bucket: R2Bucket): Promise<string | null> => {
  const latest = (await listStored(bucket, REPORT_PREFIX))
    .map((stored) => stored.key)
    .sort()
    .at(-1)
  const object = latest === undefined ? null : await bucket.get(latest)

  return object === null ? null : object.text()
}

export type { StoredReport }
export { readLatestReport, runWeeklyReport, writeWeeklyReport }
