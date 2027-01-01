import { type Href, router } from 'expo-router'
import { Pressable, Text, View } from 'react-native'
import { useAlertsQuery, useInvalidateLedger } from '@/hooks/useLedger'
import { fill, useI18n } from '@/i18n'
import { alertScreen } from '@/lib/alerts'
import { formatNumber } from '@/lib/format'
import { useSession } from '@/lib/session'
import type { AlertsPageData, FiredAlerts, WatchedSubject } from '@/lib/types'
import { AlertLines } from '@/ui/AlertsCard'
import { FiredAlert } from '@/ui/FiredAlert'
import { useWrite } from '@/ui/forms'
import { Button, Card, Kicker, Note, Notice } from '@/ui/primitives'
import { SheetScreen } from '@/ui/SheetScreen'
import { MAX_FONT_SCALE, space, TOUCH, useColors } from '@/ui/theme'

const NO_DRAFT = {}

type Writer = ReturnType<typeof useWrite>

export default function AlertsScreen() {
  const { t } = useI18n()
  const query = useAlertsQuery()
  return (
    <SheetScreen title={t.allAlerts.title} query={query}>
      {(data) => <Alerts data={data} />}
    </SheetScreen>
  )
}

const isBlank = ({ rows, unavailable }: FiredAlerts): boolean => rows.length === 0 && !unavailable

function Alerts({ data }: { readonly data: AlertsPageData }) {
  const { t } = useI18n()
  const { api } = useSession()
  const invalidate = useInvalidateLedger()
  const { busy, error, run, confirm } = useWrite(NO_DRAFT)
  const { inbox, cleared, watched, driftPoints, timeZone } = data

  const write = (change: () => Promise<unknown>) =>
    run(async () => {
      await change()
      await invalidate()
    })

  const clear = (ids: readonly number[]) => void write(() => api.acknowledgeAlerts(ids))

  if (watched.length === 0 && driftPoints === null && isBlank(inbox) && isBlank(cleared)) {
    return (
      <Card style={{ gap: space.sm }}>
        <Kicker>{t.allAlerts.none}</Kicker>
        <Note>{t.allAlerts.noneHint}</Note>
      </Card>
    )
  }
  return (
    <>
      {error === null ? null : <Notice tone="alert">{error}</Notice>}
      <Card style={{ gap: space.sm }}>
        <Kicker>{t.allAlerts.fired}</Kicker>
        {isBlank(inbox) ? <Note>{t.allAlerts.nothingNew}</Note> : null}
        <FiredList list={inbox} timeZone={timeZone} busy={busy} onClear={(id) => clear([id])} />
        {inbox.rows.length > 1 ? (
          <Button
            label={t.allAlerts.clearAll}
            variant="quiet"
            compact={true}
            disabled={busy}
            onPress={() => clear(inbox.rows.map(({ id }) => id))}
          />
        ) : null}
      </Card>
      <Card style={{ gap: space.md }}>
        <Kicker>{t.allAlerts.watching}</Kicker>
        {driftPoints === null ? null : (
          <View style={{ gap: space.sm }}>
            <Note>{fill(t.allAlerts.drift, { points: String(driftPoints) })}</Note>
            <Button
              label={t.allAlerts.changeTargets}
              variant="quiet"
              compact={true}
              onPress={() => router.push('/targets-form')}
            />
          </View>
        )}
        {watched.length === 0 && driftPoints === null ? (
          <Note>{t.allAlerts.nothingWatched}</Note>
        ) : null}
        {watched.map((subject) => (
          <Watched
            key={subject.key}
            subject={subject}
            timeZone={timeZone}
            busy={busy}
            onWrite={write}
            onConfirm={confirm}
          />
        ))}
      </Card>
      {isBlank(cleared) ? null : (
        <Card style={{ gap: space.sm }}>
          <Kicker>{t.allAlerts.cleared}</Kicker>
          <FiredList list={cleared} timeZone={timeZone} />
        </Card>
      )}
    </>
  )
}

function FiredList({
  list: { rows, more, unavailable },
  timeZone,
  busy = false,
  onClear,
}: {
  readonly list: FiredAlerts
  readonly timeZone: string
  readonly busy?: boolean
  readonly onClear?: (id: number) => void
}) {
  const { t, locale } = useI18n()
  return (
    <>
      {unavailable ? <Note>{t.allAlerts.unavailable}</Note> : null}
      {rows.map((alert) => (
        <FiredAlert
          key={alert.id}
          alert={alert}
          timeZone={timeZone}
          busy={busy}
          {...(onClear === undefined ? {} : { onClear: () => onClear(alert.id) })}
        />
      ))}
      {more > 0 ? <Note>{fill(t.summary.more, { n: formatNumber(more, 0, locale) })}</Note> : null}
    </>
  )
}

function Watched({
  subject: { name, to, unwatched, zoneStale, rows },
  timeZone,
  busy,
  onWrite,
  onConfirm,
}: {
  readonly subject: WatchedSubject
  readonly timeZone: string
  readonly busy: boolean
  readonly onWrite: (change: () => Promise<unknown>) => Promise<void>
  readonly onConfirm: Writer['confirm']
}) {
  const c = useColors()
  const { t } = useI18n()
  const screen = alertScreen(to)
  const waits = zoneStale && rows.some(({ rule }) => rule === 'enters-buy-zone')
  return (
    <View style={{ gap: space.sm }}>
      <Pressable
        accessibilityRole="link"
        disabled={screen === null}
        onPress={() => {
          if (screen !== null) {
            router.push(screen as Href)
          }
        }}
        style={{ minHeight: TOUCH, justifyContent: 'center' }}
      >
        <Text
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={{ fontSize: 15, fontWeight: '600', color: c.ink }}
        >
          {name}
        </Text>
      </Pressable>
      {unwatched === null ? null : <Note>{t.alerts.unwatched[unwatched]}</Note>}
      {waits ? <Note>{t.allAlerts.zoneStale}</Note> : null}
      <AlertLines
        rows={rows}
        subject={name}
        timeZone={timeZone}
        busy={busy}
        onWrite={onWrite}
        onConfirm={onConfirm}
      />
    </View>
  )
}
