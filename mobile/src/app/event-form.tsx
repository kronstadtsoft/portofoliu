import {
  dayIn,
  EVENT_REPEATS,
  EVENT_TYPES,
  type EventRepeat,
  type EventType,
} from '@portfolio/shared'
import { useQuery } from '@tanstack/react-query'
import { useLocalSearchParams } from 'expo-router'
import { View } from 'react-native'
import { useDraft } from '@/hooks/useDraft'
import { useCalendarQuery } from '@/hooks/useLedger'
import { fill, useI18n } from '@/i18n'
import { LABELS } from '@/i18n/labels'
import { changedFields, type DraftProblems, isCalendarDay, type SaveBody } from '@/lib/drafts'
import { localDay } from '@/lib/format'
import { useSession } from '@/lib/session'
import { ChipRow, ChipWrap, EditorScreen, useRequestId, useWrite } from '@/ui/forms'
import { perRecord } from '@/ui/perRecord'
import { Button, Chip, Field, Kicker, Note, Notice } from '@/ui/primitives'

interface EventDraft {
  readonly title: string
  readonly date: string
  readonly type: EventType
  /** `holding:1`, `research:2`, or empty for an event about neither. */
  readonly subject: string
  readonly repeats: EventRepeat | null
  readonly notes: string
}

interface StoredEvent {
  readonly title: string
  readonly date: string | null
  readonly type: string
  readonly holdingId: number | null
  readonly researchId: number | null
  readonly repeats?: EventRepeat | null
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
    repeats: event.repeats ?? null,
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
  repeats: draft.repeats,
  notes: draft.notes.trim() || null,
})

function readEvent(draft: EventDraft, opened: EventDraft | null): SaveBody {
  const problems: DraftProblems = {
    ...(draft.title.trim() === '' ? { title: 'required' } : {}),
    ...(isCalendarDay(draft.date.trim()) ? {} : { date: 'date' }),
  }
  return Object.keys(problems).length > 0
    ? { ok: false, problems }
    : { ok: true, body: changedFields(bodyOf(draft), opened && bodyOf(opened)) }
}

export default perRecord(EventFormScreen)

function EventFormScreen() {
  const { t, locale } = useI18n()
  const { api, session } = useSession()
  const params = useLocalSearchParams<{
    id?: string
    date?: string
    /** The holding of an expected dividend, and its name. They fill the form in. */
    dividend?: string
    name?: string
  }>()
  const editId = params.id ? Number(params.id) : null

  const calQuery = useCalendarQuery()
  const timeZone = calQuery.data?.timeZone
  const today = params.date ?? (timeZone ? dayIn(new Date(), timeZone) : localDay(new Date()))
  const listed = [
    ...(calQuery.data?.subjects.holdings ?? []),
    ...(calQuery.data?.subjects.research ?? []),
  ]
  const eventQuery = useQuery({
    queryKey: ['event', session?.user.id, editId],
    enabled: session !== null && editId !== null && Number.isFinite(editId),
    queryFn: () => api.getEvent(editId as number),
  })
  const existing = editId === null ? null : (eventQuery.data ?? null)
  const dividendSubject = params.dividend === undefined ? null : `holding:${params.dividend}`
  const { draft, opened, held, update, read } = useDraft<EventDraft>(
    dividendSubject === null
      ? { title: '', date: today, type: 'checkpoint', subject: '', repeats: null, notes: '' }
      : {
          title: fill(t.calendar.dividendTitle, { name: params.name ?? '' }),
          date: today,
          type: 'ex-dividend',
          subject: dividendSubject,
          repeats: null,
          notes: '',
        },
    existing === null
      ? null
      : { draft: draftOf(existing, today), updatedAt: existing.updatedAt ?? null },
    readEvent,
  )
  // The one on record comes first, since the row scrolls and would hide it. It stays put while the
  // member picks another.
  const linked = dividendSubject ?? opened?.draft.subject
  const subjects = [
    ...listed.filter((option) => option.value === linked),
    ...listed.filter((option) => option.value !== linked),
  ]
  const { busy, error, guard, problem, save, confirm, leave } = useWrite(draft, held)
  const requestId = useRequestId()

  function handleSave() {
    save(read(), async (body) => {
      if (editId === null) {
        await api.createEvent({ ...body, requestId })
      } else if (Object.keys(body).length > 0) {
        await api.updateEvent(editId, body, opened?.updatedAt)
      }
      leave()
    })
  }

  return (
    <EditorScreen
      title={editId === null ? t.calendar.newEvent : t.calendar.editEvent}
      error={error}
      busy={busy}
      guard={guard}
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
      {dividendSubject === null ? null : <Notice>{t.calendar.estimatedDay}</Notice>}
      <Field
        label={t.calendar.eventTitle}
        value={draft.title}
        onChangeText={(title) => update({ title })}
        error={problem('title')}
        placeholder={fill(t.common.example, { value: t.calendar.titleExample })}
      />
      <Field
        label={t.calendar.date}
        value={draft.date}
        onChangeText={(date) => update({ date })}
        error={problem('date')}
        placeholder={fill(t.common.example, { value: '2026-12-20' })}
        autoCapitalize="none"
        autoCorrect={false}
      />

      <View style={{ gap: 8 }}>
        <Kicker>{t.calendar.type}</Kicker>
        <ChipWrap>
          {EVENT_TYPES.map((type) => (
            <Chip
              key={type}
              label={LABELS[locale].eventType[type]}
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

      <View style={{ gap: 8 }}>
        <Kicker>{t.calendar.repeats}</Kicker>
        <ChipWrap>
          <Chip
            label={t.calendar.repeatsNever}
            selected={draft.repeats === null}
            onPress={() => update({ repeats: null })}
          />
          {EVENT_REPEATS.map((repeats) => (
            <Chip
              key={repeats}
              label={LABELS[locale].eventRepeat[repeats]}
              selected={draft.repeats === repeats}
              onPress={() => update({ repeats })}
            />
          ))}
        </ChipWrap>
        {draft.repeats === null ? null : <Note>{t.calendar.repeatsNote}</Note>}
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
