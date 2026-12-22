import {
  CURRENCY_CODES,
  type CurrencyCode,
  lexicalFromText,
  RESEARCH_STATUS_LABELS,
  RESEARCH_STATUSES,
  type ResearchStatus,
  textFromLexical,
} from '@portfolio/shared'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { Alert, ScrollView, StyleSheet, View } from 'react-native'
import { useInvalidateLedger, useResearchDetailQuery } from '@/hooks/useLedger'
import { useI18n } from '@/i18n'
import { ApiError } from '@/lib/api'
import { parseDecimalInput } from '@/lib/format'
import { closeKeyboard } from '@/lib/keyboard'
import { useSession } from '@/lib/session'
import { Button, Card, Chip, Field, Kicker, Notice, ScreenScroll } from '@/ui/primitives'
import { space } from '@/ui/theme'

interface ScenarioDraft {
  name: string
  value: string
  prob: string
}

const DEFAULT_SCENARIOS: ScenarioDraft[] = [
  { name: 'Bear', value: '', prob: '25' },
  { name: 'Base', value: '', prob: '50' },
  { name: 'Bull', value: '', prob: '25' },
]

export default function ResearchFormScreen() {
  const { t } = useI18n()
  const { api } = useSession()
  const invalidate = useInvalidateLedger()
  const params = useLocalSearchParams<{ id?: string }>()
  const editId = params.id ?? ''

  const detailQuery = useResearchDetailQuery(editId)
  const existing = editId ? (detailQuery.data ?? null) : null

  const [company, setCompany] = useState('')
  const [ticker, setTicker] = useState('')
  const [quoteSymbol, setQuoteSymbol] = useState('')
  const [status, setStatus] = useState<ResearchStatus>('watchlist')
  const [description, setDescription] = useState('')
  const [thesis, setThesis] = useState('')
  const [bullCase, setBullCase] = useState('')
  const [bearCase, setBearCase] = useState('')
  const [valuePerShare, setValuePerShare] = useState('')
  const [currency, setCurrency] = useState<CurrencyCode>('EUR')
  const [revisionReason, setRevisionReason] = useState('')
  const [buyZoneLow, setBuyZoneLow] = useState('')
  const [buyZoneHigh, setBuyZoneHigh] = useState('')
  const [scenarios, setScenarios] = useState<ScenarioDraft[]>(DEFAULT_SCENARIOS)
  const [seeded, setSeeded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (seeded || !existing) {
      return
    }
    setCompany(existing.company)
    setTicker(existing.ticker ?? '')
    setQuoteSymbol(existing.quoteSymbol ?? '')
    setStatus(existing.status)
    setDescription(existing.description ?? '')
    setThesis(textFromLexical(existing.thesis))
    setBullCase(textFromLexical(existing.bullCase))
    setBearCase(textFromLexical(existing.bearCase))
    setValuePerShare(
      existing.valuation.valuePerShare === null ? '' : String(existing.valuation.valuePerShare),
    )
    if (
      existing.valuation.currency &&
      CURRENCY_CODES.includes(existing.valuation.currency as CurrencyCode)
    ) {
      setCurrency(existing.valuation.currency as CurrencyCode)
    }
    setBuyZoneLow(
      existing.buyZone?.low !== null && existing.buyZone?.low !== undefined
        ? String(existing.buyZone.low)
        : '',
    )
    setBuyZoneHigh(
      existing.buyZone?.high !== null && existing.buyZone?.high !== undefined
        ? String(existing.buyZone.high)
        : '',
    )
    if (existing.scenarios.rows.length > 0) {
      setScenarios(
        existing.scenarios.rows.map((r) => ({
          name: r.name,
          value: r.valuePerShare === null ? '' : String(r.valuePerShare),
          prob: r.probabilityPct === null ? '' : String(r.probabilityPct),
        })),
      )
    }
    setSeeded(true)
  }, [seeded, existing])

  function updateScenario(index: number, patch: Partial<ScenarioDraft>) {
    setScenarios((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  }

  async function handleSave() {
    setError(null)
    if (!company.trim()) {
      setError('Give the research note a company name.')
      return
    }
    const vps = parseDecimalInput(valuePerShare)
    const low = parseDecimalInput(buyZoneLow)
    const high = parseDecimalInput(buyZoneHigh)
    const cleanScenarios = scenarios
      .map((s) => ({
        name: s.name.trim(),
        valuePerShare: parseDecimalInput(s.value),
        probabilityPct: parseDecimalInput(s.prob),
      }))
      .filter((s) => s.name !== '' && s.valuePerShare !== null)

    const payload: Record<string, unknown> = {
      company: company.trim(),
      ticker: ticker.trim() || null,
      quoteSymbol: quoteSymbol.trim().toUpperCase() || null,
      status,
      description: description.trim() || null,
      thesis: thesis.trim() ? lexicalFromText(thesis) : null,
      bullCase: bullCase.trim() ? lexicalFromText(bullCase) : null,
      bearCase: bearCase.trim() ? lexicalFromText(bearCase) : null,
      revisionReason: revisionReason.trim() || null,
      intrinsicValue:
        vps === null
          ? { valuePerShare: null, currency: null, asOf: null }
          : { valuePerShare: vps, currency, asOf: new Date().toISOString() },
      buyZone:
        low !== null || high !== null
          ? { low, high, currency }
          : { low: null, high: null, currency: null },
      scenarios: cleanScenarios,
    }

    setSaving(true)
    await closeKeyboard()
    try {
      if (editId) {
        await api.updateResearch(editId, payload, existing?.updatedAt)
      } else {
        await api.createResearch(payload)
      }
      await invalidate()
      router.back()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.common.offlineError)
    } finally {
      setSaving(false)
    }
  }

  function confirmDelete() {
    if (!editId) {
      return
    }
    Alert.alert(t.common.delete, `Delete research note "${company}"?`, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.common.delete,
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setSaving(true)
            await closeKeyboard()
            try {
              await api.deleteResearch(editId)
              await invalidate()
              router.replace('/(tabs)/research')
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
      <Stack.Screen options={{ title: editId ? t.research.editNote : t.research.newNote }} />
      <ScreenScroll keyboardAware={true}>
        {error ? <Notice tone="alert">{error}</Notice> : null}

        <Field
          label={t.research.company}
          value={company}
          onChangeText={setCompany}
          placeholder="ASML Holding"
        />
        <Field
          label={t.research.ticker}
          value={ticker}
          onChangeText={setTicker}
          autoCapitalize="characters"
          placeholder="ASML"
        />
        <Field
          label={t.research.quoteSymbol}
          value={quoteSymbol}
          onChangeText={setQuoteSymbol}
          autoCapitalize="characters"
          autoCorrect={false}
          placeholder="ASML.AS"
        />

        <View style={{ gap: 8 }}>
          <Kicker>{t.research.status}</Kicker>
          <View style={styles.chipWrap}>
            {RESEARCH_STATUSES.map((st) => (
              <Chip
                key={st}
                label={RESEARCH_STATUS_LABELS[st]}
                selected={status === st}
                onPress={() => setStatus(st)}
              />
            ))}
          </View>
        </View>

        <Field
          label={t.research.description}
          value={description}
          onChangeText={setDescription}
          multiline={true}
        />
        <Field label={t.research.thesis} value={thesis} onChangeText={setThesis} multiline={true} />
        <Field
          label={t.research.bullCase}
          value={bullCase}
          onChangeText={setBullCase}
          multiline={true}
        />
        <Field
          label={t.research.bearCase}
          value={bearCase}
          onChangeText={setBearCase}
          multiline={true}
        />

        <Card style={{ gap: space.md }}>
          <Kicker>{t.research.intrinsicValue}</Kicker>
          <Field
            label={t.research.valuePerShare}
            value={valuePerShare}
            onChangeText={setValuePerShare}
            keyboardType="decimal-pad"
            placeholder="0.00"
          />
          <ScrollView
            horizontal={true}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
          >
            {CURRENCY_CODES.map((code) => (
              <Chip
                key={code}
                label={code}
                selected={currency === code}
                onPress={() => setCurrency(code)}
              />
            ))}
          </ScrollView>
          <Field
            label={t.research.buyZoneLow}
            value={buyZoneLow}
            onChangeText={setBuyZoneLow}
            keyboardType="decimal-pad"
            placeholder="Optional"
          />
          <Field
            label={t.research.buyZoneHigh}
            value={buyZoneHigh}
            onChangeText={setBuyZoneHigh}
            keyboardType="decimal-pad"
            placeholder="Optional"
          />
          {editId ? (
            <Field
              label={t.research.revisionReason}
              value={revisionReason}
              onChangeText={setRevisionReason}
              placeholder="Why did your valuation move?"
            />
          ) : null}
        </Card>

        <Card style={{ gap: space.md }}>
          <Kicker>{t.research.scenarios}</Kicker>
          {scenarios.map((sc, idx) => (
            <View key={sc.name || idx} style={{ gap: space.sm }}>
              <Field
                label={`${sc.name || `Scenario ${idx + 1}`} — Value (${currency})`}
                value={sc.value}
                onChangeText={(val) => updateScenario(idx, { value: val })}
                keyboardType="decimal-pad"
                placeholder="0.00"
              />
              <Field
                label={`${sc.name || `Scenario ${idx + 1}`} — Probability (%)`}
                value={sc.prob}
                onChangeText={(prob) => updateScenario(idx, { prob })}
                keyboardType="decimal-pad"
                placeholder="25"
              />
            </View>
          ))}
        </Card>

        <Button
          label={saving ? t.common.saving : t.common.save}
          busy={saving}
          onPress={() => void handleSave()}
        />

        {editId ? (
          <Button
            label={t.common.delete}
            variant="danger"
            disabled={saving}
            onPress={confirmDelete}
          />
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
