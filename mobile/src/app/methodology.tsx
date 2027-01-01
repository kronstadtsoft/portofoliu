import { useQueryClient } from '@tanstack/react-query'
import { router } from 'expo-router'
import { Pressable } from 'react-native'
import { useMethodologyQuery } from '@/hooks/useLedger'
import { fill, useI18n } from '@/i18n'
import { LABELS } from '@/i18n/labels'
import { formatStamp } from '@/lib/format'
import { useSession } from '@/lib/session'
import type { MethodologyData, MethodologyDoc } from '@/lib/types'
import { useWrite } from '@/ui/forms'
import { hasText, Prose } from '@/ui/Prose'
import { Button, Card, DisplayHeading, Kicker, Note, Notice } from '@/ui/primitives'
import { Figure } from '@/ui/returns'
import { SheetScreen } from '@/ui/SheetScreen'
import { space, TOUCH } from '@/ui/theme'

const edit = (id: number) => router.push(`/methodology-form?id=${id}`)

function useStamp(timeZone: string) {
  const { t, locale } = useI18n()
  return (at: string | null): string =>
    at === null ? t.methodology.undated : formatStamp(at, timeZone, locale)
}

function Current({
  document,
  timeZone,
}: {
  readonly document: MethodologyDoc
  readonly timeZone: string
}) {
  const { t } = useI18n()
  const words = t.methodology
  const stamp = useStamp(timeZone)
  return (
    <>
      <DisplayHeading title={document.title} />
      <Note>{fill(words.current, { when: stamp(document.updatedAt) })}</Note>
      <Card>
        {hasText(document.body) ? <Prose value={document.body} /> : <Note>{words.empty}</Note>}
      </Card>
      <Button label={words.edit} onPress={() => edit(document.id)} />
      <Button
        label={words.history}
        variant="quiet"
        onPress={() => router.push(`/methodology-history?id=${document.id}`)}
      />
    </>
  )
}

function Others({
  documents,
  timeZone,
}: {
  readonly documents: readonly MethodologyDoc[]
  readonly timeZone: string
}) {
  const { t, locale } = useI18n()
  const stamp = useStamp(timeZone)
  return documents.length === 0 ? null : (
    <Card style={{ gap: space.sm }}>
      <Kicker>{t.methodology.others}</Kicker>
      {documents.map(({ id, title, status, updatedAt }) => {
        const note = `${LABELS[locale].policyStatus[status]} · ${stamp(updatedAt)}`
        return (
          <Pressable
            key={id}
            accessibilityRole="button"
            accessibilityLabel={`${title}, ${note}`}
            onPress={() => edit(id)}
            style={{ minHeight: TOUCH, justifyContent: 'center' }}
          >
            <Figure spoken={false} label={title} note={note} value="›" />
          </Pressable>
        )
      })}
    </Card>
  )
}

function Start({ another }: { readonly another: boolean }) {
  const { t } = useI18n()
  const words = t.methodology
  const { api } = useSession()
  const queryClient = useQueryClient()
  const { busy, error, run } = useWrite({})
  const start = (from: 'skeleton' | 'blank') =>
    void run(async () => {
      const { id } = await api.startMethodology(from)
      // The editor opens the document from this list.
      await queryClient.invalidateQueries({ queryKey: ['methodology'] })
      if (id !== null) {
        edit(id)
      }
    })
  return (
    <Card style={{ gap: space.md }}>
      <Kicker>{another ? words.another : words.nothing}</Kicker>
      <Note>{words.about}</Note>
      <Note>{words.versioned}</Note>
      <Note>{words.startSaves}</Note>
      {error === null ? null : <Notice tone="alert">{error}</Notice>}
      <Button label={words.skeleton} busy={busy} onPress={() => start('skeleton')} />
      <Button label={words.blank} variant="quiet" disabled={busy} onPress={() => start('blank')} />
    </Card>
  )
}

function Documents({ data }: { readonly data: MethodologyData }) {
  const { t } = useI18n()
  const { documents, timeZone } = data
  const current = documents.find(({ status }) => status === 'current')
  const others = documents.filter((one) => one !== current)
  return (
    <>
      {current === undefined ? null : <Current document={current} timeZone={timeZone} />}
      {current === undefined && others.length > 0 ? (
        <Notice>{t.methodology.noneCurrent}</Notice>
      ) : null}
      <Others documents={others} timeZone={timeZone} />
      {current === undefined ? (
        <Start another={others.length > 0} />
      ) : (
        <Note>{t.methodology.oneCurrent}</Note>
      )}
    </>
  )
}

export default function MethodologyScreen() {
  const { t } = useI18n()
  const query = useMethodologyQuery()
  return (
    <SheetScreen title={t.methodology.title} query={query}>
      {(data) => <Documents data={data} />}
    </SheetScreen>
  )
}
