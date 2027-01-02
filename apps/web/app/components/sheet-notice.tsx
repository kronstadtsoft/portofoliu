import { type SubmitEvent, useState } from 'react'
import { useSubmit } from 'react-router'
import { t } from '../i18n/text'
import { SHEET, type SheetRead } from '../lib/list-files'
import { SelectField } from './form'
import { Button, Notice, useBusy } from './ui'

/** Sends the file of an import again, for another of its sheets. */
type ReadSheet = (name: string, form: HTMLFormElement | null) => void

/**
 * Keeps the form that carried the file, since the steps after it carry only the text of one sheet.
 * Without scripts nothing is kept, and the member pastes the cells of another sheet.
 */
export function useSheets(answered: SheetRead | null): {
  /** The sheet that was read last, also after a step whose answer does not name it. */
  readonly sheet: SheetRead | null
  readonly keep: (event: SubmitEvent<HTMLFormElement>) => void
  readonly readSheet: ReadSheet | null
} {
  const submit = useSubmit()
  const [kept, setKept] = useState<FormData | null>(null)
  const [seen, setSeen] = useState(answered)
  const [sheet, setSheet] = useState(answered)
  if (answered !== null && answered !== seen) {
    setSeen(answered)
    setSheet(answered)
  }
  return {
    sheet,
    keep: ({ currentTarget }) => {
      const form = new FormData(currentTarget)
      const file = form.get('file')
      if (file instanceof File) {
        setKept(file.size > 0 ? form : null)
        setSheet(null)
      }
    },
    readSheet:
      kept === null
        ? null
        : (name, form) => {
            const again = new FormData()
            for (const [field, value] of kept) {
              again.append(field, value)
            }
            again.set(SHEET, name)
            // The one answer of the last step that is not about the columns of the other sheet.
            const account = form === null ? null : new FormData(form).get('account')
            if (account !== null) {
              again.set('account', account)
            }
            void submit(again, { method: 'post', encType: 'multipart/form-data' })
          },
  }
}

function SheetChoice({ sheet, readSheet }: { sheet: SheetRead; readSheet: ReadSheet }) {
  const busy = useBusy()
  const [name, setName] = useState(sheet.name)
  return (
    <div className="flex max-w-xl flex-wrap items-end gap-3">
      <div className="min-w-48 flex-1">
        <SelectField
          label={t('Sheet of the file')}
          // Not the field that the server reads: a check of another file must not ask for this sheet.
          name="otherSheet"
          value={name}
          onPick={setName}
          options={sheet.all.map((value) => ({ value, label: value, own: true as const }))}
        />
      </div>
      <Button
        type="button"
        variant="quiet"
        disabled={busy || name === sheet.name}
        onClick={({ currentTarget }) => readSheet(name, currentTarget.form)}
      >
        {t('Read this sheet')}
      </Button>
    </div>
  )
}

/** Says which sheet of a file was read, since the member may have meant another one. */
export function SheetNotice({
  sheet,
  readSheet,
}: {
  sheet: SheetRead | null
  readSheet: ReadSheet | null
}) {
  if (sheet === null) {
    return null
  }
  return readSheet === null ? (
    <Notice>
      {t('Read from the sheet “{sheet}”. To use another one, start over and paste its cells.', {
        sheet: sheet.name,
      })}
    </Notice>
  ) : (
    <SheetChoice key={sheet.name} sheet={sheet} readSheet={readSheet} />
  )
}
