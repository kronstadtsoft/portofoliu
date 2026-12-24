import { RESEARCH_STATUS_LABELS, RESEARCH_STATUSES } from '@portfolio/shared'
import * as Haptics from 'expo-haptics'
import { router } from 'expo-router'
import { useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { DEFAULT_RESEARCH_SORT, useInvalidateLedger, useResearchListQuery } from '@/hooks/useLedger'
import { useI18n } from '@/i18n'
import { ApiError } from '@/lib/api'
import { formatMoney, formatSignedPct } from '@/lib/format'
import { closeKeyboard } from '@/lib/keyboard'
import { useSession } from '@/lib/session'
import {
  Button,
  Card,
  Chip,
  Disclaimer,
  DisplayHeading,
  ErrorState,
  Field,
  LoadingState,
  MonoText,
  Notice,
  ScreenScroll,
  StatusBadge,
} from '@/ui/primitives'
import { MAX_FONT_SCALE, radius, space, TOUCH, useColors } from '@/ui/theme'

export default function ResearchListScreen() {
  const c = useColors()
  const { t, locale } = useI18n()
  const { api } = useSession()
  const invalidate = useInvalidateLedger()
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState(DEFAULT_RESEARCH_SORT)
  const [quickTarget, setQuickTarget] = useState<{
    readonly id: number
    readonly company: string
  } | null>(null)
  const [quickNote, setQuickNote] = useState('')
  const [quickBusy, setQuickBusy] = useState(false)
  const [quickNotice, setQuickNotice] = useState<{ tone: 'info' | 'alert'; text: string } | null>(
    null,
  )

  const query = useResearchListQuery({ status, q: search, sort })
  const data = query.data

  async function handleQuickLog() {
    if (!quickTarget || quickNote.trim() === '') {
      return
    }
    setQuickBusy(true)
    setQuickNotice(null)
    try {
      await api.addResearchUpdate(String(quickTarget.id), { note: quickNote.trim() })
      await closeKeyboard()
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      setQuickNote('')
      setQuickTarget(null)
      setQuickNotice({ tone: 'info', text: `${quickTarget.company}: ${t.research.updateSaved}` })
      await invalidate()
    } catch (err) {
      setQuickNotice({
        tone: 'alert',
        text: err instanceof ApiError ? err.message : t.common.offlineError,
      })
    } finally {
      setQuickBusy(false)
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
        <ErrorState
          message={query.error instanceof Error ? query.error.message : t.common.offlineError}
          retryLabel={t.common.retry}
          onRetry={() => void query.refetch()}
        />
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }} edges={['top']}>
      <ScreenScroll refreshing={query.isRefetching} onRefresh={() => void query.refetch()}>
        <DisplayHeading
          title={t.research.title}
          aside={
            <Button
              label={t.research.newNote}
              compact={true}
              onPress={() => router.push('/research-form')}
            />
          }
        />

        <TextInput
          accessibilityLabel={t.research.searchPlaceholder}
          value={search}
          onChangeText={setSearch}
          placeholder={t.research.searchPlaceholder}
          placeholderTextColor={c.inkFaint}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          clearButtonMode="while-editing"
          style={{
            minHeight: TOUCH,
            backgroundColor: c.surface,
            color: c.ink,
            borderWidth: 1,
            borderColor: c.hairline,
            borderRadius: radius.sm,
            paddingHorizontal: space.md,
            fontSize: 15,
          }}
        />

        <ScrollView
          horizontal={true}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
        >
          <Chip label={t.common.all} selected={status === ''} onPress={() => setStatus('')} />
          {RESEARCH_STATUSES.map((st) => (
            <Chip
              key={st}
              label={RESEARCH_STATUS_LABELS[st]}
              selected={status === st}
              onPress={() => setStatus(st)}
            />
          ))}
        </ScrollView>

        <View style={styles.chipRow}>
          <Chip
            label={t.research.sortMargin}
            selected={sort === '-margin'}
            onPress={() => setSort('-margin')}
          />
          <Chip
            label={t.research.sortZone}
            selected={sort === '-zone'}
            onPress={() => setSort('-zone')}
          />
          <Chip label="A–Z" selected={sort === 'company'} onPress={() => setSort('company')} />
        </View>

        {quickNotice ? <Notice tone={quickNotice.tone}>{quickNotice.text}</Notice> : null}

        {quickTarget ? (
          <Card style={{ gap: space.sm, borderColor: c.accent }}>
            <View style={styles.cardTop}>
              <Text
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={{ fontSize: 15, fontWeight: '600', color: c.ink, flex: 1 }}
              >
                {t.research.quickUpdate} · {quickTarget.company}
              </Text>
              <Button
                label={t.common.cancel}
                variant="quiet"
                compact={true}
                onPress={() => {
                  setQuickTarget(null)
                  setQuickNote('')
                }}
              />
            </View>
            <Field
              label={t.research.addUpdate}
              value={quickNote}
              onChangeText={setQuickNote}
              placeholder={t.research.updatePlaceholder}
              multiline={true}
            />
            <Button
              label={t.research.addUpdate}
              busy={quickBusy}
              disabled={quickNote.trim() === ''}
              onPress={() => void handleQuickLog()}
            />
          </Card>
        ) : null}

        {(data?.entries ?? []).length === 0 ? (
          <Card>
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 14, color: c.inkSoft }}>
              {t.research.empty}
            </Text>
          </Card>
        ) : (
          <View style={{ gap: space.md }}>
            {(data?.entries ?? []).map((entry) => (
              <Card key={entry.id} style={{ gap: space.sm }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${entry.company}, open research note`}
                  onPress={() => router.push(`/research/${entry.id}`)}
                  style={{ gap: space.sm }}
                >
                  <View style={styles.cardTop}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text
                        maxFontSizeMultiplier={MAX_FONT_SCALE}
                        style={{ fontSize: 17, fontWeight: '600', color: c.ink }}
                      >
                        {entry.company}
                      </Text>
                      <View style={styles.metaRow}>
                        {entry.ticker ? (
                          <MonoText style={{ fontSize: 12, color: c.inkFaint }}>
                            {entry.ticker}
                          </MonoText>
                        ) : null}
                        <StatusBadge
                          label={RESEARCH_STATUS_LABELS[entry.status]}
                          tone={entry.status === 'owned' ? 'accent' : 'neutral'}
                        />
                      </View>
                    </View>

                    <View style={{ alignItems: 'flex-end', gap: 2 }}>
                      <MonoText
                        style={{
                          fontSize: 18,
                          fontWeight: '700',
                          color:
                            entry.margin === null
                              ? c.inkFaint
                              : entry.margin > 0
                                ? c.up
                                : entry.margin < 0
                                  ? c.down
                                  : c.ink,
                        }}
                      >
                        {entry.margin === null ? '—' : formatSignedPct(entry.margin, 1, locale)}
                      </MonoText>
                      <Text
                        maxFontSizeMultiplier={MAX_FONT_SCALE}
                        style={{ fontSize: 11, color: c.inkFaint }}
                      >
                        {entry.marginBasis === 'ev' ? 'MoS · EV' : t.research.marginOfSafety}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.cardBottom}>
                    <View style={styles.metaRow}>
                      {entry.zone ? (
                        entry.zone.inside ? (
                          <StatusBadge label={t.research.inZone} tone="up" />
                        ) : (
                          <StatusBadge
                            label={`${formatSignedPct(entry.zone.pct, 1, locale)} ${t.research.vsZone}`}
                            tone={entry.zone.pct >= 0 ? 'up' : 'neutral'}
                          />
                        )
                      ) : null}
                      {entry.scoreTotal > 0 ? (
                        <MonoText style={{ fontSize: 12, color: c.inkSoft }}>
                          {entry.score}/{entry.scoreTotal}
                        </MonoText>
                      ) : null}
                    </View>

                    {entry.lastPrice ? (
                      <View style={styles.metaRow}>
                        <MonoText style={{ fontSize: 13, color: c.inkSoft }}>
                          {formatMoney(entry.lastPrice.price, entry.lastPrice.currency, { locale })}
                        </MonoText>
                        {entry.lastPrice.stale ? (
                          <StatusBadge label={t.common.stale} tone="flag" />
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                </Pressable>

                <View
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'flex-end',
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: c.hairline,
                    paddingTop: space.sm,
                  }}
                >
                  <Button
                    label={`+ ${t.research.quickUpdate}`}
                    accessibilityLabel={`${t.research.quickUpdate}: ${entry.company}`}
                    variant="quiet"
                    compact={true}
                    onPress={() => {
                      void Haptics.selectionAsync()
                      setQuickNotice(null)
                      setQuickTarget({ id: entry.id, company: entry.company })
                    }}
                  />
                </View>
              </Card>
            ))}
          </View>
        )}

        <Disclaimer text={t.disclaimer} />
      </ScreenScroll>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  chipRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 2,
  },
  cardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: space.md,
  },
  cardBottom: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: space.sm,
    paddingTop: 4,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
})
