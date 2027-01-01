import { MAX_FUND_FILE_BYTES, SECTOR_LABELS } from '@portfolio/shared'
import { useLocalSearchParams } from 'expo-router'
import { useMemo, useState } from 'react'
import { View } from 'react-native'
import { useDraft } from '@/hooks/useDraft'
import { useHoldingExposureQuery } from '@/hooks/useLedger'
import { counted, fill, useI18n } from '@/i18n'
import {
  BLANK_EXPOSURE,
  type ExposureDraft,
  exposureDraftOf,
  exposureLeft,
  exposureSave,
  FORGET,
} from '@/lib/exposure'
import { formatNumber } from '@/lib/format'
import { useSession } from '@/lib/session'
import type { FundFileData } from '@/lib/types'
import { ChoiceField } from '@/ui/ChoiceField'
import { EditorScreen, useWrite } from '@/ui/forms'
import { Held, usePickFile } from '@/ui/listImport'
import { perRecord } from '@/ui/perRecord'
import {
  Button,
  DisplayHeading,
  ErrorState,
  Field,
  LoadingState,
  Note,
  Notice,
} from '@/ui/primitives'
import { space } from '@/ui/theme'

export default perRecord(ExposureFormScreen)

const NAMES_SHOWN = 5

/** Reads the list of everything the fund owns into the boxes below, where the member saves it. */
function FundFile({
  id,
  kept,
  contents,
  busy,
  reading,
  update,
}: {
  readonly id: number
  readonly kept: number
  readonly contents: string
  readonly busy: boolean
  readonly reading: ReturnType<typeof useWrite>
  readonly update: (patch: Partial<ExposureDraft>) => void
}) {
  const { t, locale } = useI18n()
  const { api } = useSession()
  const words = t.exposure.file
  const [fund, setFund] = useState<FundFileData['fund'] | null>(null)
  const pick = usePickFile(
    reading.refuse,
    (file) =>
      void reading.run(
        async () => {
          const read = await api.readFundFile(id, file, locale)
          setFund(read.fund)
          update({
            contents: read.contents,
            ...(read.sectors === null ? {} : { sectors: read.sectors }),
            ...(read.countries === null ? {} : { countries: read.countries }),
          })
        },
        { writes: false },
      ),
    MAX_FUND_FILE_BYTES,
    'fund',
  )
  const said =
    fund === null
      ? null
      : [
          fill(words.added, {
            count: counted(words.lines, fund.count),
            share: formatNumber(fund.share, 1, locale),
          }),
          ...(fund.sheet === null ? [] : [fill(words.sheet, { sheet: fund.sheet })]),
          ...fund.missing.map((field) => words.missing[field]),
          fund.kept === 0 ? words.noCompanies : counted(words.keeps, fund.kept),
          ...(fund.unknown.length === 0
            ? []
            : [
                fill(words.unknown, {
                  names: [
                    ...fund.unknown.slice(0, NAMES_SHOWN),
                    ...(fund.unknown.length > NAMES_SHOWN ? ['…'] : []),
                  ].join('; '),
                }),
              ]),
        ].join(' ')
  return (
    <View style={{ gap: space.sm }}>
      <Button
        label={reading.busy ? words.reading : words.read}
        variant="quiet"
        busy={reading.busy}
        disabled={busy}
        onPress={() => void pick()}
      />
      {reading.error === null ? null : <Notice tone="alert">{reading.error}</Notice>}
      {said === null ? <Note>{words.hint}</Note> : <Notice>{said}</Notice>}
      {kept === 0 || fund !== null ? null : contents === FORGET ? (
        <>
          <Note>{words.forgotten}</Note>
          <Button label={words.keep} variant="quiet" onPress={() => update({ contents: '' })} />
        </>
      ) : (
        <>
          <Note>{counted(words.kept, kept)}</Note>
          <Button
            label={words.forget}
            variant="quiet"
            disabled={busy || reading.busy}
            onPress={() => update({ contents: FORGET })}
          />
        </>
      )}
    </View>
  )
}

function ExposureFormScreen() {
  const params = useLocalSearchParams<{ id?: string }>()
  const id = Number(params.id ?? 0)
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
  const { draft, opened, held, update, read } = useDraft(
    BLANK_EXPOSURE,
    stored,
    exposureSave,
    exposureLeft,
  )
  const { busy, error, guard, save, leave } = useWrite(draft, held)
  const reading = useWrite({})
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
      guard={guard}
      // A save now would leave out the file that is being read.
      ready={opened !== null && !reading.busy}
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
          {/* An older server cannot read the file, and does not say how many companies it keeps. */}
          {data.isStock || data.kept === undefined ? null : (
            <FundFile
              id={id}
              kept={data.kept}
              contents={draft.contents}
              busy={busy || opened === null}
              reading={reading}
              update={update}
            />
          )}
          <Held busy={reading.busy}>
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
          </Held>
        </>
      )}
    </EditorScreen>
  )
}
