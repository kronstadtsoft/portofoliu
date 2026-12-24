import type { ValuationIssue } from '@portfolio/shared'
import { LABELS, labelOf } from '@/i18n/labels'
import type { Messages } from '@/i18n/messages'
import { formatIsoDay, ISSUE_LABELS, type LocaleCode } from './format'
import type { AccountItem, HoldingGroupView, HoldingRowView } from './types'

/**
 * The groups under names in the member's language. The server words them in English, and an answer
 * cached before it sent the raw values keeps that wording. A row stays findable by either name of
 * its kind.
 */
export function inLanguage(
  groups: readonly HoldingGroupView[],
  accounts: readonly AccountItem[],
  t: Messages,
  locale: LocaleCode,
): readonly HoldingGroupView[] {
  const labels = LABELS[locale]
  const byKey = new Map(accounts.map((account) => [`account:${account.id}`, account]))
  return groups.map((group) => {
    const account = byKey.get(group.key)
    const [, kind = ''] = group.key.split('kind:')
    return {
      ...group,
      title:
        group.key === 'account:direct'
          ? t.common.heldDirectly
          : labelOf(labels.holdingKind, kind) || group.title,
      meta:
        account === undefined
          ? group.meta
          : [
              account.institution,
              account.type === null ? null : labelOf(labels.accountType, account.type),
              account.archived ? t.common.archived : null,
            ].filter((part) => part !== null),
      rows: group.rows.map((row) =>
        row.kind === undefined
          ? row
          : { ...row, about: `${row.about ?? ''} ${labels.holdingKind[row.kind]}` },
      ),
    }
  })
}

/** What keeps a holding from a value, or makes its value doubtful. */
export function rowFlags(row: HoldingRowView, t: Messages, locale: LocaleCode): readonly string[] {
  if (row.issues === undefined) {
    return row.flags
  }
  const issues = row.issues.map((issue: ValuationIssue) => ISSUE_LABELS[locale][issue] ?? issue)
  return row.value === null && issues.length > 0 ? [t.common.unvalued, ...issues] : issues
}

export const closedDay = (row: HoldingRowView, locale: LocaleCode): string =>
  row.closedAt ? formatIsoDay(row.closedAt, locale) : (row.closedOn ?? '')
