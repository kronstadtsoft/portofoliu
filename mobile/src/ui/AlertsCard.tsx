import { type AlertRule, isPriceAlertRule, toCurrencyCode } from '@portfolio/shared'
import * as Crypto from 'expo-crypto'
import { useRef, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useInvalidateLedger } from '@/hooks/useLedger'
import { fill, useI18n } from '@/i18n'
import { LABELS } from '@/i18n/labels'
import { alertHistory, alertSentence, newAlert } from '@/lib/alerts'
import { readDecimal } from '@/lib/decimalMark'
import { formatMoney, formatNumber } from '@/lib/format'
import { usePushAlertsOn } from '@/lib/pushAlerts'
import { useSession } from '@/lib/session'
import type { AlertBoard, AlertRow } from '@/lib/types'
import { ChipWrap, CurrencyChips, DecimalField, useWrite } from './forms'
import { Button, Card, Chip, Kicker, Notice, type ViewHandle } from './primitives'
import { MAX_FONT_SCALE, space, useColors } from './theme'

const PRICE_RULES: readonly AlertRule[] = ['crosses-below', 'crosses-above', 'day-move-exceeds-pct']

const EMPTY = { threshold: '' }

/** Changes to alerts, each followed by a new read of the ledger. */
export function useAlertWrite() {
  const invalidate = useInvalidateLedger()
  const { busy, error, run, confirm } = useWrite(EMPTY)
  const thenRead = (change: () => Promise<unknown>) => async () => {
    await change()
    await invalidate()
  }
  return {
    busy,
    error,
    write: (change: () => Promise<unknown>) => void run(thenRead(change)),
    confirm: (title: string, message: string, change: () => Promise<unknown>) =>
      confirm(title, message, thenRead(change)),
  }
}

type AlertWriter = ReturnType<typeof useAlertWrite>

/** The price alerts on one note or holding, with the form that adds one. */
export function AlertsCard({
  board,
  subject,
  timeZone,
}: {
  readonly board: AlertBoard
  readonly subject: { readonly research: number } | { readonly holding: number }
  readonly timeZone: string
}) {
  const c = useColors()
  const { t, locale } = useI18n()
  const { api, session } = useSession()
  const pushed = usePushAlertsOn(session?.user.id)
  const writer = useAlertWrite()
  const { busy, error, write } = writer
  const [adding, setAdding] = useState(false)
  const addButton = useRef<ViewHandle>(null)
  const [rule, setRule] = useState<AlertRule>('crosses-below')
  const [threshold, setThreshold] = useState('')
  const [refused, setRefused] = useState<string | null>(null)
  // The currency is known once there is a price. Until then the member says which it is.
  const [chosen, setChosen] = useState(() => toCurrencyCode(board.currency) ?? 'EUR')
  const currency = board.price === null ? chosen : board.currency
  // One id for each alert, so adding it again after a lost answer makes no copy. Another alert
  // needs another id, because the server saves over the one that carries the same.
  const attempt = useRef({ alert: '', requestId: '' })

  const rules = board.hasZone ? [...PRICE_RULES, 'enters-buy-zone' as const] : PRICE_RULES

  function add() {
    const entry = readDecimal(threshold)
    const size = entry.kind === 'number' ? entry.value : 0
    if (rule !== 'enters-buy-zone' && size <= 0) {
      setRefused(t.alerts.badThreshold)
      return
    }
    const alert = newAlert(rule, size, { ...board, currency })
    if (alert === null) {
      setRefused(t.alerts.duplicate)
      return
    }
    setRefused(null)
    const written = JSON.stringify(alert)
    if (attempt.current.alert !== written) {
      attempt.current = { alert: written, requestId: Crypto.randomUUID() }
    }
    const { requestId } = attempt.current
    write(async () => {
      await api.createAlert({ ...alert, ...subject, active: true, requestId }, locale)
      attempt.current = { alert: '', requestId: '' }
      setThreshold('')
      setAdding(false)
    })
  }

  return (
    <Card style={{ gap: space.md }}>
      <View style={styles.heading}>
        <Kicker>{t.alerts.title}</Kicker>
        {board.unwatched === null ? (
          <Button
            label={adding ? t.common.cancel : t.alerts.add}
            variant="quiet"
            compact={true}
            onPress={() => {
              setRefused(null)
              setAdding((open) => !open)
            }}
          />
        ) : null}
      </View>

      <Text
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        style={{ fontSize: 13, lineHeight: 19, color: c.inkSoft }}
      >
        {board.unwatched === null
          ? pushed
            ? t.alerts.ledePhone
            : t.alerts.lede
          : t.alerts.unwatched[board.delisted ? 'delisted' : board.unwatched]}
      </Text>
      {error === null ? null : <Notice tone="alert">{error}</Notice>}

      {adding && board.unwatched === null ? (
        <View style={{ gap: space.sm }}>
          <ChipWrap>
            {rules.map((choice) => (
              <Chip
                key={choice}
                label={LABELS[locale].alertRule[choice]}
                selected={rule === choice}
                onPress={() => {
                  setRefused(null)
                  setRule(choice)
                }}
              />
            ))}
          </ChipWrap>
          {rule === 'enters-buy-zone' ? null : (
            <DecimalField
              label={isPriceAlertRule(rule) ? `${t.alerts.price} (${currency})` : t.alerts.percent}
              keepWith={addButton}
              value={threshold}
              onChangeText={(text) => {
                setRefused(null)
                setThreshold(text)
              }}
              placeholder={formatNumber(0, 2, locale)}
              error={refused}
              {...(board.price === null || !isPriceAlertRule(rule)
                ? {}
                : {
                    hint: fill(t.alerts.latest, {
                      price: formatMoney(board.price, board.currency, {
                        price: true,
                        locale,
                      }).trimEnd(),
                    }),
                  })}
            />
          )}
          {board.price === null && isPriceAlertRule(rule) ? (
            <CurrencyChips
              value={chosen}
              onChange={(code) => {
                setRefused(null)
                setChosen(code)
              }}
            />
          ) : null}
          {rule === 'enters-buy-zone' && refused !== null ? (
            <Notice tone="alert">{refused}</Notice>
          ) : null}
          <Button ref={addButton} label={t.alerts.add} busy={busy} onPress={add} />
        </View>
      ) : null}

      <AlertLines rows={board.rows} timeZone={timeZone} writer={writer} />
    </Card>
  )
}

