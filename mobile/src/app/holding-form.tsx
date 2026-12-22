import {
  CURRENCY_CODES,
  type CurrencyCode,
  HOLDING_KIND_LABELS,
  HOLDING_KINDS,
  type HoldingKind,
  isLiabilityKind,
  type ValuationSource,
} from '@portfolio/shared'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useHoldingsQuery, useInvalidateLedger } from '@/hooks/useLedger'
import { useI18n } from '@/i18n'
import { ApiError } from '@/lib/api'
import { parseDecimalInput } from '@/lib/format'
import { closeKeyboard } from '@/lib/keyboard'
import { useSession } from '@/lib/session'
import { Button, Chip, Field, Kicker, Notice, ScreenScroll } from '@/ui/primitives'
import { MAX_FONT_SCALE, space, useColors } from '@/ui/theme'

export default function HoldingFormScreen() {
  const c = useColors()
  const { t } = useI18n()
  const { api } = useSession()
  const invalidate = useInvalidateLedger()
  const params = useLocalSearchParams<{ id?: string }>()
  const editId = params.id ? Number(params.id) : null

  const holdingsQuery = useHoldingsQuery('account')
  const existing =
    editId === null ? null : (holdingsQuery.data?.holdings.find((h) => h.id === editId) ?? null)
  const accounts = holdingsQuery.data?.accounts ?? []
  const defaultCurrency: CurrencyCode = holdingsQuery.data?.baseCurrency ?? 'EUR'

  const [name, setName] = useState('')
  const [kind, setKind] = useState<HoldingKind>('stock')
  const [accountId, setAccountId] = useState<number | null>(null)
  const [valuation, setValuation] = useState<ValuationSource>('price-feed')
  const [symbol, setSymbol] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [unitMultiplier, setUnitMultiplier] = useState('1')
  const [manualAmount, setManualAmount] = useState('')
  const [manualCurrency, setManualCurrency] = useState<CurrencyCode>(defaultCurrency)
  const [costAmount, setCostAmount] = useState('')
  const [costCurrency, setCostCurrency] = useState<CurrencyCode>(defaultCurrency)
  const [notes, setNotes] = useState('')
  const [seeded, setSeeded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (seeded || editId === null || !existing) {
      return
    }
    setName(existing.name)
    setKind(existing.kind)
    setAccountId(existing.accountId)
    setValuation(existing.valuation)
    setSymbol(existing.symbol ?? '')
    setQuantity(String(existing.quantity))
    setUnitMultiplier(String(existing.unitMultiplier ?? 1))
    setManualAmount(existing.manualValue ? String(existing.manualValue.amount) : '')
    setManualCurrency(existing.manualValue?.currency ?? defaultCurrency)
    setCostAmount(existing.costBasis ? String(existing.costBasis.amount) : '')
    setCostCurrency(existing.costBasis?.currency ?? defaultCurrency)
    setNotes(existing.notes ?? '')
    setSeeded(true)
  }, [seeded, editId, existing, defaultCurrency])

  const liability = isLiabilityKind(kind)
  const effectiveValuation: ValuationSource = liability ? 'manual' : valuation

  async function handleSave() {
    setError(null)
    if (!name.trim()) {
      setError('Give the holding a name.')
      return
    }
    const payload: Record<string, unknown> = {
      name: name.trim(),
      kind,
      account: accountId,
      valuation: effectiveValuation,
      notes: notes.trim() || null,
    }
    if (effectiveValuation === 'price-feed') {
      const qty = parseDecimalInput(quantity)
      const mult = parseDecimalInput(unitMultiplier)
      if (!symbol.trim()) {
        setError('Enter a price-feed symbol (e.g. VWRA.L or AAPL).')
        return
      }
      if (qty === null || qty < 0) {
        setError('Enter a valid non-negative quantity.')
        return
      }
      payload['symbol'] = symbol.trim().toUpperCase()
      payload['quantity'] = qty
      payload['unitMultiplier'] = mult && mult > 0 ? mult : 1
      payload['manualValue'] = { amount: null, currency: null, asOf: null }
    } else {
      const amt = parseDecimalInput(manualAmount)
      if (amt === null || amt < 0) {
        setError('Enter a valid non-negative value.')
        return
      }
      payload['symbol'] = null
      payload['quantity'] = 1
      payload['manualValue'] = {
        amount: amt,
        currency: manualCurrency,
        asOf: new Date().toISOString(),
      }
    }
    const cost = parseDecimalInput(costAmount)
    payload['costBasis'] =
      cost !== null && cost >= 0
        ? { amount: cost, currency: costCurrency, asOf: null }
        : { amount: null, currency: null, asOf: null }

    setSaving(true)
    await closeKeyboard()
    try {
      if (editId === null) {
        await api.createHolding(payload)
      } else {
        await api.updateHolding(editId, payload, existing?.updatedAt)
      }
      await invalidate()
      router.back()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.common.offlineError)
    } finally {
      setSaving(false)
    }
  }

  async function handleToggleClose() {
    if (editId === null || !existing) {
      return
    }
    setSaving(true)
    await closeKeyboard()
    try {
      await api.updateHolding(
        editId,
        { closedAt: existing.closedAt ? null : new Date().toISOString() },
        existing.updatedAt,
      )
      await invalidate()
      router.back()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.common.offlineError)
    } finally {
      setSaving(false)
    }
  }

  function confirmDelete() {
    if (editId === null) {
      return
    }
    Alert.alert(t.common.delete, `Delete "${name || 'this holding'}"?`, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.common.delete,
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setSaving(true)
            await closeKeyboard()
            try {
              await api.deleteHolding(editId)
              await invalidate()
              router.back()
            } catch (err) {
              setError(err instanceof ApiError ? err.message : t.common.offlineError)
            } finally {
              setSaving(false)
            }
          })()
        },
      },
    ])
  }

  return (
    <>
      <Stack.Screen
        options={{ title: editId === null ? t.holdings.newHolding : t.holdings.editHolding }}
      />
      <ScreenScroll keyboardAware={true}>
        {error ? <Notice tone="alert">{error}</Notice> : null}

        <Field label={t.holdings.name} value={name} onChangeText={setName} placeholder="VWCE ETF" />

        <View style={{ gap: 8 }}>
          <Kicker>{t.holdings.kind}</Kicker>
          <View style={styles.chipWrap}>
            {HOLDING_KINDS.map((k) => (
              <Chip
                key={k}
                label={HOLDING_KIND_LABELS[k]}
                selected={kind === k}
                onPress={() => {
                  setKind(k)
                  if (k === 'liability' || k === 'cash' || k === 'real-estate') {
                    setValuation('manual')
                  }
                }}
              />
            ))}
          </View>
          {liability ? (
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 12, color: c.inkSoft }}>
              {t.holdings.liabilityHint}
            </Text>
          ) : null}
        </View>

        <View style={{ gap: 8 }}>
          <Kicker>{t.holdings.account}</Kicker>
          <ScrollView
            horizontal={true}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
          >
            <Chip
              label={t.common.heldDirectly}
              selected={accountId === null}
              onPress={() => setAccountId(null)}
            />
            {accounts
              .filter((a) => !a.archived || a.id === accountId)
              .map((acc) => (
                <Chip
                  key={acc.id}
                  label={acc.archived ? `${acc.name} (${t.common.archived})` : acc.name}
                  selected={accountId === acc.id}
                  onPress={() => setAccountId(acc.id)}
                />
              ))}
          </ScrollView>
        </View>

        {liability ? null : (
          <View style={{ gap: 8 }}>
            <Kicker>{t.holdings.valuation}</Kicker>
            <View style={styles.chipWrap}>
              <Chip
                label={t.holdings.priceFeed}
                selected={valuation === 'price-feed'}
                onPress={() => setValuation('price-feed')}
              />
              <Chip
                label={t.holdings.manual}
                selected={valuation === 'manual'}
                onPress={() => setValuation('manual')}
              />
            </View>
          </View>
        )}

        {effectiveValuation === 'price-feed' ? (
          <>
            <Field
              label={t.holdings.symbol}
              hint={t.holdings.symbolHint}
              value={symbol}
              onChangeText={setSymbol}
              autoCapitalize="characters"
              autoCorrect={false}
              placeholder="VWRA.L"
            />
            <Field
              label={t.holdings.quantity}
              value={quantity}
              onChangeText={setQuantity}
              keyboardType="decimal-pad"
            />
            <Field
              label={t.holdings.unitMultiplier}
              value={unitMultiplier}
              onChangeText={setUnitMultiplier}
              keyboardType="decimal-pad"
            />
          </>
        ) : (
          <>
            <Field
              label={t.holdings.manualAmount}
              value={manualAmount}
              onChangeText={setManualAmount}
              keyboardType="decimal-pad"
              placeholder="0.00"
            />
            <View style={{ gap: 8 }}>
              <Kicker>{t.holdings.currency}</Kicker>
              <ScrollView
                horizontal={true}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
              >
                {CURRENCY_CODES.map((code) => (
                  <Chip
                    key={code}
                    label={code}
                    selected={manualCurrency === code}
                    onPress={() => setManualCurrency(code)}
                  />
                ))}
              </ScrollView>
            </View>
          </>
        )}

        {liability ? null : (
          <>
            <Field
              label={t.holdings.costAmount}
              value={costAmount}
              onChangeText={setCostAmount}
              keyboardType="decimal-pad"
              placeholder="Optional"
            />
            {costAmount.trim() === '' ? null : (
              <ScrollView
                horizontal={true}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chipRow}
              >
                {CURRENCY_CODES.map((code) => (
                  <Chip
                    key={code}
                    label={code}
                    selected={costCurrency === code}
                    onPress={() => setCostCurrency(code)}
                  />
                ))}
              </ScrollView>
            )}
          </>
        )}

        <Field
          label={t.holdings.notes}
          value={notes}
          onChangeText={setNotes}
          multiline={true}
          placeholder="Optional notes"
        />

        <Button
          label={saving ? t.common.saving : t.common.save}
          busy={saving}
          onPress={() => void handleSave()}
        />

        {editId !== null && existing ? (
          <View style={{ gap: space.sm, marginTop: space.sm }}>
            <Button
              label={existing.closedAt ? t.holdings.reopenHolding : t.holdings.closeHolding}
              variant="quiet"
              disabled={saving}
              onPress={() => void handleToggleClose()}
            />
            <Button
              label={t.common.delete}
              variant="danger"
              disabled={saving}
              onPress={confirmDelete}
            />
          </View>
        ) : null}
      </ScreenScroll>
    </>
  )
}

const styles = StyleSheet.create({
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chipRow: {
    gap: 8,
    paddingVertical: 2,
  },
})
