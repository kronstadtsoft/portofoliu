import { RESEARCH_STATUS_LABELS, RESEARCH_STATUSES } from '@portfolio/shared'
import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { View } from 'react-native'
import { useDraft } from '@/hooks/useDraft'
import { useInvalidateLedger, useResearchDetailQuery } from '@/hooks/useLedger'
import { fill, useI18n } from '@/i18n'
import { deviceDecimalMark } from '@/lib/decimalMark'
import {
  type DraftProblems,
  formattedProse,
  NEW_RESEARCH_DRAFT,
  researchDraftOf,
  researchSave,
  type ScenarioDraft,
} from '@/lib/drafts'
import { useSession } from '@/lib/session'
import { ChipWrap, CurrencyChips, DecimalField, EditorScreen, useWrite } from '@/ui/forms'
import { Button, Card, Chip, Field, Kicker } from '@/ui/primitives'
import { space } from '@/ui/theme'

export default function ResearchFormScreen() {
  const { t } = useI18n()
  const { api } = useSession()
  const invalidate = useInvalidateLedger()
  const params = useLocalSearchParams<{ id?: string }>()
  const editId = params.id ?? ''
  const mark = deviceDecimalMark()

  const detailQuery = useResearchDetailQuery(editId)
  const existing = editId ? (detailQuery.data ?? null) : null
  const { draft, opened, update } = useDraft(
    NEW_RESEARCH_DRAFT,
    existing === null
      ? null
      : { draft: researchDraftOf(existing, mark), updatedAt: existing.updatedAt },
  )
  const [problems, setProblems] = useState<DraftProblems>({})
  const { busy, error, setError, run, confirm } = useWrite()
  const formatted = formattedProse(existing)
  const problem = (field: string) => {
    const found = problems[field]
    return found === undefined ? null : t.common.problems[found]
  }

  function updateScenario(index: number, patch: Partial<ScenarioDraft>) {
    update({
      scenarios: draft.scenarios.map((row, at) => (at === index ? { ...row, ...patch } : row)),
    })
  }

  function handleSave() {
    const save = researchSave(draft, opened?.draft ?? null, mark, new Date())
    setProblems(save.ok ? {} : save.problems)
    if (!save.ok) {
      setError(t.common.fixFields)
      return
    }
    void run(async () => {
      if (editId === '') {
        await api.createResearch(save.body)
      } else if (Object.keys(save.body).length > 0) {
        await api.updateResearch(editId, save.body, opened?.updatedAt)
      }
      await invalidate()
      router.back()
    })
  }

  return (
    <EditorScreen
      title={editId ? t.research.editNote : t.research.newNote}
      error={error}
      busy={busy}
      ready={editId === '' || opened !== null}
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
                fill(t.common.deleteNamed, { name: existing.company }),
                async () => {
                  await api.deleteResearch(editId)
                  await invalidate()
                  router.replace('/(tabs)/research')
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
        placeholder="ASML Holding"
      />
      <Field
        label={t.research.ticker}
        value={draft.ticker}
        onChangeText={(ticker) => update({ ticker })}
        autoCapitalize="characters"
        placeholder="ASML"
      />
      <Field
        label={t.research.quoteSymbol}
        value={draft.quoteSymbol}
        onChangeText={(quoteSymbol) => update({ quoteSymbol })}
        autoCapitalize="characters"
        autoCorrect={false}
        placeholder="ASML.AS"
      />

      <View style={{ gap: 8 }}>
        <Kicker>{t.research.status}</Kicker>
        <ChipWrap>
          {RESEARCH_STATUSES.map((status) => (
            <Chip
              key={status}
              label={RESEARCH_STATUS_LABELS[status]}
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
      {(['thesis', 'bullCase', 'bearCase'] as const).map((field) => (
        <Field
          key={field}
          label={t.research[field]}
          value={draft[field]}
          onChangeText={(text) => update({ [field]: text })}
          multiline={true}
          {...(formatted.includes(field)
            ? { editable: false, hint: t.research.formattedProse }
            : {})}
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
          onChange={(currency) => update({ currency, zoneCurrency: currency })}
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
              label={`${row.name}: ${t.research.scenarioValue} (${draft.currency})`}
              value={row.value}
              onChangeText={(value) => updateScenario(index, { value })}
              error={problem(`scenarios.${index}.value`)}
            />
            <DecimalField
              label={`${row.name}: ${t.research.scenarioProbability}`}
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
