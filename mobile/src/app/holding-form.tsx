import { HOLDING_KIND_LABELS, HOLDING_KINDS, isLiabilityKind } from '@portfolio/shared'
import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Text, View } from 'react-native'
import { useDraft } from '@/hooks/useDraft'
import { useHoldingsQuery, useInvalidateLedger } from '@/hooks/useLedger'
import { fill, useI18n } from '@/i18n'
import { deviceDecimalMark } from '@/lib/decimalMark'
import {
  type DraftProblems,
  holdingDraftOf,
  holdingSave,
  newHoldingDraft,
  valuationOf,
} from '@/lib/drafts'
import { useSession } from '@/lib/session'
import { ChipRow, ChipWrap, CurrencyChips, DecimalField, EditorScreen, useWrite } from '@/ui/forms'
import { Button, Chip, Field, Kicker } from '@/ui/primitives'
import { MAX_FONT_SCALE, useColors } from '@/ui/theme'

export default function HoldingFormScreen() {
  const c = useColors()
  const { t } = useI18n()
  const { api } = useSession()
  const invalidate = useInvalidateLedger()
  const params = useLocalSearchParams<{ id?: string }>()
  const editId = params.id ? Number(params.id) : null
  const mark = deviceDecimalMark()

  const holdingsQuery = useHoldingsQuery('account')
  const existing =
    editId === null ? null : (holdingsQuery.data?.holdings.find((h) => h.id === editId) ?? null)
  const accounts = holdingsQuery.data?.accounts ?? []
  const baseCurrency = holdingsQuery.data?.baseCurrency ?? 'EUR'

  const { draft, opened, update } = useDraft(
    newHoldingDraft(baseCurrency),
    existing === null
      ? null
      : {
          draft: holdingDraftOf(existing, baseCurrency, mark),
          updatedAt: existing.updatedAt,
        },
  )
  const [problems, setProblems] = useState<DraftProblems>({})
  const { busy, error, setError, run, confirm } = useWrite()

  const liability = isLiabilityKind(draft.kind)
  const valuation = valuationOf(draft)
  const problem = (field: string) => {
    const found = problems[field]
    return found === undefined ? null : t.common.problems[found]
  }

  async function leave() {
    await invalidate()
    router.back()
  }

  function handleSave() {
    const save = holdingSave(draft, opened?.draft ?? null, mark, new Date())
    setProblems(save.ok ? {} : save.problems)
    if (!save.ok) {
      setError(t.common.fixFields)
      return
    }
    void run(async () => {
      if (editId === null) {
        await api.createHolding(save.body)
      } else if (Object.keys(save.body).length > 0) {
        await api.updateHolding(editId, save.body, opened?.updatedAt)
      }
      await leave()
    })
  }

  return (
    <EditorScreen
      title={editId === null ? t.holdings.newHolding : t.holdings.editHolding}
      error={error}
      busy={busy}
      ready={editId === null || opened !== null}
      onSave={handleSave}
      actions={
        editId !== null && existing ? (
          <>
            <Button
              label={existing.closedAt ? t.holdings.reopenHolding : t.holdings.closeHolding}
              variant="quiet"
              disabled={busy}
              onPress={() =>
                void run(async () => {
                  const closedAt = existing.closedAt ? null : new Date().toISOString()
                  await api.updateHolding(editId, { closedAt }, existing.updatedAt)
                  await leave()
                })
              }
            />
            <Button
              label={t.common.delete}
              variant="danger"
              disabled={busy}
              onPress={() =>
                confirm(
                  t.common.delete,
                  fill(t.common.deleteNamed, { name: existing.name }),
                  async () => {
                    await api.deleteHolding(editId)
                    await leave()
                  },
                )
              }
            />
          </>
        ) : null
      }
    >
      <Field
        label={t.holdings.name}
        value={draft.name}
        onChangeText={(name) => update({ name })}
        error={problem('name')}
        placeholder="VWCE ETF"
      />

      <View style={{ gap: 8 }}>
        <Kicker>{t.holdings.kind}</Kicker>
        <ChipWrap>
          {HOLDING_KINDS.map((kind) => (
            <Chip
              key={kind}
              label={HOLDING_KIND_LABELS[kind]}
              selected={draft.kind === kind}
              onPress={() =>
                update({
                  kind,
                  ...(kind === 'liability' || kind === 'cash' || kind === 'real-estate'
                    ? { valuation: 'manual' }
                    : {}),
                })
              }
            />
          ))}
        </ChipWrap>
        {liability ? (
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 12, color: c.inkSoft }}>
            {t.holdings.liabilityHint}
          </Text>
        ) : null}
      </View>

      <View style={{ gap: 8 }}>
        <Kicker>{t.holdings.account}</Kicker>
        <ChipRow>
          <Chip
            label={t.common.heldDirectly}
            selected={draft.accountId === null}
            onPress={() => update({ accountId: null })}
          />
          {accounts
            .filter((account) => !account.archived || account.id === draft.accountId)
            .map((account) => (
              <Chip
                key={account.id}
                label={account.archived ? `${account.name} (${t.common.archived})` : account.name}
                selected={draft.accountId === account.id}
                onPress={() => update({ accountId: account.id })}
              />
            ))}
        </ChipRow>
      </View>

      {liability ? null : (
        <View style={{ gap: 8 }}>
          <Kicker>{t.holdings.valuation}</Kicker>
          <ChipWrap>
            <Chip
              label={t.holdings.priceFeed}
              selected={draft.valuation === 'price-feed'}
              onPress={() => update({ valuation: 'price-feed' })}
            />
            <Chip
              label={t.holdings.manual}
              selected={draft.valuation === 'manual'}
              onPress={() => update({ valuation: 'manual' })}
            />
          </ChipWrap>
        </View>
      )}

      {valuation === 'price-feed' ? (
        <>
          <Field
            label={t.holdings.symbol}
            hint={t.holdings.symbolHint}
            value={draft.symbol}
            onChangeText={(symbol) => update({ symbol })}
            error={problem('symbol')}
            autoCapitalize="characters"
            autoCorrect={false}
            placeholder="VWRA.L"
          />
          <DecimalField
            label={t.holdings.quantity}
            value={draft.quantity}
            onChangeText={(quantity) => update({ quantity })}
            error={problem('quantity')}
          />
          <DecimalField
            label={t.holdings.unitMultiplier}
            value={draft.unitMultiplier}
            onChangeText={(unitMultiplier) => update({ unitMultiplier })}
            error={problem('unitMultiplier')}
          />
        </>
      ) : (
        <>
          <DecimalField
            label={t.holdings.manualAmount}
            value={draft.manualAmount}
            onChangeText={(manualAmount) => update({ manualAmount })}
            error={problem('manualAmount')}
          />
          <View style={{ gap: 8 }}>
            <Kicker>{t.holdings.currency}</Kicker>
            <CurrencyChips
              value={draft.manualCurrency}
              onChange={(manualCurrency) => update({ manualCurrency })}
            />
          </View>
        </>
      )}

      {liability ? null : (
        <>
          <DecimalField
            label={t.holdings.costAmount}
            value={draft.costAmount}
            onChangeText={(costAmount) => update({ costAmount })}
            error={problem('costAmount')}
            placeholder={t.common.optional}
          />
          {draft.costAmount.trim() === '' ? null : (
            <CurrencyChips
              value={draft.costCurrency}
              onChange={(costCurrency) => update({ costCurrency })}
            />
          )}
        </>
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
