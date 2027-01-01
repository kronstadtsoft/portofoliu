import { fill, useI18n } from '@/i18n'
import { formatIsoDay, formatMoney } from '@/lib/format'
import type { ResearchDetailData } from '@/lib/types'
import { Card, Kicker, Note, Notice } from '@/ui/primitives'
import { Figure } from '@/ui/returns'
import { space } from '@/ui/theme'

/** Each value per share the member wrote for a company, the newest first, with the reason. */
export function ValueTimeline({
  timeline,
}: {
  readonly timeline: NonNullable<ResearchDetailData['timeline']>
}) {
  const { t, locale } = useI18n()
  const words = t.research
  const { revisions, currency, otherCurrency, streak, flagged, truncated } = timeline
  return (
    <Card style={{ gap: space.sm }}>
      <Kicker>{words.timeline}</Kicker>
      {flagged ? <Notice>{fill(words.tracking, { streak: String(streak) })}</Notice> : null}
      {revisions.length < 2 && !otherCurrency ? <Note>{words.notMoved}</Note> : null}
      {revisions.length < 2
        ? null
        : [...revisions]
            .reverse()
            .map(({ date, value, basis, reason }) => (
              <Figure
                key={`${date} ${value}`}
                label={formatIsoDay(date, locale)}
                note={[
                  reason ?? words.noReason,
                  ...(basis === 'ev' ? [words.fromScenarios] : []),
                ].join(' · ')}
                value={formatMoney(value, currency, { price: true, locale })}
              />
            ))}
      {otherCurrency ? <Note>{words.otherCurrency}</Note> : null}
      {truncated ? <Note>{words.timelineCut}</Note> : null}
    </Card>
  )
}
