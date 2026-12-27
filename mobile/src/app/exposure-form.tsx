import { SECTOR_LABELS } from '@portfolio/shared'
import { useLocalSearchParams } from 'expo-router'
import { useMemo } from 'react'
import { useDraft } from '@/hooks/useDraft'
import { useHoldingExposureQuery } from '@/hooks/useLedger'
import { fill, useI18n } from '@/i18n'
import { type ExposureDraft, exposureDraftOf, exposureSave } from '@/lib/exposure'
import { useSession } from '@/lib/session'
import { ChoiceField } from '@/ui/ChoiceField'
import { EditorScreen, useWrite } from '@/ui/forms'
import { DisplayHeading, ErrorState, Field, LoadingState, Note } from '@/ui/primitives'

const BLANK: ExposureDraft = { sectors: '', countries: '' }

export default function ExposureFormScreen() {
  const { t, locale } = useI18n()
  const { api } = useSession()
  const params = useLocalSearchParams<{ id?: string }>()
  const id = Number(params.id ?? 0)
  const query = useHoldingExposureQuery(id)
  const { data } = query
  const written = data?.written ?? []
  const stored = useMemo(
    () =>
      data === undefined
        ? null
        : { draft: exposureDraftOf(data.written), updatedAt: data.updatedAt },
    [data],
  )
  const { draft, opened, update, read } = useDraft(BLANK, stored, (sent, from) =>
    exposureSave(sent, from, written),
  )
  const { busy, error, save, leave } = useWrite(draft)
  const words = t.exposure

  function handleSave() {
    save(read(), async (body) => {
      if (Object.keys(body).length > 0) {
        await api.saveHoldingExposure(id, body, opened?.updatedAt)
      }
      leave()
    })
  }

  return (
    <EditorScreen
      title={words.title}
      error={error}
      busy={busy}
      ready={opened !== null}
      onSave={handleSave}
    >
      {data === undefined ? (
        query.isLoading ? (
          <LoadingState label={t.common.loading} />
        ) : (
          <ErrorState query={query} />
        )
      ) : (
        <>
          <DisplayHeading title={data.name} />
          {written.some(({ options }) => options === null) ? (
            <Note>{data.isStock ? words.ledeStock : words.ledeFund}</Note>
          ) : null}
          {written.some(({ borrowed }) => borrowed) ? <Note>{words.borrowed}</Note> : null}
          {written.map(({ field, options }) =>
            options === null ? (
              <Field
                key={field}
                label={fill(words.share, { field: words.fields[field] })}
                value={draft[field]}
                onChangeText={(text) => update({ [field]: text })}
                hint={fill(words.hints[field], {
                  known: Object.values(SECTOR_LABELS[locale]).join(', '),
                })}
                multiline={true}
                autoCapitalize="words"
                autoCorrect={false}
              />
            ) : (
              <ChoiceField
                key={field}
                label={words.pick[field]}
                none={words.notKnown}
                value={draft[field]}
                options={options}
                onChange={(value) => update({ [field]: value })}
                search={words.search}
                noMatch={words.noMatch}
              />
            ),
          )}
        </>
      )}
    </EditorScreen>
  )
}
