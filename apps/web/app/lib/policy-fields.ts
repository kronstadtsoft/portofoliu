import {
  isPlainLexical,
  POLICY_STATUSES,
  type PolicyStatus,
  textFromLexical,
} from '@portfolio/shared'
import { t } from '../i18n/text'
import { asNumber, asRecord, asText } from './cms-json'
import { formatStamp } from './formats'

export interface PolicyDoc {
  readonly id: number
  readonly title: string
  readonly status: PolicyStatus
  readonly body: unknown
  readonly updatedAt: string | null
  readonly ownerId: number | null
}

export interface PolicyVersion {
  readonly id: number
  readonly savedAt: string | null
  readonly title: string
  readonly status: PolicyStatus
  readonly body: unknown
}

/** Newest first, as the versions are read. Two saves in one minute share a timestamp, so each
 * label leads with its place in the kept history. */
export function versionLabels(
  versions: readonly PolicyVersion[],
  timeZone: string,
): readonly { readonly value: string; readonly label: string }[] {
  return versions.map((version, index) => {
    const stamp = formatStamp(version.savedAt, timeZone) ?? t('Undated')
    return {
      value: String(version.id),
      label: `${versions.length - index}. ${stamp} · ${version.title}`,
    }
  })
}

export function asPolicyStatus(value: unknown): PolicyStatus {
  return POLICY_STATUSES.includes(value as PolicyStatus) ? (value as PolicyStatus) : 'draft'
}

export function toPolicy(record: Record<string, unknown> | null): PolicyDoc | null {
  const id = asNumber(record?.['id'])
  if (record === null || id === null) {
    return null
  }
  const owner = record['owner']
  return {
    id,
    title: asText(record['title']) ?? t('Policy {id}', { id }),
    status: asPolicyStatus(record['status']),
    body: record['body'] ?? null,
    updatedAt: asText(record['updatedAt']),
    ownerId: asNumber(owner) ?? asNumber(asRecord(owner)?.['id']),
  }
}

export function toVersion(record: Record<string, unknown>, parentId: number): PolicyVersion | null {
  const id = asNumber(record['id'])
  const parent = asNumber(record['parent']) ?? asNumber(asRecord(record['parent'])?.['id'])
  const version = asRecord(record['version'])
  if (id === null || version === null || parent !== parentId) {
    return null
  }
  return {
    id,
    savedAt: asText(record['updatedAt']) ?? asText(version['updatedAt']),
    title: asText(version['title']) ?? t('Policy {parentId}', { parentId }),
    status: asPolicyStatus(version['status']),
    body: version['body'] ?? null,
  }
}

export interface PolicyEditable {
  readonly editable: boolean
  readonly text: string
}

export function editableBody(body: unknown): PolicyEditable {
  const editable = isPlainLexical(body)
  return { editable, text: editable ? textFromLexical(body) : '' }
}

export function currentOf(policies: readonly PolicyDoc[]): PolicyDoc | null {
  return policies.find((policy) => policy.status === 'current') ?? null
}

export function othersOf(
  policies: readonly PolicyDoc[],
  current: PolicyDoc | null,
): readonly PolicyDoc[] {
  return policies.filter((policy) => policy.id !== current?.id)
}
