import { Ionicons } from '@expo/vector-icons'
import { searchHoldings } from '@portfolio/shared'
import * as Haptics from 'expo-haptics'
import { router } from 'expo-router'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useHoldingsQuery } from '@/hooks/useLedger'
import { fill, useI18n } from '@/i18n'
import { formatMoney, formatQuantity, formatSignedPct, formatWeight, sinceDay } from '@/lib/format'
import { closedDay, inLanguage, rowFlags } from '@/lib/holdingsView'
import { maskMoney, toggleHideAmounts, useHideAmounts } from '@/lib/privacy'
import type { HoldingGroupView } from '@/lib/types'
import { DividendsCard } from '@/screens/DividendsCard'
import { SplitCard } from '@/screens/SplitCard'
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
  SavedCopy,
  ScreenScroll,
  SearchField,
  StatusBadge,
  useSpoken,
} from '@/ui/primitives'
import { MAX_FONT_SCALE, space, TOUCH, useColors } from '@/ui/theme'

const NO_SECTIONS = {
  mode: 'account',
  groups: [],
  archivedGroups: [],
  closedGroups: [],
} as const

export default function HoldingsScreen() {
  const c = useColors()
  const { t, locale } = useI18n()
  const hideAmounts = useHideAmounts()
  const spokenOf = useSpoken()
  const [groupMode, setGroupMode] = useState<'account' | 'category'>('account')
  const [showClosed, setShowClosed] = useState(false)
  const [search, setSearch] = useState('')

  const query = useHoldingsQuery(groupMode)
  const data = query.data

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

  const shaped = data?.shaped
  const named = (section: readonly HoldingGroupView[]) =>
    inLanguage(section, data?.accounts ?? [], t, locale)
  const { searching, groups, archivedGroups, closedGroups, count, total } = searchHoldings(
    shaped
      ? {
          mode: shaped.mode,
          groups: named(shaped.groups),
          archivedGroups: named(shaped.archivedGroups),
          closedGroups: named(shaped.closedGroups),
        }
      : NO_SECTIONS,
    search,
  )

  function renderGroup(group: HoldingGroupView, isClosed = false) {
    if (!data || !shaped) {
      return null
    }
    const meta =
      shaped.mode === 'category' ? [`${t.dashboard.holdings}: ${group.rows.length}`] : group.meta
    const [, account] = group.key.split('account:')
    const subtotal = maskMoney(
      formatMoney(group.subtotal, shaped.baseCurrency, { whole: true, locale }),
      hideAmounts,
      shaped.baseCurrency,
    )
    // Without the arrow beside the name.
    const spoken = [group.title, ...meta, ...(isClosed ? [] : [subtotal])].join(', ')
    const heading = (
      <>
        <View style={{ flex: 1, gap: 2 }}>
          <Text
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={{ fontSize: 16, fontWeight: '600', color: c.ink }}
          >
            {group.title}
            {account === undefined ? null : <Text style={{ color: c.inkFaint }}>{' ›'}</Text>}
          </Text>
          {meta.length > 0 ? (
            <Text
              maxFontSizeMultiplier={MAX_FONT_SCALE}
              style={{ fontSize: 12, color: c.inkFaint }}
            >
              {meta.join(' · ')}
            </Text>
          ) : null}
        </View>
        {isClosed ? null : (
          <MonoText
            style={{
              fontSize: 15,
              fontWeight: '600',
              color: group.subtotal < 0 ? c.down : c.ink,
            }}
          >
            {subtotal}
          </MonoText>
        )}
      </>
    )
    return (
      <Card key={group.key} style={{ gap: space.sm }}>
        {account === undefined ? (
          <View style={styles.groupHeader}>{heading}</View>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={spokenOf(spoken) ?? spoken}
            hitSlop={space.md}
            onPress={() => router.push(`/account?id=${account}`)}
            style={styles.groupHeader}
          >
            {heading}
          </Pressable>
        )}

        {group.rows.map((row) => {
          const flags = rowFlags(row, t, locale)
          const cost =
            row.cost &&
            maskMoney(
              formatMoney(row.cost.amount, row.cost.currency, { whole: true, locale }),
              hideAmounts,
              row.cost.currency,
            )
          const gain = row.gain ? ` · ${formatSignedPct(row.gain.pct, 1, locale)}` : ''
          return (
            <View key={row.id}>
              <Pressable
                accessibilityRole="button"
                accessibilityHint={t.holdings.editHolding}
                onPress={() => router.push(`/holding-form?id=${row.id}`)}
                style={[styles.row, { borderTopColor: c.hairline }]}
              >
                <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                  <View style={styles.rowTitle}>
                    <Text
                      maxFontSizeMultiplier={MAX_FONT_SCALE}
                      numberOfLines={1}
                      style={{ fontSize: 15, fontWeight: '500', color: c.ink, flexShrink: 1 }}
                    >
                      {row.name}
                    </Text>
                    {row.currency ? <CurrencyChip code={row.currency} /> : null}
                  </View>
                  <View style={styles.rowSub}>
                    {row.symbol ? (
                      <MonoText style={{ fontSize: 12, color: c.inkFaint }}>{row.symbol}</MonoText>
                    ) : null}
                    {row.quantity === null || hideAmounts ? null : (
                      <MonoText style={{ fontSize: 12, color: c.inkFaint }}>
                        × {formatQuantity(row.quantity, locale)}
                      </MonoText>
                    )}
                    {row.closedOn ? (
                      <Text
                        maxFontSizeMultiplier={MAX_FONT_SCALE}
                        style={{ fontSize: 12, color: c.inkFaint }}
                      >
                        {t.common.closed} {closedDay(row, locale)}
                      </Text>
                    ) : null}
                  </View>
                  {cost ? (
                    <Text
                      accessibilityLabel={spokenOf(`${t.holdings.costBasis}: ${cost}${gain}`)}
                      maxFontSizeMultiplier={MAX_FONT_SCALE}
                      style={{ fontSize: 12, color: c.inkSoft }}
                    >
                      {t.holdings.costBasis}:{' '}
                      <MonoText style={{ fontSize: 12, color: c.inkSoft }}>{cost}</MonoText>
                      {row.gain ? (
                        <MonoText
                          style={{
                            fontSize: 12,
                            color:
                              row.gain.amount > 0 ? c.up : row.gain.amount < 0 ? c.down : c.inkSoft,
                          }}
                        >
                          {gain}
                        </MonoText>
                      ) : null}
                    </Text>
                  ) : null}
                  {row.staleSince ? (
                    <StatusBadge
                      tone="flag"
                      label={`${t.common.stale} · ${sinceDay(row.staleSince, data.timeZone, locale)}`}
                    />
                  ) : null}
                  {flags.length > 0 ? (
                    <Text
                      maxFontSizeMultiplier={MAX_FONT_SCALE}
                      style={{ fontSize: 11, color: c.flagInk }}
                    >
                      {flags.join(' · ')}
                    </Text>
                  ) : null}
                </View>

                <View style={{ alignItems: 'flex-end', gap: 2 }}>
                  {row.value === null ? (
                    <Text
                      maxFontSizeMultiplier={MAX_FONT_SCALE}
                      style={{ fontSize: 13, color: c.flagInk }}
                    >
                      {isClosed ? '—' : t.common.unvalued}
                    </Text>
                  ) : (
                    <MonoText
                      style={{ fontSize: 15, fontWeight: '600', color: row.owed ? c.down : c.ink }}
                    >
                      {maskMoney(
                        formatMoney(row.value, shaped.baseCurrency, {
                          whole: true,
                          owed: row.owed,
                          locale,
                        }),
                        hideAmounts,
                        shaped.baseCurrency,
                      )}
                    </MonoText>
                  )}
                  {isClosed ? null : (
                    <MonoText style={{ fontSize: 12, color: c.inkFaint }}>
                      {row.owed ? t.common.owed : formatWeight(row.value, shaped.owned, locale)}
                    </MonoText>
                  )}
                </View>
              </Pressable>
              {row.noteId ? (
                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel={`${t.holdings.openNote}: ${row.name}`}
                  style={{ minHeight: TOUCH, justifyContent: 'center' }}
                  onPress={() => router.push(`/research/${row.noteId}`)}
                >
                  <Text
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                    style={{ fontSize: 12, fontWeight: '600', color: c.accent }}
                  >
                    {t.holdings.openNote}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          )
        })}
      </Card>
    )
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }} edges={['top']}>
      <ScreenScroll onRefresh={() => query.refetch()}>
        <SavedCopy query={query} />
        <DisplayHeading
          title={t.holdings.title}
          aside={
            <>
              <Button
                label={t.holdings.manageAccounts}
                variant="quiet"
                compact={true}
                onPress={() => router.push('/accounts')}
              />
              <Button
                label={t.holdings.addHolding}
                compact={true}
                onPress={() => router.push('/holding-form')}
              />
            </>
          }
        />

        {(data?.splits ?? []).map((split) => (
          <SplitCard key={`${split.holdingId}:${split.splitAt}`} split={split} />
        ))}

        <DividendsCard dividends={data?.dividends} />

        <View style={styles.filterRow}>
          <Chip
            label={t.holdings.byAccount}
            selected={groupMode === 'account'}
            onPress={() => setGroupMode('account')}
          />
          <Chip
            label={t.holdings.byCategory}
            selected={groupMode === 'category'}
            onPress={() => setGroupMode('category')}
          />
          <View style={{ flex: 1 }} />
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
        </View>

        <SearchField
          value={search}
          onChangeText={setSearch}
          placeholder={t.holdings.searchPlaceholder}
        />

        {shaped ? (
          <>
            <Card style={styles.summaryRow}>
              <View>
                <Kicker>
                  {searching ? fill(t.holdings.found, { count: String(count) }) : t.dashboard.title}
                </Kicker>
                <MonoText style={{ fontSize: 22, fontWeight: '600', marginTop: 4 }}>
                  {maskMoney(
                    formatMoney(searching ? total : shaped.total, shaped.baseCurrency, {
                      whole: true,
                      locale,
                    }),
                    hideAmounts,
                    shaped.baseCurrency,
                  )}
                </MonoText>
              </View>
              {shaped.gain && !searching ? (
                <View>
                  <Kicker>{t.holdings.gain}</Kicker>
                  <MonoText
                    style={{
                      fontSize: 16,
                      fontWeight: '600',
                      marginTop: 4,
                      color:
                        shaped.gain.amount > 0 ? c.up : shaped.gain.amount < 0 ? c.down : c.inkSoft,
                    }}
                  >
                    {[
                      !hideAmounts && shaped.gain.amount >= 0.5 ? '+' : '',
                      maskMoney(
                        formatMoney(shaped.gain.amount, shaped.baseCurrency, {
                          whole: true,
                          locale,
                        }),
                        hideAmounts,
                        shaped.baseCurrency,
                      ),
                      shaped.gain.pct === null
                        ? ''
                        : ` (${formatSignedPct(shaped.gain.pct, 1, locale)})`,
                    ].join('')}
                  </MonoText>
                  {shaped.gain.covered < shaped.gain.of ? (
                    <Text
                      maxFontSizeMultiplier={MAX_FONT_SCALE}
                      style={{ fontSize: 12, color: c.inkSoft }}
                    >
                      {fill(t.holdings.gainCovers, {
                        covered: String(shaped.gain.covered),
                        of: String(shaped.gain.of),
                      })}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </Card>

            {(searching ? count : shaped.groups.length) === 0 ? (
              <Card>
                <Text
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                  style={{ fontSize: 14, color: c.inkSoft }}
                >
                  {searching ? t.holdings.noMatch : t.common.empty}
                </Text>
              </Card>
            ) : (
              groups.map((g) => renderGroup(g))
            )}

            {archivedGroups.length > 0 ? (
              <View style={{ gap: space.sm }}>
                <Kicker>{t.holdings.archivedSection}</Kicker>
                {archivedGroups.map((g) => renderGroup(g))}
              </View>
            ) : null}

            {closedGroups.length > 0 ? (
              <View style={{ gap: space.sm }}>
                {searching ? (
                  <Kicker>{t.holdings.closedSection}</Kicker>
                ) : (
                  <Button
                    label={`${t.holdings.closedSection} (${shaped.closedCount})`}
                    variant="quiet"
                    onPress={() => setShowClosed((prev) => !prev)}
                  />
                )}
                {showClosed || searching ? closedGroups.map((g) => renderGroup(g, true)) : null}
              </View>
            ) : null}
          </>
        ) : null}

        <Disclaimer text={t.disclaimer} />
      </ScreenScroll>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  filterRow: {
    flexDirection: 'row',
    gap: space.sm,
  },
  summaryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: space.md,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: space.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: space.md,
    minHeight: TOUCH,
  },
  rowTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rowSub: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
})
