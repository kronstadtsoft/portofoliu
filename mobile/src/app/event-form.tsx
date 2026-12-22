import { EVENT_TYPE_LABELS, EVENT_TYPES, type EventType } from '@portfolio/shared'
import { useQuery } from '@tanstack/react-query'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { Alert, ScrollView, StyleSheet, View } from 'react-native'
import { useCalendarQuery, useInvalidateLedger } from '@/hooks/useLedger'
import { useI18n } from '@/i18n'
import { ApiError } from '@/lib/api'
import { closeKeyboard } from '@/lib/keyboard'
import { useSession } from '@/lib/session'
import { Button, Chip, Field, Kicker, Notice, ScreenScroll } from '@/ui/primitives'

export default function EventFormScreen() {
  const { t } = useI18n()
  const { api, session } = useSession()
  const invalidate = useInvalidateLedger()
  const params = useLocalSearchParams<{ id?: string; date?: string }>()
  const editId = params.id ? Number(params.id) : null

  const calQuery = useCalendarQuery()
  const subjects = calQuery.data?.subjects ?? { holdings: [], research: [] }
  const eventQuery = useQuery({
    queryKey: ['event', session?.user.id, editId],
    enabled: session !== null && editId !== null && Number.isFinite(editId),
    queryFn: () => api.getEvent(editId as number),
  })
  const existing = editId === null ? null : (eventQuery.data ?? null)

  const [title, setTitle] = useState('')
  const [date, setDate] = useState(params.date ?? new Date().toISOString().slice(0, 10))
  const [type, setType] = useState<EventType>('checkpoint')
  const [subject, setSubject] = useState('')
  const [notes, setNotes] = useState('')
  const [seeded, setSeeded] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (seeded || !existing) {
      return
    }
    setTitle(existing.title)
    if (existing.date) {
      setDate(existing.date)
    }
    if (EVENT_TYPES.includes(existing.type as EventType)) {
      setType(existing.type as EventType)
    }
    if (existing.holdingId !== null) {
      setSubject(`holding:${existing.holdingId}`)
    } else if (existing.researchId === null) {
      setSubject('')
    } else {
      setSubject(`research:${existing.researchId}`)
    }
    setNotes(existing.notes ?? '')
    setSeeded(true)
  }, [seeded, existing])

  async function handleSave() {
    setError(null)
    if (!title.trim()) {
      setError('Give the event a title.')
      return
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date.trim())) {
      setError('Enter date as YYYY-MM-DD.')
      return
    }
    let holding: number | null = null
    let research: number | null = null
    if (subject.startsWith('holding:')) {
      holding = Number(subject.slice('holding:'.length))
    } else if (subject.startsWith('research:')) {
      research = Number(subject.slice('research:'.length))
    }
    const payload = {
      title: title.trim(),
      date: `${date.trim()}T00:00:00.000Z`,
      type,
      holding,
      research,
      notes: notes.trim() || null,
    }
    setSaving(true)
    await closeKeyboard()
    try {
      if (editId === null) {
        await api.createEvent(payload)
      } else {
        await api.updateEvent(editId, payload)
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
    if (editId === null) {
      return
    }
    Alert.alert(t.common.delete, `Delete "${title || 'this event'}"?`, [
      { text: t.common.cancel, style: 'cancel' },
      {
        text: t.common.delete,
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setSaving(true)
            await closeKeyboard()
            try {
              await api.deleteEvent(editId)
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
        options={{ title: editId === null ? t.calendar.newEvent : t.calendar.editEvent }}
      />
      <ScreenScroll keyboardAware={true}>
        {error ? <Notice tone="alert">{error}</Notice> : null}

        <Field
          label={t.calendar.eventTitle}
          value={title}
          onChangeText={setTitle}
          placeholder="Q4 earnings release"
        />
        <Field
          label={t.calendar.date}
          value={date}
          onChangeText={setDate}
          placeholder="2026-12-20"
          autoCapitalize="none"
          autoCorrect={false}
        />

        <View style={{ gap: 8 }}>
          <Kicker>{t.calendar.type}</Kicker>
          <View style={styles.chipWrap}>
            {EVENT_TYPES.map((et) => (
              <Chip
                key={et}
                label={EVENT_TYPE_LABELS[et]}
                selected={type === et}
                onPress={() => setType(et)}
              />
            ))}
          </View>
        </View>

        <View style={{ gap: 8 }}>
          <Kicker>{t.calendar.subject}</Kicker>
          <ScrollView
            horizontal={true}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipRow}
          >
            <Chip label="None" selected={subject === ''} onPress={() => setSubject('')} />
            {subjects.holdings.map((h) => (
              <Chip
                key={h.value}
                label={h.label}
                selected={subject === h.value}
                onPress={() => setSubject(h.value)}
              />
            ))}
            {subjects.research.map((r) => (
              <Chip
                key={r.value}
                label={r.label}
                selected={subject === r.value}
                onPress={() => setSubject(r.value)}
              />
            ))}
          </ScrollView>
        </View>

        <Field
          label={t.calendar.notes}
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

        {editId === null ? null : (
          <Button
            label={t.common.delete}
            variant="danger"
            disabled={saving}
            onPress={confirmDelete}
          />
        )}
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
