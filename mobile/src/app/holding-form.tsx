import { HOLDING_KINDS, hasExposure, isLiabilityKind } from '@portfolio/shared'
import { router, useLocalSearchParams } from 'expo-router'
import { useMemo } from 'react'
import { Text, View } from 'react-native'
import { useDraft } from '@/hooks/useDraft'
import { useHoldingsQuery } from '@/hooks/useLedger'
import { fill, useI18n } from '@/i18n'
import { LABELS } from '@/i18n/labels'
import { deviceDecimalMark } from '@/lib/decimalMark'
import { holdingDraftOf, holdingSave, newHoldingDraft, valuationOf } from '@/lib/drafts'
import { useSession } from '@/lib/session'
import { InstrumentFinder } from '@/screens/InstrumentFinder'
import {
  ChipRow,
  ChipWrap,
  CurrencyChips,
  DecimalField,
  EditorScreen,
  useRequestId,
  useWrite,
} from '@/ui/forms'
import { perRecord } from '@/ui/perRecord'
import { Button, Chip, Field, Kicker } from '@/ui/primitives'
import { MAX_FONT_SCALE, useColors } from '@/ui/theme'

export default perRecord(HoldingFormScreen)

function HoldingFormScreen() {
  const c = useColors()
  const { t, locale } = useI18n()
  const { api } = useSession()
  const params = useLocalSearchParams<{ id?: string; account?: string }>()
  const editId = params.id ? Number(params.id) : null
  const mark = deviceDecimalMark()

  const holdingsQuery = useHoldingsQuery('account')
  const existing =
    editId === null ? null : (holdingsQuery.data?.holdings.find((h) => h.id === editId) ?? null)
  const accounts = holdingsQuery.data?.accounts ?? []
  const baseCurrency = holdingsQuery.data?.baseCurrency ?? 'EUR'

  const stored = useMemo(
    () =>
      existing === null
        ? null
        : { draft: holdingDraftOf(existing, baseCurrency, mark), updatedAt: existing.updatedAt },
    [existing, baseCurrency, mark],
  )
  const { draft, opened, held, update, read } = useDraft(
    {
      ...newHoldingDraft(baseCurrency),
      ...(params.account ? { accountId: Number(params.account) } : {}),
    },
    stored,
    (sent, from) => holdingSave(sent, from, mark, new Date()),
  )
  const { busy, error, guard, problem, run, save, confirm, leave, orKeepEditing } = useWrite(
    draft,
    held,
  )
  const requestId = useRequestId()

  const liability = isLiabilityKind(draft.kind)
  const valuation = valuationOf(draft)

  function handleSave() {
    save(read(), async (body) => {
      if (editId === null) {
        await api.createHolding({ ...body, requestId })
      } else if (Object.keys(body).length > 0) {
        await api.updateHolding(editId, body, opened?.updatedAt)
      }
      leave()
    })
  }

  return (
    <EditorScreen
      title={editId === null ? t.holdings.newHolding : t.holdings.editHolding}
      error={error}
      busy={busy}
      guard={guard}
      ready={
        editId === null
          ? holdingsQuery.data !== undefined || holdingsQuery.isError
          : opened !== null
      }
      onSave={handleSave}
      actions={
        editId !== null && existing ? (
          <>
            {isLiabilityKind(existing.kind) ? null : (
              <Button
                label={t.transactions.title}
                variant="quiet"
                disabled={busy}
                onPress={() => router.push(`/holding-transactions?id=${editId}`)}
              />
            )}
            {hasExposure(existing.kind) ? (
              <Button
                label={t.exposure.title}
                variant="quiet"
                disabled={busy}
                onPress={() => router.push(`/exposure-form?id=${editId}`)}
              />
            ) : null}
            <Button
              label={t.alerts.title}
              variant="quiet"
              disabled={busy}
              onPress={() => router.push(`/holding-alerts?id=${editId}`)}
            />
            <Button
              label={existing.closedAt ? t.holdings.reopenHolding : t.holdings.closeHolding}
              variant="quiet"
              disabled={busy}
              onPress={orKeepEditing(() => {
                const setClosed = async (closedAt: string | null) => {
                  await api.updateHolding(editId, { closedAt }, existing.updatedAt)
                  leave()
                }
                if (existing.closedAt) {
                  void run(() => setClosed(null))
                } else {
                  confirm(
                    t.holdings.closeHolding,
                    t.holdings.closeConfirm,
                    () => setClosed(new Date().toISOString()),
                    t.holdings.closeHolding,
                  )
                }
              })}
            />
            <Button
              label={t.common.delete}
              variant="danger"
              disabled={busy}
              onPress={() =>
                confirm(
                  t.common.delete,
                  fill(t.common.deleteHolding, { name: existing.name }),
                  async () => {
                    await api.deleteHolding(editId)
                    leave()
                  },
                )
              }
            />
          </>
        ) : null
      }
    >
      {editId === null ? (
        <>
          <Button
            label={t.holdingsImport.open}
            variant="quiet"
            disabled={busy}
            onPress={() => router.replace('/holdings-import')}
          />
          <InstrumentFinder
            onPick={({ name, kind, symbol }) =>
              update({ name, kind, symbol, valuation: 'price-feed' })
            }
          />
        </>
      ) : null}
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
              label={LABELS[locale].holdingKind[kind]}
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
            placeholder={fill(t.common.example, { value: 'VWRA.L' })}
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
            total={true}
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
            total={true}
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
