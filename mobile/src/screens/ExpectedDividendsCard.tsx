import { router } from 'expo-router'
import { Pressable } from 'react-native'
import { fill, useI18n } from '@/i18n'
import { formatIsoDay } from '@/lib/format'
import type { CalendarData } from '@/lib/types'
import { Button, Card, Kicker, Note } from '@/ui/primitives'
import { Figure, useMoney } from '@/ui/returns'
import { space, TOUCH } from '@/ui/theme'

const LISTED = 10

/** Estimates from the past, apart from the member's own events so that nobody takes them for dates. */
export function ExpectedDividendsCard({
  dividends,
  currency,
}: NonNullable<CalendarData['expected']>) {
  const { t, locale } = useI18n()
  const money = useMoney()
  if (dividends.length === 0) {
    return null
  }
  return (
    <Card style={{ gap: space.sm }}>
      <Kicker>{t.calendar.expected}</Kicker>
      <Note>{t.calendar.expectedNote}</Note>
      {dividends.slice(0, LISTED).map(({ holdingId, name, day, amount }) => (
        <Pressable
          key={`${holdingId}-${day}`}
          accessibilityRole="button"
          accessibilityHint={t.calendar.expectedHint}
          onPress={() =>
            router.push({
              pathname: '/event-form',
              params: { date: day, dividend: String(holdingId), name },
            })
          }
          style={{ minHeight: TOUCH, justifyContent: 'center' }}
        >
          <Figure
            spoken={false}
            label={name}
            note={fill(t.calendar.around, { day: formatIsoDay(day, locale) })}
            value={money(amount, currency)}
          />
        </Pressable>
      ))}
      <Button label={t.activity.open} variant="quiet" onPress={() => router.push('/activity')} />
    </Card>
  )
}
