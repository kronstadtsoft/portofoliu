import { RESEARCH_STATUSES } from '@portfolio/shared'
import { useLocalSearchParams, useNavigation } from 'expo-router'
import { useMemo } from 'react'
import { View } from 'react-native'
import { useDraft } from '@/hooks/useDraft'
import { useResearchDetailQuery, useSettingsQuery } from '@/hooks/useLedger'
import { fill, useI18n } from '@/i18n'
import { LABELS } from '@/i18n/labels'
import { closeWithRecord } from '@/lib/closeScreen'
import { deviceDecimalMark } from '@/lib/decimalMark'
import {
  formattedProse,
  newResearchDraft,
  PROSE,
  researchDraftOf,
  researchSave,
  type ScenarioDraft,
} from '@/lib/drafts'
import { useSession } from '@/lib/session'
import {
  ChipWrap,
  CurrencyChips,
  DecimalField,
  EditorScreen,
  useRequestId,
  useWrite,
} from '@/ui/forms'
import { perRecord } from '@/ui/perRecord'
import { Button, Card, Chip, Field, Kicker } from '@/ui/primitives'
import { space } from '@/ui/theme'

export default perRecord(ResearchFormScreen)

function ResearchFormScreen() {
  const { t, locale } = useI18n()
  const { api } = useSession()
  const navigation = useNavigation()
  const params = useLocalSearchParams<{ id?: string }>()
  const editId = params.id ?? ''
  const mark = deviceDecimalMark()

  const detailQuery = useResearchDetailQuery(editId)
  const existing = editId ? (detailQuery.data ?? null) : null
  const stored = useMemo(
    () =>
      existing === null
        ? null
        : { draft: researchDraftOf(existing, mark), updatedAt: existing.updatedAt },
    [existing, mark],
  )
  const settings = useSettingsQuery()
  const baseCurrency = settings.data?.settings.baseCurrency
  const { draft, opened, held, update, read } = useDraft(
    newResearchDraft(baseCurrency ?? 'EUR'),
    stored,
    (sent, from) => researchSave(sent, from, mark, new Date()),
  )
  const { busy, error, guard, problem, save, confirm, leave } = useWrite(draft, held)
  const requestId = useRequestId()
  const formatted = useMemo(() => formattedProse(existing), [existing])

  function updateScenario(index: number, patch: Partial<ScenarioDraft>) {
    update({
      scenarios: draft.scenarios.map((row, at) => (at === index ? { ...row, ...patch } : row)),
    })
  }

  // The suggested three are stored under their English names, which the website shows too.
  function scenarioName(row: ScenarioDraft): string {
    return row.stored ? row.name : (t.research.suggestedScenarios[row.name] ?? row.name)
  }

  function handleSave() {
    save(read(), async (body) => {
      if (editId === '') {
        await api.createResearch({ ...body, requestId })
      } else if (Object.keys(body).length > 0) {
        await api.updateResearch(editId, body, opened?.updatedAt)
      }
      leave()
    })
  }

  const zoneWritten = draft.buyZoneLow.trim() !== '' || draft.buyZoneHigh.trim() !== ''

  return (
    <EditorScreen
      title={editId ? t.research.editNote : t.research.newNote}
      error={error}
      busy={busy}
      guard={guard}
      ready={editId === '' ? baseCurrency !== undefined || settings.isError : opened !== null}
      onSave={handleSave}
      actions={
        existing === null ? null : (
          <Button
            label={t.common.delete}
            variant="danger"
            disabled={busy}
            onPress={() =>
              confirm(
                t.common.delete,
                fill(t.common.deleteResearch, { name: existing.company }),
                async () => {
                  await api.deleteResearch(editId)
                  // The note under this editor is gone too.
                  leave(() => closeWithRecord(navigation.getState()?.index ?? 0))
                },
              )
            }
          />
        )
      }
    >
      <Field
        label={t.research.company}
        value={draft.company}
        onChangeText={(company) => update({ company })}
        error={problem('company')}
        placeholder={fill(t.common.example, { value: 'ASML Holding' })}
      />
      <Field
        label={t.research.ticker}
        value={draft.ticker}
        onChangeText={(ticker) => update({ ticker })}
        autoCapitalize="characters"
        placeholder={fill(t.common.example, { value: 'ASML' })}
      />
      <Field
        label={t.research.quoteSymbol}
        value={draft.quoteSymbol}
        onChangeText={(quoteSymbol) => update({ quoteSymbol })}
        autoCapitalize="characters"
        autoCorrect={false}
        placeholder={fill(t.common.example, { value: 'ASML.AS' })}
      />

      <View style={{ gap: 8 }}>
        <Kicker>{t.research.status}</Kicker>
        <ChipWrap>
          {RESEARCH_STATUSES.map((status) => (
            <Chip
              key={status}
              label={LABELS[locale].researchStatus[status]}
              selected={draft.status === status}
              onPress={() => update({ status })}
            />
          ))}
        </ChipWrap>
      </View>

      <Field
        label={t.research.description}
        value={draft.description}
        onChangeText={(description) => update({ description })}
        multiline={true}
      />
      {PROSE.map((field) => (
        <Field
          key={field}
          label={t.research[field]}
          value={draft[field]}
          onChangeText={(text) => update({ [field]: text })}
          multiline={true}
          {...(formatted.includes(field) && draft[field] === opened?.draft[field]
            ? { editable: false, hint: t.research.formattedProse }
            : { hint: t.research.signs })}
        />
      ))}

      <Card style={{ gap: space.md }}>
        <Kicker>{t.research.intrinsicValue}</Kicker>
        <DecimalField
          label={t.research.valuePerShare}
          value={draft.valuePerShare}
          onChangeText={(valuePerShare) => update({ valuePerShare })}
          error={problem('valuePerShare')}
        />
        <CurrencyChips
          value={draft.currency}
          onChange={(currency) =>
            // A buy zone that is written keeps the currency its prices were written in.
            update(zoneWritten ? { currency } : { currency, zoneCurrency: currency })
          }
        />
        <DecimalField
          label={`${t.research.buyZoneLow} (${draft.zoneCurrency})`}
          value={draft.buyZoneLow}
          onChangeText={(buyZoneLow) => update({ buyZoneLow })}
          error={problem('buyZoneLow')}
          placeholder={t.common.optional}
        />
        <DecimalField
          label={`${t.research.buyZoneHigh} (${draft.zoneCurrency})`}
          value={draft.buyZoneHigh}
          onChangeText={(buyZoneHigh) => update({ buyZoneHigh })}
          error={problem('buyZoneHigh')}
          placeholder={t.common.optional}
        />
        {zoneWritten ? (
          <CurrencyChips
            value={draft.zoneCurrency}
            onChange={(zoneCurrency) => update({ zoneCurrency })}
          />
        ) : null}
        {editId ? (
          <Field
            label={t.research.revisionReason}
            value={draft.revisionReason}
            onChangeText={(revisionReason) => update({ revisionReason })}
            placeholder={t.research.revisionPlaceholder}
          />
        ) : null}
      </Card>

      <Card style={{ gap: space.md }}>
        <Kicker>{t.research.scenarios}</Kicker>
        {draft.scenarios.map((row, index) => (
          <View key={row.key} style={{ gap: space.sm }}>
            <DecimalField
              label={`${scenarioName(row)}: ${t.research.scenarioValue} (${draft.currency})`}
              value={row.value}
              onChangeText={(value) => updateScenario(index, { value })}
              error={problem(`scenarios.${index}.value`)}
            />
            <DecimalField
              label={`${scenarioName(row)}: ${t.research.scenarioProbability}`}
              value={row.prob}
              onChangeText={(prob) => updateScenario(index, { prob })}
              error={problem(`scenarios.${index}.prob`)}
            />
          </View>
        ))}
      </Card>
    </EditorScreen>
  )
}
