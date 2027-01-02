import { isIncome, isTrade, TRANSACTION_TYPES } from '@portfolio/shared'
import { useLocalSearchParams } from 'expo-router'
import { useMemo, useState } from 'react'
import { Text, View } from 'react-native'
import { useDraft } from '@/hooks/useDraft'
import { useHoldingTransactionsQuery } from '@/hooks/useLedger'
import { useI18n } from '@/i18n'
import { LABELS } from '@/i18n/labels'
import { deviceDecimalMark } from '@/lib/decimalMark'
import {
  dividendDraft,
  newTransactionDraft,
  transactionDraftOf,
  transactionSave,
} from '@/lib/drafts'
import { errorText } from '@/lib/errors'
import { localDay } from '@/lib/format'
import { useHideAmounts } from '@/lib/privacy'
import { useSession } from '@/lib/session'
import { useDividendFacts } from '@/screens/DividendsCard'
import {
  ChipWrap,
  CurrencyChips,
  DecimalField,
  EditorScreen,
  useRequestId,
  useWrite,
} from '@/ui/forms'
import { perRecord } from '@/ui/perRecord'
import { Button, Chip, Field, Kicker, Note, Notice } from '@/ui/primitives'
import { MAX_FONT_SCALE, useColors } from '@/ui/theme'

export default perRecord(TransactionFormScreen)

function TransactionFormScreen() {
  const c = useColors()
  const { t, locale } = useI18n()
  const { api } = useSession()
  const params = useLocalSearchParams<{ holding?: string; id?: string; dividend?: string }>()
  const holding = Number(params.holding ?? 0)
  const editId = params.id ? Number(params.id) : null
  const mark = deviceDecimalMark()
  const {
    data,
    isFetching,
    isError,
    error: unread,
  } = useHoldingTransactionsQuery(holding, editId ?? undefined)
  const existing =
    editId === null ? null : (data?.entries.find((entry) => entry.id === editId) ?? null)

  const stored = useMemo(
    () =>
      existing === null
        ? null
        : { draft: transactionDraftOf(existing, mark), updatedAt: existing.updatedAt },
    [existing, mark],
  )
  const listed = data?.dividends?.find(({ day }) => day === params.dividend)
  // Kept once found, so that a list read again cannot change the currency under a typed amount.
  const [found, setFound] = useState(listed)
  if (found === undefined && listed !== undefined) {
    setFound(listed)
  }
  const dividend = found ?? listed
  // An older read, shown until the new one arrives, may not know the dividend yet.
  const isRead = data !== undefined && !isFetching && !isError
  const isGone = params.dividend !== undefined && isRead && listed === undefined
  const hidden = useHideAmounts()
  const facts = useDividendFacts()
  const { draft, opened, held, update, read } = useDraft(
    {
      ...newTransactionDraft(data?.today ?? localDay(new Date()), data?.currency ?? 'EUR'),
      ...(params.dividend === undefined ? {} : dividendDraft(dividend, mark, hidden)),
    },
    stored,
    (sent, from) => transactionSave(sent, from, mark),
  )
  const { busy, error, guard, problem, save, confirm, leave } = useWrite(draft, held)
  const requestId = useRequestId()
  const trade = isTrade(draft.type)
  const holdingNote = draft.included
    ? t.transactions.includedNote
    : `${t.transactions.changesNote}${data?.byHand ? ` ${t.transactions.byHandNote}` : ''}`

  function handleSave() {
    save(read(), async (body) => {
      if (editId === null) {
        await api.createTransaction({ ...body, holding, requestId })
      } else if (Object.keys(body).length > 0) {
        await api.updateTransaction(editId, body, opened?.updatedAt)
      }
      leave()
    })
  }

  return (
    <EditorScreen
      title={editId === null ? t.transactions.record : t.transactions.edit}
      error={error ?? (data === undefined && isError ? errorText(unread, t) : null)}
      busy={busy}
      guard={guard}
      ready={editId === null ? data !== undefined : opened !== null}
      onSave={handleSave}
      actions={
        editId !== null && existing ? (
          <Button
            label={t.common.delete}
            variant="danger"
            disabled={busy}
            onPress={() =>
              confirm(t.transactions.deleteTitle, t.transactions.deleteConfirm, async () => {
                await api.deleteTransaction(editId)
                leave()
              })
            }
          />
        ) : null
      }
    >
      {isGone ? <Notice tone="warn">{t.dividends.gone}</Notice> : null}
      {dividend === undefined ? null : <Note>{`${facts(dividend)} ${t.dividends.received}`}</Note>}
      <View style={{ gap: 8 }}>
        <Kicker>{t.transactions.type}</Kicker>
        <ChipWrap>
          {TRANSACTION_TYPES.map((type) => (
            <Chip
              key={type}
              label={LABELS[locale].transactionType[type]}
              selected={draft.type === type}
              onPress={() => update({ type })}
            />
          ))}
        </ChipWrap>
      </View>

      <Field
        label={t.transactions.date}
        value={draft.date}
        onChangeText={(date) => update({ date })}
        error={problem('date')}
        placeholder="2026-12-20"
        autoCapitalize="none"
        autoCorrect={false}
      />

      {trade ? (
        <DecimalField
          label={t.transactions.quantity}
          value={draft.quantity}
          onChangeText={(quantity) => update({ quantity })}
          error={problem('quantity')}
        />
      ) : null}

      <DecimalField
        label={t.transactions.amount}
        total={true}
        hint={t.transactions.amountHint[draft.type]}
        value={draft.amount}
        onChangeText={(amount) => update({ amount })}
        error={problem('amount')}
      />
      <CurrencyChips value={draft.currency} onChange={(currency) => update({ currency })} />
      {isIncome(draft.type) ? (
        <DecimalField
          label={t.transactions.tax}
          total={true}
          hint={t.transactions.taxHint}
          value={draft.taxWithheld}
          onChangeText={(taxWithheld) => update({ taxWithheld })}
          error={problem('taxWithheld')}
        />
      ) : null}

      {editId === null && trade ? (
        <View style={{ gap: 8 }}>
          <Kicker>{t.transactions.holding}</Kicker>
          <ChipWrap>
            <Chip
              label={t.transactions.changes}
              selected={!draft.included}
              onPress={() => update({ included: false })}
            />
            <Chip
              label={t.transactions.included}
              selected={draft.included}
              onPress={() => update({ included: true })}
            />
          </ChipWrap>
        </View>
      ) : null}
      {editId === null && !trade ? null : (
        <Text
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={{ fontSize: 13, lineHeight: 18, color: c.inkSoft }}
        >
          {editId === null ? holdingNote : t.transactions.editNote}
        </Text>
      )}

      <Field
        label={t.holdings.notes}
        value={draft.notes}
        onChangeText={(notes) => update({ notes })}
        multiline={true}
        placeholder={t.common.optionalNotes}
      />
    </EditorScreen>
  )
}
