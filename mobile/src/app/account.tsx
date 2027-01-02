import { type AccountScope, rowCount, scopeOf } from '@portfolio/shared'
import { router, Stack, useLocalSearchParams } from 'expo-router'
import { Pressable, View } from 'react-native'
import { useAccountQuery } from '@/hooks/useLedger'
import { counted, fill, useI18n } from '@/i18n'
import { formatIsoDay, formatSignedPct, formatWeight } from '@/lib/format'
import { aboutAccount, closedDay, inLanguage, rowFlags } from '@/lib/holdingsView'
import type { AccountFigures, HoldingRowView } from '@/lib/types'
import { perRecord } from '@/ui/perRecord'
import {
  Button,
  Card,
  DisplayHeading,
  ErrorState,
  Kicker,
  LoadingState,
  Note,
  Notice,
  SavedCopy,
  ScreenScroll,
} from '@/ui/primitives'
import { Figure, RATE_DIGITS, useMoney, useTone } from '@/ui/returns'
import { useWayOut } from '@/ui/SheetScreen'
import { space, TOUCH } from '@/ui/theme'

export default perRecord(AccountScreen)

const ROW = { minHeight: TOUCH, justifyContent: 'center' } as const

function FiguresCard({
  scope,
  data,
}: {
  readonly scope: AccountScope
  readonly data: AccountFigures
}) {
  const { t, locale } = useI18n()
  const money = useMoney()
  const tone = useTone()
  const words = t.accountPage
  const { worth, owned, baseCurrency, gain, whole, leftOut } = data
  const worthNote = [
    worth.gross > 0 ? fill(words.share, { share: formatWeight(worth.gross, owned, locale) }) : null,
    worth.owed > 0 ? fill(words.owed, { amount: money(worth.owed, baseCurrency) }) : null,
    worth.unvaluedCount > 0 ? counted(words.unvalued, worth.unvaluedCount) : null,
  ].filter((line) => line !== null)
  return (
    <Card style={{ gap: space.sm, paddingTop: space.sm }}>
      <Figure
        first={true}
        label={t.wholeReturn.worth}
        value={money(worth.subtotal, baseCurrency)}
        {...(worthNote.length === 0 ? {} : { note: worthNote.join('\n') })}
      />
      {whole === null ? null : (
        <>
          <Figure
            label={whole.yearly ? t.transactions.perYear : t.transactions.whole}
            note={[
              fill(whole.yearly ? t.transactions.perYearNote : t.transactions.wholeNote, {
                day: formatIsoDay(whole.since, locale),
              }),
              ...(leftOut === 0 ? [] : [counted(words.leftOut, leftOut)]),
            ].join('\n')}
            value={whole.rate === null ? '—' : formatSignedPct(whole.rate, 1, locale)}
            color={tone(whole.rate ?? 0, RATE_DIGITS)}
          />
          <Figure
            label={t.transactions.total}
            value={money(whole.total, baseCurrency, true)}
            color={tone(whole.total)}
          />
          <Figure label={t.transactions.income} value={money(whole.income, baseCurrency)} />
        </>
      )}
      {gain === null ? null : (
        <Figure
          label={t.holdings.gain}
          value={money(gain.amount, baseCurrency, true)}
          color={tone(gain.amount)}
          {...(gain.covered < gain.of
            ? {
                note: fill(t.holdings.gainCovers, {
                  covered: String(gain.covered),
                  of: String(gain.of),
                }),
              }
            : {})}
        />
      )}
      {/* Cash and debts alone have no return to miss. */}
      {whole === null && leftOut === 0 ? null : (
        <Button
          label={whole === null ? words.returnNeeds : words.returnMore}
          variant="quiet"
          onPress={() => router.push(`/return?account=${scope}`)}
        />
      )}
    </Card>
  )
}

function Rows({
  title,
  rows,
  currency,
}: {
  readonly title: string
  readonly rows: readonly HoldingRowView[]
  readonly currency: string
}) {
  const { t, locale } = useI18n()
  const money = useMoney()
  return (
    <Card style={{ gap: space.sm }}>
      <Kicker>{title}</Kicker>
      {rows.map((row) => {
        const note = [
          ...(row.closedOn === null ? [] : [`${t.common.closed} ${closedDay(row, locale)}`]),
          ...(row.owed ? [t.common.owed] : []),
          ...(row.gain === null
            ? []
            : [`${t.holdings.gain} ${formatSignedPct(row.gain.pct, 1, locale)}`]),
          ...rowFlags(row, t, locale),
        ].join(' · ')
        return (
          <Pressable
            key={row.id}
            accessibilityRole="button"
            accessibilityHint={t.holdings.editHolding}
            onPress={() => router.push(`/holding-form?id=${row.id}`)}
            style={ROW}
          >
            <Figure
              spoken={false}
              label={row.name}
              value={row.value === null ? '—' : money(row.owed ? -row.value : row.value, currency)}
              {...(note === '' ? {} : { note })}
            />
          </Pressable>
        )
      })}
    </Card>
  )
}

/** One account, or the holdings that are in none. */
function AccountScreen() {
  const { t, locale } = useI18n()
  const wayOut = useWayOut()
  const { id } = useLocalSearchParams<{ id?: string }>()
  const scope = scopeOf(id)
  const query = useAccountQuery(scope)
  const { data } = query
  if (data === undefined || scope === null) {
    return (
      <>
        <Stack.Screen options={{ title: t.holdings.account, ...wayOut }} />
        {scope === null ? (
          <ScreenScroll>
            <Notice tone="alert">{t.common.failures['not-found']}</Notice>
          </ScreenScroll>
        ) : query.isLoading ? (
          <LoadingState label={t.common.loading} />
        ) : (
          <ErrorState query={query} />
        )}
      </>
    )
  }
  const { account, baseCurrency } = data
  const accounts = account === null ? [] : [account]
  const groups = inLanguage(data.groups, accounts, t, locale)
  const closed = data.closedGroups.flatMap(({ rows }) => rows)
  const title = account?.name ?? t.common.heldDirectly
  const about = account === null ? [] : aboutAccount(account, t, locale)
  const isEmpty = rowCount(groups) + closed.length === 0
  return (
    <>
      <Stack.Screen options={{ title, ...wayOut }} />
      <ScreenScroll onRefresh={() => query.refetch()}>
        <SavedCopy query={query} />
        <View style={{ gap: space.xs }}>
          <DisplayHeading title={title} />
          {about.length === 0 ? null : <Note>{about.join(' · ')}</Note>}
        </View>
        {isEmpty ? (
          <Card>
            <Note>{account?.archived ? t.accountPage.emptyArchived : t.accountPage.empty}</Note>
          </Card>
        ) : (
          <FiguresCard scope={scope} data={data} />
        )}
        {groups.map((group) => (
          <Rows key={group.key} title={group.title} rows={group.rows} currency={baseCurrency} />
        ))}
        {closed.length === 0 ? null : (
          <Rows title={t.holdings.closedSection} rows={closed} currency={baseCurrency} />
        )}
        {account?.archived ? null : (
          <Button
            label={t.holdings.addHolding}
            variant="quiet"
            onPress={() =>
              router.push(
                account === null ? '/holding-form' : `/holding-form?account=${account.id}`,
              )
            }
          />
        )}
        {account === null ? null : (
          <Button
            label={t.holdings.editAccount}
            variant="quiet"
            onPress={() => router.push(`/account-form?id=${account.id}`)}
          />
        )}
      </ScreenScroll>
    </>
  )
}
