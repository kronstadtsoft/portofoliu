import {
  ALERT_RULES,
  type AlertRule,
  asFiniteNumber,
  asNonEmptyString,
  asRecord,
  type CurrencyCode,
  DEFAULT_ALERT_COOLDOWN_HOURS,
  type PushDevice,
  readPushDevice,
} from '@portfolio/shared'
import { listByOwner, query, type Requester, readMarket } from './cmsQuery'
import { allDocs, type PriceDoc, relationId } from './cmsTypes'
import { log } from './log'

const EVENT_PRUNE_LIMIT = 500

interface AlertDoc {
  readonly id: number
  readonly research: number | null
  readonly holding: number | null
  readonly rule: AlertRule
  readonly threshold: number | null
  readonly currency: CurrencyCode | null
  readonly lastFiredAt: string | null
  readonly cooldownHours: number
}

interface AlertEventInput {
  readonly owner: number
  readonly alert: number
  readonly firedAt: string
  readonly message: string
  readonly price: number
  readonly currency: CurrencyCode
}

/** An event that no alert of the member made, such as a drift from the targets. */
interface DriftEventInput {
  readonly owner: number
  readonly firedAt: string
  readonly message: string
}

interface PushDeviceDoc extends PushDevice {
  readonly id: number
}

interface AlertsApi {
  readonly listActiveAlerts: (
    owners: readonly number[],
  ) => Promise<ReadonlyMap<number, readonly AlertDoc[]>>
  readonly listPreviousCloses: (
    symbols: readonly string[],
    before: string,
  ) => Promise<ReadonlyMap<string, PriceDoc>>
  readonly alertEventExists: (alert: number, firedAt: string) => Promise<boolean>
  readonly createAlertEvent: (input: AlertEventInput) => Promise<void>
  readonly createDriftEvent: (input: DriftEventInput) => Promise<void>
  /** What the member was told since a moment by events without an alert. */
  readonly listUnlinkedMessages: (owner: number, since: string) => Promise<readonly string[]>
  readonly markAlertFired: (id: number, firedAt: string) => Promise<void>
  readonly deleteAcknowledgedEvents: (owner: number, firedBefore: string) => Promise<number>
  readonly listPushDevices: (owner: number) => Promise<readonly PushDeviceDoc[]>
  readonly deletePushDevice: (id: number) => Promise<void>
}

const toAlert = (value: unknown): AlertDoc | null => {
  const record = asRecord(value)
  const id = record === undefined ? undefined : asFiniteNumber(record['id'])
  const rule = record === undefined ? undefined : asNonEmptyString(record['rule'])

  if (record === undefined || id === undefined || !ALERT_RULES.includes(rule as AlertRule)) {
    return null
  }

  return {
    id,
    research: relationId(record['research']) ?? null,
    holding: relationId(record['holding']) ?? null,
    rule: rule as AlertRule,
    threshold: asFiniteNumber(record['threshold']) ?? null,
    currency: (asNonEmptyString(record['currency']) as CurrencyCode | undefined) ?? null,
    lastFiredAt: asNonEmptyString(record['lastFiredAt']) ?? null,
    cooldownHours: asFiniteNumber(record['cooldownHours']) ?? DEFAULT_ALERT_COOLDOWN_HOURS,
  }
}

const toPushDevice = (value: unknown): PushDeviceDoc | null => {
  const id = asFiniteNumber(asRecord(value)?.['id'])
  const device = readPushDevice(value)

  return id === undefined || device === null ? null : { id, ...device }
}

const alertsApi = (request: Requester): AlertsApi => ({
  listActiveAlerts: (owners) =>
    listByOwner(request, 'alerts', { 'where[active][equals]': 'true' }, owners, toAlert),

  listPreviousCloses: async (symbols, before) => {
    const market = await readMarket(request, symbols, { before, rates: false })

    if (market.malformedSymbols.size > 0) {
      log('warn', 'previous-close lookup skipped malformed price rows', {
        symbols: [...market.malformedSymbols].sort(),
      })
    }

    return market.prices
  },

  alertEventExists: async (alert, firedAt) => {
    const payload = await request(
      'GET',
      `/api/alert-events?${query({
        'where[alert][equals]': String(alert),
        'where[firedAt][equals]': firedAt,
        depth: '0',
        limit: '1',
      })}`,
    )

    return allDocs(payload).length > 0
  },

  createAlertEvent: async (input) => {
    await request('POST', '/api/alert-events', input)
  },

  createDriftEvent: async (input) => {
    await request('POST', '/api/alert-events', input)
  },

  listUnlinkedMessages: async (owner, since) => {
    const events = await listByOwner(
      request,
      'alert-events',
      { 'where[alert][exists]': 'false', 'where[firedAt][greater_than_equal]': since },
      [owner],
      (value) => asNonEmptyString(asRecord(value)?.['message']) ?? null,
    )

    return events.get(owner) ?? []
  },

  markAlertFired: async (id, firedAt) => {
    await request('PATCH', `/api/alerts/${id}`, { lastFiredAt: firedAt })
  },

  deleteAcknowledgedEvents: async (owner, firedBefore) => {
    const payload = await request(
      'DELETE',
      `/api/alert-events?${query({
        'where[owner][equals]': String(owner),
        'where[acknowledgedAt][exists]': 'true',
        'where[firedAt][less_than]': firedBefore,
        depth: '0',
        limit: String(EVENT_PRUNE_LIMIT),
      })}`,
    )

    return allDocs(payload).length
  },

  listPushDevices: async (owner) => {
    const devices = await listByOwner(request, 'push-devices', {}, [owner], toPushDevice)

    return devices.get(owner) ?? []
  },

  deletePushDevice: async (id) => {
    await request('DELETE', `/api/push-devices/${id}`)
  },
})

export type { AlertDoc, AlertEventInput, AlertsApi, DriftEventInput, PushDeviceDoc }
export { alertsApi, toAlert }
