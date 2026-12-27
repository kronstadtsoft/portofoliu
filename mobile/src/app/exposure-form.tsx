import { SECTOR_LABELS } from '@portfolio/shared'
import { useLocalSearchParams } from 'expo-router'
import { useMemo } from 'react'
import { View } from 'react-native'
import { useDraft } from '@/hooks/useDraft'
import { useHoldingExposureQuery } from '@/hooks/useLedger'
import { fill, useI18n } from '@/i18n'
import { BLANK_EXPOSURE, exposureDraftOf, exposureSave } from '@/lib/exposure'
import { useSession } from '@/lib/session'
import { ChoiceField } from '@/ui/ChoiceField'
import { EditorScreen, useWrite } from '@/ui/forms'
import { DisplayHeading, ErrorState, Field, LoadingState, Note } from '@/ui/primitives'
import { space } from '@/ui/theme'

export default function ExposureFormScreen() {
  const params = useLocalSearchParams<{ id?: string }>()
  const id = Number(params.id ?? 0)
  // Another holding opened in the same sheet starts over, with its own text and no error.
  return <ExposureForm key={id} id={id} />
}

function ExposureForm({ id }: { readonly id: number }) {
  const { t, locale } = useI18n()
  const { api } = useSession()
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
  const { draft, opened, update, read } = useDraft(BLANK_EXPOSURE, stored, exposureSave)
  const { busy, error, save, leave } = useWrite(draft)
  const words = t.exposure
  const allBorrowed = written.length > 0 && written.every(({ borrowed }) => borrowed)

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
          {allBorrowed ? <Note>{words.borrowed}</Note> : null}
          {written.map(({ field, options, borrowed }) => (
            <View key={field} style={{ gap: space.sm }}>
              {options === null ? (
                <Field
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
                  label={words.pick[field]}
                  none={words.notKnown}
                  value={draft[field]}
                  options={options}
                  onChange={(value) => update({ [field]: value })}
                  search={words.search}
                  noMatch={words.noMatch}
                  more={words.more}
                />
              )}
              {borrowed && !allBorrowed ? <Note>{words.borrowed}</Note> : null}
            </View>
          ))}
        </>
      )}
    </EditorScreen>
  )
}
