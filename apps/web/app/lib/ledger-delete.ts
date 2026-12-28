import { counted, t } from '../i18n/text'
import type { Dependents } from './ledger-delete.server'

/**
 * The confirmation a holding or note delete shows: everything that goes, then what stays. The
 * CMS hook deletes exactly these, so the sentence and the act cannot drift apart unnoticed.
 */
export function deleteDisclosure(dependents: Dependents): readonly string[] {
  const going = [
    dependents.alerts === 0 ? null : counted(dependents.alerts, 'price alert', 'price alerts'),
    dependents.events === 0
      ? null
      : counted(
          dependents.events,
          'calendar entry that belongs to it alone',
          'calendar entries that belong to it alone',
        ),
    dependents.transactions === 0
      ? null
      : counted(dependents.transactions, 'transaction', 'transactions'),
    dependents.files === 0
      ? null
      : counted(dependents.files, 'uploaded document', 'uploaded documents'),
  ].filter((line) => line !== null)
  const also = going.length === 0 ? [] : [t('Also deleted: {value}.', { value: going.join(', ') })]
  return [
    t('This deletes it and its saved history for good. There is no undo.'),
    ...also,
    t('Net worth already recorded for past days stays as it was.'),
  ]
}