/** Alerts with their two buttons. */
export function AlertLines({
  rows,
  subject,
  timeZone,
  writer: { busy, write, confirm },
}: {
  readonly rows: readonly AlertRow[]
  /** What they watch, read out with each button where the screen lists more than one. */
  readonly subject?: string
  readonly timeZone: string
  readonly writer: AlertWriter
}) {
  const { t } = useI18n()
  const { api } = useSession()
  return rows.map((alert) => (
    <AlertLine
      key={alert.id}
      alert={alert}
      subject={subject}
      timeZone={timeZone}
      busy={busy}
      onToggle={() => write(() => api.updateAlert(alert.id, { active: alert.paused }))}
      onRemove={() => confirm(t.common.delete, t.alerts.remove, () => api.deleteAlert(alert.id))}
    />
  ))
}

function AlertLine({
  alert,
  subject,
  timeZone,
  busy,
  onToggle,
  onRemove,
}: {
  readonly alert: AlertRow
  readonly subject: string | undefined
  readonly timeZone: string
  readonly busy: boolean
  readonly onToggle: () => void
  readonly onRemove: () => void
}) {
  const c = useColors()
  const { t, locale } = useI18n()
  const { obstacle } = alert
  const sentence = alertSentence(alert, t, locale)
  const spoken = subject === undefined ? sentence : `${subject}, ${sentence}`
  const toggle = alert.paused ? t.alerts.resume : t.alerts.pause
  return (
    <View style={[styles.line, { borderTopColor: c.hairline }]}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={{ fontSize: 14, color: alert.paused ? c.inkFaint : c.ink }}
        >
          {sentence}
        </Text>
        <Text
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={{ fontSize: 12, lineHeight: 17, color: c.inkFaint }}
        >
          {alertHistory(alert, timeZone, t, locale)}
        </Text>
        {obstacle === null ? null : (
          <Text
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={{ fontSize: 12, lineHeight: 17, color: c.flagInk }}
          >
            {fill(t.alerts.obstacle[obstacle.code], {
              written: obstacle.written,
              quote: obstacle.quote,
            })}
          </Text>
        )}
      </View>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        <Button
          label={toggle}
          accessibilityLabel={`${toggle}: ${spoken}`}
          variant="quiet"
          compact={true}
          disabled={busy}
          onPress={onToggle}
        />
        <Button
          label="×"
          accessibilityLabel={`${t.common.delete}: ${spoken}`}
          variant="quiet"
          compact={true}
          disabled={busy}
          onPress={onRemove}
        />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.md,
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: space.sm,
  },
})
