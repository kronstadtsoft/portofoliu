import { Ionicons } from '@expo/vector-icons'
import { EVENT_TYPES } from '@portfolio/shared'
import * as Haptics from 'expo-haptics'
import { router } from 'expo-router'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useCalendarQuery, useInvalidateLedger } from '@/hooks/useLedger'
import { useI18n } from '@/i18n'
import { LABELS, labelOf } from '@/i18n/labels'
import { errorText } from '@/lib/errors'
import { formatIsoDay, formatIsoMonth } from '@/lib/format'
import { addEventToDeviceCalendar } from '@/lib/reminders'
import { useSession } from '@/lib/session'
import type { CalendarEventView } from '@/lib/types'
import { ExpectedDividendsCard } from '@/screens/ExpectedDividendsCard'
import { ChipRow } from '@/ui/forms'
import {
  Button,
  Card,
  Chip,
  Disclaimer,
  DisplayHeading,
  ErrorState,
  Kicker,
  LoadingState,
  MonoText,
  Notice,
  SavedCopy,
  ScreenScroll,
  StatusBadge,
} from '@/ui/primitives'
import { MAX_FONT_SCALE, space, TOUCH, useColors } from '@/ui/theme'

const WEEKDAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const

export default function CalendarScreen() {
  const c = useColors()
  const { t, locale } = useI18n()
  const { api } = useSession()
  const invalidate = useInvalidateLedger()

  const [month, setMonth] = useState<string | undefined>(undefined)
  const [type, setType] = useState<string>('')
  const [calendarMsg, setCalendarMsg] = useState<{
    tone: 'info' | 'warn' | 'alert'
    text: string
  } | null>(null)

  const query = useCalendarQuery(month, type || undefined)
  const data = query.data
  // They come with the view the tab opens with, and stay while the member looks at other months.
  const opening = useCalendarQuery()
  const expected = opening.data?.expected

  async function handleExportToCalendar(ev: CalendarEventView, dateIso: string) {
    void Haptics.selectionAsync()
    setCalendarMsg(null)
    const outcome = await addEventToDeviceCalendar({
      title: ev.title,
      dateIso,
      typeLabel: labelOf(LABELS[locale].eventType, ev.type),
      notes: ev.notes,
    })
    if (outcome === 'saved') {
      setCalendarMsg({ tone: 'info', text: t.calendar.calendarSaved })
    } else if (outcome === 'unavailable') {
      setCalendarMsg({ tone: 'warn', text: t.calendar.calendarUnavailable })
    }
  }

  async function toggleDone(ev: CalendarEventView) {
    void Haptics.selectionAsync()
    setCalendarMsg(null)
    try {
      await api.updateEvent(ev.id, { done: !ev.done })
      await invalidate()
    } catch (error) {
      setCalendarMsg({ tone: 'alert', text: errorText(error, t) })
    }
  }

  if (query.isLoading && !data) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }} edges={['top']}>
        <LoadingState label={t.common.loading} />
      </SafeAreaView>
    )
  }

  if (query.isError && !data) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }} edges={['top']}>
        <ErrorState query={query} />
      </SafeAreaView>
    )
  }

  const monthEvents: (CalendarEventView & { dayIso: string })[] = (data?.days ?? [])
    .filter((d) => d.inMonth)
    .flatMap((d) => d.events.map((ev) => ({ ...ev, dayIso: d.iso })))

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }} edges={['top']}>
      <ScreenScroll onRefresh={() => Promise.all([query.refetch(), opening.refetch()])}>
        <SavedCopy query={query} />
        <DisplayHeading
          title={t.calendar.title}
          aside={
            <Button
              label={t.calendar.addEvent}
              compact={true}
              onPress={() => router.push('/event-form')}
            />
          }
        />

        {calendarMsg ? <Notice tone={calendarMsg.tone}>{calendarMsg.text}</Notice> : null}

        {data ? (
          <>
            {/* Month navigator */}
            <View style={styles.monthBar}>
              <Button
                label="‹"
                accessibilityLabel={t.calendar.previousMonth}
                variant="quiet"
                compact={true}
                onPress={() => setMonth(data.previousMonth)}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${formatIsoMonth(data.month, locale)}. ${t.calendar.backToThisMonth}`}
                onPress={() => setMonth(data.thisMonth)}
                style={{ minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: space.md }}
              >
                <Text
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  style={{ fontSize: 17, fontWeight: '600', color: c.ink }}
                >
                  {formatIsoMonth(data.month, locale)}
                </Text>
              </Pressable>
              <Button
                label="›"
                accessibilityLabel={t.calendar.nextMonth}
                variant="quiet"
                compact={true}
                onPress={() => setMonth(data.nextMonth)}
              />
            </View>

            {/* Type filter */}
            <ChipRow>
              <Chip label={t.common.all} selected={type === ''} onPress={() => setType('')} />
              {EVENT_TYPES.map((et) => (
                <Chip
                  key={et}
                  label={LABELS[locale].eventType[et]}
                  selected={type === et}
                  onPress={() => setType(et)}
                />
              ))}
            </ChipRow>

            {/* Compact 7-column month dot grid */}
            <Card style={{ padding: space.md, gap: space.sm }}>
              <View style={styles.gridRow}>
                {WEEKDAY_KEYS.map((key, idx) => (
                  <Text key={key} style={[styles.weekdayCell, { color: c.inkFaint }]}>
                    {t.calendar.weekdays[idx]}
                  </Text>
                ))}
              </View>
              <View style={styles.daysGrid}>
                {data.days.map((day) => (
                  <View
                    key={day.iso}
                    style={[
                      styles.dayCell,
                      day.isToday ? { backgroundColor: c.accentWash, borderRadius: 8 } : null,
                    ]}
                  >
                    <MonoText
                      style={{
                        fontSize: 12,
                        fontWeight: day.isToday ? '700' : '400',
                        color: day.inMonth ? (day.isToday ? c.accent : c.ink) : c.inkFaint,
                      }}
                    >
                      {day.label}
                    </MonoText>
                    <View style={styles.dotsRow}>
                      {day.events.slice(0, 3).map((ev) => (
                        <View
                          key={ev.id}
                          style={[styles.dot, { backgroundColor: ev.done ? c.inkFaint : c.accent }]}
                        />
                      ))}
                    </View>
                  </View>
                ))}
              </View>
            </Card>

            {/* Events in selected month */}
            <Card style={{ gap: space.sm }}>
              <Kicker>{t.calendar.thisMonth}</Kicker>
              {monthEvents.length === 0 ? (
                <Text
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  style={{ fontSize: 14, color: c.inkSoft }}
                >
                  {t.calendar.nothingInMonth}
                </Text>
              ) : (
                monthEvents.map((ev) => (
                  <View key={ev.id} style={[styles.eventRow, { borderTopColor: c.hairline }]}>
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: ev.done }}
                      accessibilityLabel={`${t.common.done}: ${ev.title}`}
                      onPress={() => void toggleDone(ev)}
                      style={styles.checkHit}
                    >
                      <View
                        style={[
                          styles.checkbox,
                          {
                            borderColor: ev.done ? c.accent : c.hairline,
                            backgroundColor: ev.done ? c.accent : 'transparent',
                          },
                        ]}
                      >
                        {ev.done ? (
                          <Text style={{ color: c.onAccent, fontSize: 12, fontWeight: '700' }}>
                            ✓
                          </Text>
                        ) : null}
                      </View>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => router.push(`/event-form?id=${ev.id}&date=${ev.dayIso}`)}
                      style={{ flex: 1, gap: 4, paddingVertical: space.xs }}
                    >
                      <Text
                        maxFontSizeMultiplier={MAX_FONT_SCALE}
                        style={{
                          fontSize: 15,
                          fontWeight: '500',
                          color: ev.done ? c.inkFaint : c.ink,
                          textDecorationLine: ev.done ? 'line-through' : 'none',
                        }}
                      >
                        {ev.title}
                      </Text>
                      <View style={styles.metaRow}>
                        <MonoText style={{ fontSize: 12, color: c.inkFaint }}>
                          {formatIsoDay(ev.dayIso, locale)}
                        </MonoText>
                        <StatusBadge label={labelOf(LABELS[locale].eventType, ev.type)} />
                      </View>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${t.calendar.addToCalendar}: ${ev.title}`}
                      onPress={() => void handleExportToCalendar(ev, ev.dayIso)}
                      style={styles.checkHit}
                    >
                      <Ionicons name="calendar-outline" size={20} color={c.accent} />
                    </Pressable>
                  </View>
                ))
              )}
            </Card>

            {/* Upcoming agenda */}
            <Card style={{ gap: space.sm }}>
              <Kicker>{t.calendar.upcoming}</Kicker>
              {data.upcoming.length === 0 ? (
                <Text
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  style={{ fontSize: 14, color: c.inkSoft }}
                >
                  {t.calendar.noUpcoming}
                </Text>
              ) : (
                data.upcoming.map((ev) => (
                  <Pressable
                    key={`up-${ev.id}`}
                    accessibilityRole="button"
                    onPress={() => router.push(`/event-form?id=${ev.id}`)}
                    style={[styles.eventRow, { borderTopColor: c.hairline }]}
                  >
                    <View style={{ flex: 1, gap: 4, paddingVertical: space.xs }}>
                      <Text
                        maxFontSizeMultiplier={MAX_FONT_SCALE}
                        style={{
                          fontSize: 15,
                          fontWeight: '500',
                          color: ev.done ? c.inkFaint : c.ink,
                          textDecorationLine: ev.done ? 'line-through' : 'none',
                        }}
                      >
                        {ev.title}
                      </Text>
                      <View style={styles.metaRow}>
                        <MonoText style={{ fontSize: 12, color: c.inkFaint }}>
                          {ev.iso ? formatIsoDay(ev.iso, locale) : (ev.date ?? '')}
                        </MonoText>
                        <StatusBadge label={labelOf(LABELS[locale].eventType, ev.type)} />
                        {ev.repeats ? (
                          <Text
                            maxFontSizeMultiplier={MAX_FONT_SCALE}
                            style={{ fontSize: 12, color: c.inkSoft }}
                          >
                            {LABELS[locale].eventRepeat[ev.repeats]}
                          </Text>
                        ) : null}
                        {ev.related ? (
                          <Text
                            maxFontSizeMultiplier={MAX_FONT_SCALE}
                            style={{ fontSize: 12, color: c.accent }}
                          >
                            {ev.related.label}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                  </Pressable>
                ))
              )}
            </Card>

            {expected && (type === '' || type === 'ex-dividend') ? (
              <ExpectedDividendsCard {...expected} />
            ) : null}
          </>
        ) : null}

        <Disclaimer text={t.disclaimer} />
      </ScreenScroll>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  gridRow: {
    flexDirection: 'row',
  },
  weekdayCell: {
    flex: 1,
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '600',
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.285%',
    alignItems: 'center',
    paddingVertical: 6,
    gap: 3,
  },
  dotsRow: {
    flexDirection: 'row',
    gap: 2,
    minHeight: 5,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 999,
  },
  eventRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: space.sm,
    minHeight: TOUCH,
  },
  checkHit: {
    minWidth: TOUCH,
    minHeight: TOUCH,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -12,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 5,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
})
