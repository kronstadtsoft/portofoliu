import { useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Pressable } from 'react-native'
import { useMethodologyHistoryQuery } from '@/hooks/useLedger'
import { useI18n } from '@/i18n'
import { LABELS } from '@/i18n/labels'
import { formatStamp } from '@/lib/format'
import type { MethodologyHistory } from '@/lib/types'
import { hasText, Prose } from '@/ui/Prose'
import { perRecord } from '@/ui/perRecord'
import { Card, DisplayHeading, Note } from '@/ui/primitives'
import { Figure } from '@/ui/returns'
import { SheetScreen } from '@/ui/SheetScreen'
import { space, TOUCH } from '@/ui/theme'

export default perRecord(MethodologyHistoryScreen)

function Versions({ data }: { readonly data: MethodologyHistory }) {
  const { t, locale } = useI18n()
  const words = t.methodology
  const { document, versions, timeZone } = data
  const [open, setOpen] = useState<number | null>(null)
  return (
    <>
      <DisplayHeading title={document.title} />
      {versions.length < 2 ? <Note>{words.onlyOne}</Note> : null}
      {versions.map(({ id, title, status, body, savedAt }, at) => {
        const when = savedAt === null ? words.undated : formatStamp(savedAt, timeZone, locale)
        const note = [
          ...(at === 0 ? [words.now] : []),
          title,
          LABELS[locale].policyStatus[status],
        ].join(' · ')
        const shown = open === id
        return (
          <Card key={id} style={{ gap: space.md }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${when}, ${note}`}
              accessibilityState={{ expanded: shown }}
              onPress={() => setOpen(shown ? null : id)}
              style={{ minHeight: TOUCH, justifyContent: 'center' }}
            >
              <Figure
                first={true}
                spoken={false}
                label={when}
                note={note}
                value={shown ? '−' : '+'}
              />
            </Pressable>
            {shown ? hasText(body) ? <Prose value={body} /> : <Note>{words.empty}</Note> : null}
          </Card>
        )
      })}
    </>
  )
}

function MethodologyHistoryScreen() {
  const { t } = useI18n()
  const params = useLocalSearchParams<{ id?: string }>()
  const query = useMethodologyHistoryQuery(Number(params.id ?? 0))
  return (
    <SheetScreen title={t.methodology.history} query={query}>
      {(data) => <Versions data={data} />}
    </SheetScreen>
  )
}
