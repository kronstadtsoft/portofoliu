import {
  API_PLAN_LABELS,
  API_PLAN_LIMITS,
  type ApiKeyScope,
  type ApiPlan,
  connectionExpiryCutoff,
  DEFAULT_API_PLAN,
  isApiKeyScope,
  isExpiredConnection,
  MAX_API_KEY_LABEL,
  usageDayOf,
} from '@portfolio/shared'
import { phrase, said, t } from '../i18n/text'
import { asNumber, asRecord, asText, docsOf, query } from './cms-json'
import { formatNumber } from './formats'
import type { FieldErrors } from './payload-errors'
import { rawOf } from './settings-fields'

export const API_KEYS_LEDE = phrase(
  'A key lets a program or an assistant use your ledger without your password. Whatever it may do, it reaches your ledger and no other.',
)

export const MINTED_ONCE = phrase(
  'This is the only time the key is shown. Copy it now. Nobody can read it back later, not even the administrator.',
)

export const API_KEY_REMOVE_NOTE = phrase(
  'The key stops working at once. Anything that uses it is refused from then on.',
)

export const MCP_CONNECTION_TAG = phrase('Connected application')

export const MCP_CONNECTION_NOTE = phrase(
  'A key marked as a connected application was created when you approved a connection. Remove it and that application is disconnected at once. There is nothing else to disconnect.',
)

export const LAST_USED_NOTE = phrase(
  'Last use is recorded at most once every five minutes. A key used a moment ago may still say never used.',
)

export const API_KEY_LABEL_LABEL = phrase('What this key is for')

export const API_KEY_SCOPE_LABEL = phrase('What it may do')

export const UNRECOGNISED_SCOPE_LABEL = phrase(
  'Unknown scope. Remove this key if you do not know what it is for.',
)

const UNNAMED_KEY = phrase('Give the key a name, so you can tell it from the others later.')

const UNKNOWN_SCOPE = phrase('A key is read only, or read and write.')

export interface ApiKeyRow {
  readonly id: number
  readonly label: string
  readonly scope: ApiKeyScope | null
  readonly keyPrefix: string
  readonly lastUsedAt: string | null
  readonly createdAt: string | null
  readonly operationsToday: number
  readonly connection: boolean
}

export interface MintedKey {
  readonly key: string
  readonly label: string
  readonly scope: ApiKeyScope
}

interface ApiUsage {
  readonly byKey: ReadonlyMap<number, number>
  readonly total: number
}

export interface ApiKeySection {
  readonly keys: readonly ApiKeyRow[]
  readonly connected: boolean
  readonly operationsToday: number
  readonly plan: ApiPlan
}

const USAGE_PAGE_LIMIT = '50'

function asScope(value: unknown): ApiKeyScope | null {
  return isApiKeyScope(value) ? value : null
}

export function apiKeyUsageQuery(now: Date): string {
  const params = query({
    depth: '0',
    limit: USAGE_PAGE_LIMIT,
    'where[day][equals]': usageDayOf(now),
  })
  return `/api/api-key-usage?${params}`
}

function readApiKeyUsage(docs: readonly Record<string, unknown>[]): ApiUsage {
  const byKey = new Map<number, number>()
  let total = 0
  for (const doc of docs) {
    const operations = asNumber(doc['operations'])
    if (operations !== null) {
      total += operations
      const keyId = asNumber(doc['apiKey'])
      if (keyId !== null) {
        byKey.set(keyId, (byKey.get(keyId) ?? 0) + operations)
      }
    }
  }
  return { byKey, total }
}

export function readApiKeys(
  docs: readonly Record<string, unknown>[],
  usage: ReadonlyMap<number, number>,
  now: Date = new Date(),
): readonly ApiKeyRow[] {
  return docs.flatMap((doc) => {
    const id = asNumber(doc['id'])
    const keyPrefix = asText(doc['keyPrefix'])
    if (id === null || keyPrefix === null) {
      return []
    }
    const grantTxn = asText(doc['grantTxn'])
    const createdAt = asText(doc['createdAt'])
    if (isExpiredConnection({ grantTxn, createdAt }, now)) {
      return []
    }
    const label = asText(doc['label']) ?? keyPrefix
    return [
      {
        id,
        keyPrefix,
        label,
        connection: grantTxn !== null,
        scope: asScope(doc['scope']),
        lastUsedAt: asText(doc['lastUsedAt']),
        createdAt,
        operationsToday: usage.get(id) ?? 0,
      },
    ]
  })
}

export function connectionQuery(now: Date = new Date()): string {
  const params = query({
    depth: '0',
    limit: '1',
    'where[grantTxn][exists]': 'true',
    'where[createdAt][greater_than]': connectionExpiryCutoff(now),
  })
  return `/api/api-keys?${params}`
}

export function hasConnection(keyPage: unknown, now: Date = new Date()): boolean {
  return readApiKeys(docsOf(keyPage), new Map(), now).some((key) => key.connection)
}

export function apiKeySection(
  keyPage: unknown,
  usagePage: unknown,
  plan: ApiPlan | undefined,
  now: Date = new Date(),
): ApiKeySection {
  const usage = readApiKeyUsage(docsOf(usagePage))
  const keys = readApiKeys(docsOf(keyPage), usage.byKey, now)
  return {
    keys,
    connected: keys.some((key) => key.connection),
    operationsToday: usage.total,
    plan: plan ?? DEFAULT_API_PLAN,
  }
}

export function operationsNote(count: number): string {
  if (count === 0) {
    return t('No operations today')
  }
  return count === 1
    ? t('1 operation today')
    : t('{number} operations today', { number: formatNumber(count, 0) })
}

export function planNote(plan: ApiPlan, operationsToday: number): string {
  const limits = API_PLAN_LIMITS[plan]
  return t(
    '{plan} plan: {burst} requests a minute, {daily} operations a day. You have used {used} today. The count resets at midnight UTC. Plans are set by hand, so there is nothing to buy.',
    {
      plan: said(API_PLAN_LABELS[plan]),
      burst: formatNumber(limits.burstPerMinute, 0),
      daily: formatNumber(limits.operationsPerDay, 0),
      used: formatNumber(operationsToday, 0),
    },
  )
}

export function apiKeyProblem(form: FormData): FieldErrors {
  const label = rawOf(form, 'label').trim()
  if (label === '') {
    return { label: UNNAMED_KEY }
  }
  if (label.length > MAX_API_KEY_LABEL) {
    return { label: t('Use at most {most} characters.', { most: MAX_API_KEY_LABEL }) }
  }
  return asScope(rawOf(form, 'scope')) === null ? { scope: UNKNOWN_SCOPE } : {}
}

export function apiKeyBody(form: FormData): Record<string, unknown> {
  return { label: rawOf(form, 'label').trim(), scope: rawOf(form, 'scope') }
}

export function readMintedKey(body: unknown): MintedKey | null {
  const record = asRecord(body)
  const key = asText(record?.['key'])
  const doc = asRecord(record?.['doc'])
  const scope = asScope(doc?.['scope'])
  if (key === null || scope === null) {
    return null
  }
  return { key, scope, label: asText(doc?.['label']) ?? '' }
}
