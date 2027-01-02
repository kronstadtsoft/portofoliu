import type { AccountScope, PortfolioReturn, ReturnFigures } from '@portfolio/shared'
import { useQueryClient } from '@tanstack/react-query'
import { router, useLocalSearchParams } from 'expo-router'
import { Pressable } from 'react-native'
import { useAccountQuery, useWholeReturnQuery } from '@/hooks/useLedger'
import { counted, fill, useI18n } from '@/i18n'
import { formatIsoDay, formatSignedPct } from '@/lib/format'
import { OverTimeCard } from '@/ui/OverTimeCard'
import { perRecord } from '@/ui/perRecord'
import { Button, Card, Kicker, Note, Notice } from '@/ui/primitives'
import { Figure, IndexCard, RATE_DIGITS, useMoney, useTone } from '@/ui/returns'
import { SheetScreen } from '@/ui/SheetScreen'
import { space, TOUCH } from '@/ui/theme'

const ROW = { minHeight: TOUCH, justifyContent: 'center' } as const

const openHolding = (id: number) => router.push(`/holding-transactions?id=${id}`)

function WholeCard({
  whole,
  currency,
  stale,
}: {
  readonly whole: ReturnFigures
  readonly currency: string
  readonly stale: number
}) {
  const { t, locale } = useI18n()
  const money = useMoney()
  const tone = useTone()
  const words = t.transactions
  const { rate, yearly, total, fees } = whole
  return (
    <Card style={{ gap: space.sm, paddingTop: space.sm }}>
      <Figure
        first={true}
        label={yearly ? words.perYear : words.whole}
        note={fill(yearly ? words.perYearNote : words.wholeNote, {
          day: formatIsoDay(whole.since, locale),
        })}
        value={rate === null ? '—' : formatSignedPct(rate, 1, locale)}
        color={tone(rate ?? 0, RATE_DIGITS)}
      />
      <Figure label={words.total} value={money(total, currency, true)} color={tone(total)} />
      <Figure
        label={t.wholeReturn.worth}
        {...(stale === 0 ? {} : { note: counted(t.wholeReturn.stale, stale) })}
        value={money(whole.value, currency)}
      />
      <Figure
        label={t.wholeReturn.bought}
        note={t.wholeReturn.boughtNote}
        value={money(whole.invested, currency)}
      />
      <Figure label={words.income} value={money(whole.income, currency)} />
      {fees === 0 ? null : <Figure label={words.fees} value={money(fees, currency)} />}
    </Card>
  )
}

function ByHolding({
  rows,
  currency,
}: {
  readonly rows: PortfolioReturn['counted']
  readonly currency: string
}) {
  const { t, locale } = useI18n()
  const money = useMoney()
  const tone = useTone()
  return (
    <Card style={{ gap: space.sm }}>
      <Kicker>{t.wholeReturn.byHolding}</Kicker>
      {rows.map(({ holdingId, name, rate, yearly, total, stale }) => {
        const pct = rate === null ? '—' : formatSignedPct(rate, 1, locale)
        const basis = `${pct} ${yearly ? t.wholeReturn.perYear : t.wholeReturn.inTotal}`
        return (
          <Pressable
            key={holdingId}
            accessibilityRole="button"
            onPress={() => openHolding(holdingId)}
            style={ROW}
          >
            <Figure
              spoken={false}
              label={name}
              note={stale ? `${basis} · ${t.common.stale}` : basis}
              value={money(total, currency, true)}
              color={tone(total)}
            />
          </Pressable>
        )
      })}
    </Card>
  )
}

function LeftOut({ rows }: { readonly rows: PortfolioReturn['leftOut'] }) {
  const { t } = useI18n()
  return rows.length === 0 ? null : (
    <Card style={{ gap: space.sm }}>
      <Kicker>{t.wholeReturn.notCounted}</Kicker>
      {rows.map(({ holdingId, name, gap }) => (
        <Pressable
          key={holdingId}
          accessibilityRole="button"
          accessibilityLabel={`${name}, ${t.wholeReturn.gap[gap]}`}
          onPress={() => openHolding(holdingId)}
          style={ROW}
        >
          <Figure spoken={false} label={name} note={t.wholeReturn.gap[gap]} value="›" />
        </Pressable>
      ))}
    </Card>
  )
}

function ImportButton() {
  const { t } = useI18n()
  return (
    <Button
      label={t.history.open}
      variant="quiet"
      onPress={() => router.push('/transactions-import')}
    />
  )
}

function Return({
  data,
  scope,
}: {
  readonly data: PortfolioReturn
  readonly scope: AccountScope | null
}) {
  const { t } = useI18n()
  const { whole, currency, counted: rows, leftOut, indexes } = data
  if (whole === null) {
    return (
      <>
        <Notice>{t.wholeReturn.empty}</Notice>
        <ImportButton />
        <LeftOut rows={leftOut} />
      </>
    )
  }
  return (
    <>
      <Note>
        {[
          counted(t.wholeReturn.countedRows, rows.length),
          leftOut.length === 0 ? '' : counted(t.wholeReturn.leftOutRows, leftOut.length),
          t.wholeReturn.basis,
        ]
          .filter(Boolean)
          .join(' ')}
      </Note>
      <WholeCard
        whole={whole}
        currency={currency}
        stale={rows.filter(({ stale }) => stale).length}
      />
      <OverTimeCard scope={scope} yearlyAbove={whole.yearly} />
      {indexes.length === 0 ? (
        <Note>{t.wholeReturn.noIndex}</Note>
      ) : (
        <IndexCard performance={{ currency, yearly: whole.yearly }} indexes={indexes} />
      )}
      <ByHolding rows={rows} currency={currency} />
      <LeftOut rows={leftOut} />
      <ImportButton />
    </>
  )
}

export default perRecord(ReturnScreen)

function ReturnScreen() {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const { account } = useLocalSearchParams<{ account?: string }>()
  const scope = account === undefined ? null : account === 'direct' ? account : Number(account)
  const { data: of } = useAccountQuery(scope)
  const name = of && (of.account?.name ?? t.common.heldDirectly)
  return (
    <SheetScreen
      title={name ? `${t.wholeReturn.title} · ${name}` : t.wholeReturn.title}
      query={useWholeReturnQuery(scope)}
      onRefresh={() => queryClient.invalidateQueries({ queryKey: ['whole-return'] })}
    >
      {(data) => <Return data={data} scope={scope} />}
    </SheetScreen>
  )
}
