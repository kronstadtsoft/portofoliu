import { Ionicons } from '@expo/vector-icons'
import {
  categoryValue,
  currencySplit,
  firedText,
  hasExposure,
  isLiabilityKind,
} from '@portfolio/shared'
import * as Haptics from 'expo-haptics'
import { router } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { isDemo } from '@/demo/backend'
import { useDashboardQuery, useInvalidateLedger } from '@/hooks/useLedger'
import { counted, fill, useI18n } from '@/i18n'
import { alertScreen } from '@/lib/alerts'
import { ASSISTANTS_URL } from '@/lib/config'
import { errorText } from '@/lib/errors'
import {
  formatIsoDay,
  formatMoney,
  formatSignedPct,
  formatStamp,
  formatWeight,
  ISSUE_LABELS,
  sinceDay,
} from '@/lib/format'
import { dayNote } from '@/lib/holdingsView'
import { maskMoney, toggleHideAmounts, useHideAmounts } from '@/lib/privacy'
import { useSession } from '@/lib/session'
import type { HistoryRange } from '@/lib/types'
import { DonutChart, DonutLegend, type DonutSlice, TrendChart } from '@/ui/Charts'
import {
  Button,
  Card,
  Chip,
  CurrencyChip,
  Disclaimer,
  DisplayHeading,
  ErrorState,
  Kicker,
  LoadingState,
  MonoText,
  Note,
  Notice,
  SavedCopy,
  ScreenScroll,
  StatusBadge,
  Wordmark,
} from '@/ui/primitives'
import { TargetsCard } from '@/ui/TargetsCard'
import { CATEGORIES, fonts, MAX_FONT_SCALE, space, TOUCH, useColors } from '@/ui/theme'

const RANGES: readonly HistoryRange[] = ['30d', 'ytd', '1y', 'all']

/** The largest five by colour. The rest share the last one, as the smallest slices do. */
const CURRENCY_TOKENS = ['cat1', 'cat2', 'cat3', 'cat4', 'cat5'] as const

