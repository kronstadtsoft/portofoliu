import { EVENT_TYPE_LABELS, EVENT_TYPES, type EventType } from '@portfolio/shared'
import { useQuery } from '@tanstack/react-query'
import { router, useLocalSearchParams } from 'expo-router'
import { View } from 'react-native'
import { useDraft } from '@/hooks/useDraft'
import { useCalendarQuery, useInvalidateLedger } from '@/hooks/useLedger'
import { fill, useI18n } from '@/i18n'
import { changedFields, type DraftProblems, type SaveBody } from '@/lib/drafts'
import { useSession } from '@/lib/session'
import { ChipRow, ChipWrap, EditorScreen, useWrite } from '@/ui/forms'
import { Button, Chip, Field, Kicker } from '@/ui/primitives'

interface EventDraft {
  readonly title: string
  readonly date: string
  readonly type: EventType
  /** `holding:1`, `research:2`, or empty for an event about neither. */
  readonly subject: string
  readonly notes: string
}

interface StoredEvent {
  readonly title: string
  readonly date: string | null
  readonly type: string
  readonly holdingId: number | null
  readonly researchId: number | null
  readonly notes: string | null
}

function draftOf(event: StoredEvent, today: string): EventDraft {
  const { holdingId, researchId } = event
  return {
    title: event.title,
    date: event.date ?? today,
    type: EVENT_TYPES.find((type) => type === event.type) ?? 'checkpoint',
    subject:
      holdingId === null
        ? researchId === null
          ? ''
          : `research:${researchId}`
        : `holding:${holdingId}`,
    notes: event.notes ?? '',
  }
}

const idAfter = (subject: string, prefix: string): number | null =>
  subject.startsWith(prefix) ? Number(subject.slice(prefix.length)) : null

const bodyOf = (draft: EventDraft): Record<string, unknown> => ({
  title: draft.title.trim(),
  date: `${draft.date.trim()}T00:00:00.000Z`,
  type: draft.type,
  holding: idAfter(draft.subject, 'holding:'),
  research: idAfter(draft.subject, 'research:'),
  notes: draft.notes.trim() || null,
})

const isDay = (text: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text))

export default function EventFormScreen() {
  const { t } = useI18n()
  const { api, session } = useSession()
  const invalidate = useInvalidateLedger()
  const params = useLocalSearchParams<{ id?: string; date?: string }>()
  const editId = params.id ? Number(params.id) : null
  const today = params.date ?? new Date().toISOString().slice(0, 10)

  const calQuery = useCalendarQuery()
  const subjects = [
    ...(calQuery.data?.subjects.holdings ?? []),
    ...(calQuery.data?.subjects.research ?? []),
  ]
  const eventQuery = useQuery({
    queryKey: ['event', session?.user.id, editId],
    enabled: session !== null && editId !== null && Number.isFinite(editId),
    queryFn: () => api.getEvent(editId as number),
  })
  const existing = editId === null ? null : (eventQuery.data ?? null)
  const { draft, opened, update } = useDraft<EventDraft>(
    { title: '', date: today, type: 'checkpoint', subject: '', notes: '' },
    existing === null ? null : { draft: draftOf(existing, today), updatedAt: null },
  )
  const { busy, error, problem, save, confirm } = useWrite()

  // The record is saved by now, so the editor closes without waiting for the screens behind it.
  function leave() {
    void invalidate()
    router.back()
  }

  function handleSave() {
    const problems: DraftProblems = {
      ...(draft.title.trim() === '' ? { title: 'required' } : {}),
      ...(isDay(draft.date.trim()) ? {} : { date: 'date' }),
    }
    const read: SaveBody =
      Object.keys(problems).length > 0
        ? { ok: false, problems }
        : { ok: true, body: changedFields(bodyOf(draft), opened && bodyOf(opened.draft)) }
    save(read, async (body) => {
      if (editId === null) {
        await api.createEvent(body)
      } else if (Object.keys(body).length > 0) {
        await api.updateEvent(editId, body)
      }
      leave()
    })
  }

  return (
    <EditorScreen
      title={editId === null ? t.calendar.newEvent : t.calendar.editEvent}
      error={error}
      busy={busy}
      ready={editId === null || opened !== null}
      onSave={handleSave}
      actions={
        editId !== null && existing ? (
          <Button
            label={t.common.delete}
            variant="danger"
            disabled={busy}
            onPress={() =>
              confirm(
                t.common.delete,
                fill(t.common.deleteNamed, { name: existing.title }),
                async () => {
                  await api.deleteEvent(editId)
                  leave()
                },
              )
            }
          />
        ) : null
      }
    >
      <Field
        label={t.calendar.eventTitle}
        value={draft.title}
        onChangeText={(title) => update({ title })}
        error={problem('title')}
        placeholder="Q4 earnings release"
      />
      <Field
        label={t.calendar.date}
        value={draft.date}
        onChangeText={(date) => update({ date })}
        error={problem('date')}
        placeholder="2026-12-20"
        autoCapitalize="none"
        autoCorrect={false}
      />

      <View style={{ gap: 8 }}>
        <Kicker>{t.calendar.type}</Kicker>
        <ChipWrap>
          {EVENT_TYPES.map((type) => (
            <Chip
              key={type}
              label={EVENT_TYPE_LABELS[type]}
              selected={draft.type === type}
              onPress={() => update({ type })}
            />
          ))}
        </ChipWrap>
      </View>

      <View style={{ gap: 8 }}>
        <Kicker>{t.calendar.subject}</Kicker>
        <ChipRow>
          <Chip
            label={t.common.none}
            selected={draft.subject === ''}
            onPress={() => update({ subject: '' })}
          />
          {subjects.map((option) => (
            <Chip
              key={option.value}
              label={option.label}
              selected={draft.subject === option.value}
              onPress={() => update({ subject: option.value })}
            />
          ))}
        </ChipRow>
      </View>

      <Field
        label={t.calendar.notes}
        value={draft.notes}
        onChangeText={(notes) => update({ notes })}
        multiline={true}
        placeholder={t.common.optionalNotes}
      />
    </EditorScreen>
  )
}
