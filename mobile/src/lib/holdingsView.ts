import { LABELS, labelOf } from '@/i18n/labels'
import type { Messages } from '@/i18n/messages'
import { formatIsoDay, formatStamp, ISSUE_LABELS, type LocaleCode } from './format'
import type { AccountItem, DashboardData, HoldingGroupView, HoldingRowView } from './types'

/** What the line under the name of an account says. */
export const aboutAccount = (
  { institution, type, archived }: AccountItem,
  t: Messages,
  locale: LocaleCode,
): readonly string[] =>
  [
    institution,
    type === null ? null : labelOf(LABELS[locale].accountType, type),
    archived ? t.common.archived : null,
  ].filter((part) => part !== null)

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
      meta: account === undefined ? group.meta : aboutAccount(account, t, locale),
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
  // The badge beside these already says that the value is old, and since when.
  const issues = row.issues
    .filter((issue) => row.staleSince === null || !issue.startsWith('stale-'))
    .map((issue) => labelOf(ISSUE_LABELS[locale], issue))
  return row.value === null && issues.length > 0 ? [t.common.unvalued, ...issues] : issues
}

export const closedDay = (row: HoldingRowView, locale: LocaleCode): string =>
  row.closedAt ? formatIsoDay(row.closedAt, locale) : (row.closedOn ?? '')

/** The line under the day's move: what it compares with, or why there is none. */
export function dayNote(data: DashboardData, t: Messages, locale: LocaleCode): string {
  if (data.dayChangeGap) {
    return t.dashboard.noMove[data.dayChangeGap]
  }
  if (!data.dayChangeSince) {
    return data.dayChangeNote
  }
  if (data.dayChangePct === null) {
    return t.dashboard.noMove.zero
  }
  const day = formatStamp(data.dayChangeSince, data.timeZone, locale)
  return t.dashboard.comparedWith.replace('{day}', day)
}