export default function NetWorthScreen() {
  const c = useColors()
  const { t, locale } = useI18n()
  const { api, session, signOut } = useSession()
  const invalidate = useInvalidateLedger()
  const hideAmounts = useHideAmounts()

  const [range, setRange] = useState<HistoryRange>('30d')
  const [refreshMsg, setRefreshMsg] = useState<{
    tone: 'info' | 'warn' | 'alert'
    text: string
  } | null>(null)
  const [refreshingPrices, setRefreshingPrices] = useState(false)

  const query = useDashboardQuery(range)
  const data = query.data

  async function handleRefreshPrices() {
    setRefreshingPrices(true)
    setRefreshMsg(null)
    const refreshTexts: Readonly<Record<string, string>> = t.dashboard.refreshed
    try {
      const res = await api.refreshPrices()
      setRefreshMsg({
        tone: res.state === 'ok' || res.state === 'sample' ? 'info' : 'warn',
        // The server names the symbols, but only in English.
        text: locale === 'en' ? res.message : (refreshTexts[res.state] ?? res.message),
      })
      await invalidate()
    } catch (err) {
      setRefreshMsg({
        tone: 'alert',
        text: errorText(err, t),
      })
    } finally {
      setRefreshingPrices(false)
    }
  }

  async function handleAckAlert(id: number) {
    try {
      await api.acknowledgeAlert(id)
      await invalidate()
    } catch (error) {
      setRefreshMsg({ tone: 'alert', text: errorText(error, t) })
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
        {range === '30d' ? null : (
          <View style={{ paddingHorizontal: space.lg }}>
            <Button
              label={t.dashboard.ranges['30d']}
              variant="quiet"
              onPress={() => setRange('30d')}
            />
          </View>
        )}
      </SafeAreaView>
    )
  }

  const history = data?.history ?? null
  /** Days of the period with no point on the graph, whatever the reason. */
  const left = history === null ? 0 : history.missing + history.incomplete + history.excluded
  const splitSymbols = [...new Set((data?.splits ?? []).map(({ symbol }) => symbol))]
  const dividendCount = data?.dividendCount ?? 0
  const empty = !data || data.holdings.length === 0

  const slices: DonutSlice[] = data
    ? CATEGORIES.map(({ key, token }) => ({
        key,
        label: t.dashboard.categories[key],
        color: c[token],
        value: categoryValue(data.byKind, key),
      }))
        .filter((s) => s.value > 0)
        .sort((a, b) => b.value - a.value)
    : []

  const currencies = currencySplit(data?.holdings ?? [])

  const topHoldings = data
    ? [...data.holdings]
        .sort(
          (a, b) =>
            Number(isLiabilityKind(a.kind)) - Number(isLiabilityKind(b.kind)) ||
            (b.value ?? -1) - (a.value ?? -1),
        )
        .slice(0, 10)
    : []

  // Shown with no holdings too: an alert on a research note needs none.
  const alertInbox =
    data !== undefined && data.inbox.rows.length > 0 ? (
      <Card style={{ gap: space.sm }}>
        <Kicker>{t.dashboard.alerts}</Kicker>
        {data.inbox.rows.map((alert) => (
          <View key={alert.id} style={[styles.alertRow, { borderTopColor: c.hairline }]}>
            <Pressable
              accessibilityRole="link"
              disabled={alertScreen(alert.manageAt) === null}
              onPress={() => {
                const screen = alertScreen(alert.manageAt)
                if (screen !== null) {
                  router.push(screen)
                }
              }}
              style={{ flex: 1, gap: 2 }}
            >
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 14, color: c.ink }}>
                {firedText(alert.message, locale)}
              </Text>
              {alert.firedAt ? (
                <Text
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  style={{ fontSize: 12, color: c.inkFaint }}
                >
                  {formatStamp(alert.firedAt, data.timeZone, locale)}
                </Text>
              ) : null}
            </Pressable>
            <Button
              label={t.dashboard.clearAlert}
              variant="quiet"
              compact={true}
              onPress={() => void handleAckAlert(alert.id)}
            />
          </View>
        ))}
      </Card>
    ) : null

  /** The line in words. A hidden amount has nothing to read out. */
  const trendSpoken = (
    points: readonly { readonly date: string; readonly value: number }[],
    currency: string,
  ) => {
    const label = `${t.dashboard.trend}, ${t.dashboard.ranges[range]}`
    if (hideAmounts) {
      return label
    }
    const values = points.map(({ value }) => value)
    const amount = (value: number) => formatMoney(value, currency, { whole: true, locale })
    return fill(t.dashboard.trendSpoken, {
      range: label,
      since: formatIsoDay(points[0]?.date ?? null, locale),
      from: amount(values[0] ?? 0),
      to: amount(values.at(-1) ?? 0),
      low: amount(Math.min(...values)),
      high: amount(Math.max(...values)),
    })
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }} edges={['top']}>
      <ScreenScroll
        onRefresh={() => {
          setRefreshMsg(null)
          return query.refetch()
        }}
      >
        <SavedCopy query={query} />
        <View style={styles.topBar}>
          <Wordmark size={20} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={hideAmounts ? t.dashboard.showAmounts : t.dashboard.hideAmounts}
              accessibilityState={{ selected: hideAmounts }}
              onPress={() => {
                void Haptics.selectionAsync()
                toggleHideAmounts()
              }}
              style={{
                minWidth: TOUCH,
                minHeight: TOUCH,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 999,
                borderWidth: 1,
                borderColor: hideAmounts ? c.accent : c.hairline,
                backgroundColor: hideAmounts ? c.accentWash : c.surface,
              }}
            >
              <Ionicons
                name={hideAmounts ? 'eye-off-outline' : 'eye-outline'}
                size={20}
                color={hideAmounts ? c.accent : c.inkSoft}
              />
            </Pressable>
            <Button
              label={refreshingPrices ? t.dashboard.refreshing : t.dashboard.refreshPrices}
              variant="quiet"
              compact={true}
              busy={refreshingPrices}
              onPress={() => void handleRefreshPrices()}
            />
          </View>
        </View>

        <DisplayHeading
          title={t.dashboard.title}
          aside={
            <Button
              label={t.dashboard.addHolding}
              compact={true}
              onPress={() => router.push('/holding-form')}
            />
          }
        />

        {session !== null && isDemo(session.origin) ? (
          <View style={{ gap: space.sm }}>
            <Notice title={t.demo.title}>{t.demo.body}</Notice>
            <Button label={t.demo.leave} variant="quiet" onPress={() => void signOut(null)} />
          </View>
        ) : null}

        {refreshMsg ? <Notice tone={refreshMsg.tone}>{refreshMsg.text}</Notice> : null}

        {splitSymbols.length > 0 ? (
          <View style={{ gap: space.sm }}>
            <Notice title={counted(t.splits.waiting, splitSymbols.length)} tone="warn">
              {fill(t.splits.waitingBody, { symbols: splitSymbols.join(', ') })}
            </Notice>
            <Button
              label={t.splits.open}
              variant="quiet"
              onPress={() => router.push('/holdings')}
            />
          </View>
        ) : null}

        {dividendCount > 0 ? (
          <View style={{ gap: space.sm }}>
            <Notice title={counted(t.dividends.waiting, dividendCount)}>
              {t.dividends.waitingBody}
            </Notice>
            <Button
              label={t.splits.open}
              variant="quiet"
              onPress={() => router.push('/holdings')}
            />
          </View>
        ) : null}

        {empty ? alertInbox : null}

        {empty ? (
          <Card style={{ gap: space.md }}>
            <Text
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              style={{ fontFamily: fonts.display, fontSize: 22, color: c.ink }}
            >
              {t.dashboard.emptyTitle}
            </Text>
            <Text
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              style={{ fontSize: 14, lineHeight: 20, color: c.inkSoft }}
            >
              {t.dashboard.emptyLede}
            </Text>
            <Button label={t.holdingsImport.open} onPress={() => router.push('/holdings-import')} />
            <Button
              label={t.dashboard.addHolding}
              variant="quiet"
              onPress={() => router.push('/holding-form')}
            />
            <Button
              label={t.dashboard.emptyAccounts}
              variant="quiet"
              onPress={() => router.push('/accounts')}
            />
            <Button
              label={t.dashboard.emptyAssistant}
              variant="quiet"
              onPress={() => void WebBrowser.openBrowserAsync(ASSISTANTS_URL)}
            />
          </Card>
        ) : (
          <>
            {/* Hero total (tap to toggle discreet privacy mode) */}
            <View style={{ gap: space.sm }}>
              <Pressable
                accessibilityRole="button"
                accessibilityHint={hideAmounts ? t.dashboard.showAmounts : t.dashboard.hideAmounts}
                onPress={() => {
                  void Haptics.selectionAsync()
                  toggleHideAmounts()
                }}
              >
                <Text
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  accessibilityRole="header"
                  accessibilityLabel={hideAmounts ? t.dashboard.amountHidden : undefined}
                  style={{
                    fontFamily: fonts.display,
                    fontSize: 40,
                    lineHeight: 46,
                    letterSpacing: -1.4,
                    color: c.ink,
                  }}
                >
                  {maskMoney(
                    formatMoney(data.netWorth, data.baseCurrency, { whole: true, locale }),
                    hideAmounts,
                    data.baseCurrency,
                  )}
                </Text>
              </Pressable>
              <View style={styles.metaRow}>
                {hideAmounts ? (
                  <StatusBadge tone="accent" label={t.dashboard.privacyActive} />
                ) : null}
                {data.staleSince ? (
                  <StatusBadge
                    tone="flag"
                    label={`${counted(t.dashboard.staleValues, Math.max(1, data.staleCount))} · ${sinceDay(data.staleSince, data.timeZone, locale)}`}
                  />
                ) : (
                  <Text
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                    style={{ fontSize: 12, color: c.inkSoft }}
                  >
                    {t.dashboard.valuedAt} {formatStamp(data.asOf, data.timeZone, locale)}
                  </Text>
                )}
                {data.unvaluedCount > 0 ? (
                  <StatusBadge
                    tone="flag"
                    label={counted(t.dashboard.unvaluedCount, data.unvaluedCount)}
                  />
                ) : null}
              </View>
            </View>

            {/* Stat grid */}
            <View style={styles.statGrid}>
              <Card style={styles.statCard}>
                <Kicker>{t.dashboard.day}</Kicker>
                <MonoText
                  style={{
                    fontSize: 20,
                    fontWeight: '600',
                    marginTop: 4,
                    color:
                      data.dayChangePct === null
                        ? c.inkFaint
                        : data.dayChangePct > 0
                          ? c.up
                          : data.dayChangePct < 0
                            ? c.down
                            : c.ink,
                  }}
                >
                  {data.dayChangePct === null ? '—' : formatSignedPct(data.dayChangePct, 1, locale)}
                </MonoText>
                <Text
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  style={{ fontSize: 11, lineHeight: 15, color: c.inkFaint, marginTop: 2 }}
                >
                  {dayNote(data, t, locale)}
                </Text>
              </Card>

              <Card style={styles.statCard}>
                <Kicker>{t.dashboard.holdings}</Kicker>
                <MonoText style={{ fontSize: 20, fontWeight: '600', marginTop: 4 }}>
                  {data.valuedCount + data.unvaluedCount}
                </MonoText>
                <Text
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  style={{ fontSize: 11, color: c.inkFaint, marginTop: 2 }}
                >
                  {counted(t.dashboard.valuedCount, data.valuedCount)} ·{' '}
                  {counted(t.dashboard.unvaluedCount, data.unvaluedCount)} · {data.staleCount}{' '}
                  {t.dashboard.staleCount}
                </Text>
              </Card>

              {data.totalLiabilities > 0 ? (
                <>
                  <Card style={styles.statCard}>
                    <Kicker>{t.dashboard.grossAssets}</Kicker>
                    <MonoText style={{ fontSize: 18, fontWeight: '600', marginTop: 4 }}>
                      {maskMoney(
                        formatMoney(data.grossAssets, data.baseCurrency, { whole: true, locale }),
                        hideAmounts,
                        data.baseCurrency,
                      )}
                    </MonoText>
                  </Card>
                  <Card style={styles.statCard}>
                    <Kicker>{t.dashboard.owed}</Kicker>
                    <MonoText
                      style={{ fontSize: 18, fontWeight: '600', marginTop: 4, color: c.down }}
                    >
                      {maskMoney(
                        formatMoney(data.totalLiabilities, data.baseCurrency, {
                          whole: true,
                          owed: true,
                          locale,
                        }),
                        hideAmounts,
                        data.baseCurrency,
                      )}
                    </MonoText>
                  </Card>
                </>
              ) : null}
            </View>

            <View style={styles.metaRow}>
              <Button
                label={t.summary.title}
                variant="quiet"
                compact={true}
                onPress={() => router.push('/summary')}
              />
              <Button
                label={t.wholeReturn.title}
                variant="quiet"
                compact={true}
                onPress={() => router.push('/return')}
              />
              <Button
                label={t.activity.title}
                variant="quiet"
                compact={true}
                onPress={() => router.push('/activity')}
              />
              {data.byKind.some(({ kind, value }) => hasExposure(kind) && value > 0) ? (
                <Button
                  label={t.exposure.title}
                  variant="quiet"
                  compact={true}
                  onPress={() => router.push('/exposure')}
                />
              ) : null}
            </View>

            {alertInbox}

            {/* Category Donut */}
            {slices.length > 0 ? (
              <Card style={{ gap: space.md }}>
                <Kicker>{t.dashboard.byCategory}</Kicker>
                <View style={{ alignItems: 'center' }}>
                  <DonutChart slices={slices} size={140} />
                </View>
                <DonutLegend
                  slices={slices}
                  grossAssets={data.grossAssets}
                  currency={data.baseCurrency}
                  locale={locale}
                  hideAmounts={hideAmounts}
                />
                {data.totalLiabilities > 0 ? (
                  <Text
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                    style={{
                      fontSize: 12,
                      lineHeight: 17,
                      color: c.inkSoft,
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: c.hairline,
                      paddingTop: space.sm,
                    }}
                  >
                    {t.dashboard.debtFootnote}
                  </Text>
                ) : null}
                {data.targets ? null : (
                  <Button
                    label={t.targets.set}
                    variant="quiet"
                    compact={true}
                    onPress={() => router.push('/targets-form')}
                  />
                )}
              </Card>
            ) : null}

            {data.targets ? (
              <TargetsCard
                rows={data.targets}
                currency={data.baseCurrency}
                hideAmounts={hideAmounts}
              />
            ) : null}

            {currencies.every((share) => share.currency === data.baseCurrency) ? null : (
              <Card style={{ gap: space.md }}>
                <Kicker>{t.dashboard.byCurrency}</Kicker>
                <DonutLegend
                  slices={currencies.map((share, at) => ({
                    key: share.currency,
                    label: share.currency,
                    color: c[CURRENCY_TOKENS[at] ?? 'cat6'],
                    value: share.value,
                  }))}
                  grossAssets={data.grossAssets}
                  currency={data.baseCurrency}
                  locale={locale}
                  hideAmounts={hideAmounts}
                />
                <Text
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  style={{ fontSize: 12, lineHeight: 17, color: c.inkSoft }}
                >
                  {t.dashboard.currencyFootnote}
                </Text>
              </Card>
            )}

            {/* Trend Card */}
            <Card style={{ gap: space.md }}>
              <View style={styles.trendHeader}>
                <Kicker>{t.dashboard.trend}</Kicker>
                <View style={styles.rangeRow}>
                  {RANGES.map((opt) => (
                    <Chip
                      key={opt}
                      label={t.dashboard.ranges[opt]}
                      selected={range === opt}
                      onPress={() => setRange(opt)}
                    />
                  ))}
                </View>
              </View>

              {query.isPlaceholderData ? (
                <Note>{t.common.loading}</Note>
              ) : data.history && data.history.points.length >= 2 ? (
                <>
                  <TrendChart
                    points={data.history.points}
                    accessibilityLabel={trendSpoken(data.history.points, data.baseCurrency)}
                  />
                  <View style={styles.trendFoot}>
                    <Text
                      maxFontSizeMultiplier={MAX_FONT_SCALE}
                      style={{ fontSize: 12, color: c.inkSoft }}
                    >
                      {t.dashboard.since}{' '}
                      {formatIsoDay(data.history.points[0]?.date ?? null, locale)}
                    </Text>
                    {data.history.changePct === null ? null : (
                      <MonoText
                        style={{
                          fontSize: 13,
                          fontWeight: '600',
                          color:
                            data.history.changePct > 0
                              ? c.up
                              : data.history.changePct < 0
                                ? c.down
                                : c.inkSoft,
                        }}
                      >
                        {formatSignedPct(data.history.changePct, 1, locale)}
                      </MonoText>
                    )}
                  </View>
                </>
              ) : (
                <Text
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  style={{ fontSize: 13, lineHeight: 19, color: c.inkSoft }}
                >
                  {data.history === null ? t.dashboard.trendFailed : t.dashboard.noTrendYet}
                </Text>
              )}
              {left === 0 || query.isPlaceholderData ? null : (
                <Text
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  style={{ fontSize: 12, lineHeight: 17, color: c.inkSoft }}
                >
                  {counted(t.dashboard.trendMissing, left)}
                </Text>
              )}
            </Card>

            {/* Largest holdings */}
            <Card style={{ gap: space.sm }}>
              <View style={styles.topBar}>
                <Kicker>{t.dashboard.largestHoldings}</Kicker>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push('/(tabs)/holdings')}
                  hitSlop={10}
                >
                  <Text
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                    style={{ fontSize: 13, fontWeight: '600', color: c.accent }}
                  >
                    {t.dashboard.allHoldings}
                  </Text>
                </Pressable>
              </View>

              {topHoldings.map((row) => {
                const owed = isLiabilityKind(row.kind)
                const blocking = row.issues.filter((i) => !i.startsWith('stale-'))
                const reason =
                  row.value === null && blocking.length > 0
                    ? blocking.map((i) => ISSUE_LABELS[locale][i]).join(' · ')
                    : null
                return (
                  <Pressable
                    key={row.holdingId}
                    accessibilityRole="button"
                    onPress={() => router.push(`/holding-form?id=${row.holdingId}`)}
                    style={[styles.holdingRow, { borderTopColor: c.hairline }]}
                  >
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <View style={styles.nameRow}>
                        <Text
                          maxFontSizeMultiplier={MAX_FONT_SCALE}
                          numberOfLines={1}
                          style={{ fontSize: 15, fontWeight: '500', color: c.ink, flexShrink: 1 }}
                        >
                          {row.name}
                        </Text>
                        {row.nativeCurrency ? <CurrencyChip code={row.nativeCurrency} /> : null}
                      </View>
                      <Text
                        maxFontSizeMultiplier={MAX_FONT_SCALE}
                        numberOfLines={1}
                        style={{ fontSize: 12, color: c.inkFaint }}
                      >
                        {row.accountId === null ? t.common.heldDirectly : row.accountName}
                      </Text>
                      {row.staleSince ? (
                        <Text
                          maxFontSizeMultiplier={MAX_FONT_SCALE}
                          style={{ fontSize: 11, color: c.flagInk }}
                        >
                          {t.common.stale} · {sinceDay(row.staleSince, data.timeZone, locale)}
                        </Text>
                      ) : null}
                      {reason ? (
                        <Text
                          maxFontSizeMultiplier={MAX_FONT_SCALE}
                          style={{ fontSize: 11, color: c.flagInk }}
                        >
                          {t.common.unvalued}: {reason}
                        </Text>
                      ) : null}
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 2 }}>
                      {row.value === null ? (
                        <Text
                          maxFontSizeMultiplier={MAX_FONT_SCALE}
                          style={{ fontSize: 13, color: c.flagInk }}
                        >
                          {t.common.unvalued}
                        </Text>
                      ) : (
                        <MonoText
                          style={{ fontSize: 15, fontWeight: '600', color: owed ? c.down : c.ink }}
                        >
                          {maskMoney(
                            formatMoney(row.value, data.baseCurrency, {
                              whole: true,
                              owed,
                              locale,
                            }),
                            hideAmounts,
                            data.baseCurrency,
                          )}
                        </MonoText>
                      )}
                      <MonoText style={{ fontSize: 12, color: c.inkFaint }}>
                        {owed ? t.common.owed : formatWeight(row.value, data.grossAssets, locale)}
                      </MonoText>
                    </View>
                  </Pressable>
                )
              })}
            </Card>
          </>
        )}

        <Disclaimer text={t.disclaimer} />
      </ScreenScroll>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space.sm,
  },
  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.md,
  },
  statCard: {
    flexGrow: 1,
    flexBasis: '45%',
    minWidth: 145,
    padding: space.md,
  },
  alertRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.sm,
    minHeight: TOUCH,
  },
  trendHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
  },
  rangeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  trendFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  holdingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: space.md,
    minHeight: TOUCH,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
})
