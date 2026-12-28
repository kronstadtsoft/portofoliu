import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { counted, phrase, said, t } from '../i18n/text'
import { type Fit, LIST_FILES } from '../lib/list-files'
import { listInPages, type PageList } from '../lib/pdf-list'
import { FileField } from './form'

const MAX_PDF_BYTES = 20 * 1024 * 1024

const PROBLEMS = {
  size: phrase('That PDF is too large.'),
  locked: phrase('That PDF has a password. Save a copy without one, and choose that.'),
  unreadable: phrase('That PDF cannot be read.'),
  noList: phrase(
    'No list with the headings this import needs was found in that PDF. Download it as Excel or CSV, or give the PDF to a connected assistant, which can import it.',
  ),
} as const

type Reading =
  | { readonly state: 'none' | 'reading' }
  | { readonly state: 'read'; readonly list: PageList }
  | { readonly state: 'failed'; readonly problem: keyof typeof PROBLEMS }

interface Props {
  readonly label: string
  readonly hint: string
  readonly fitOf: Fit
  /** The place of the column of names among the headings of a list. */
  readonly nameColumn: (headings: readonly string[]) => number | undefined
}

/** Turns a PDF into the text of its list, or says why it cannot. */
async function read(
  file: File,
  { fitOf, nameColumn }: Props,
): Promise<PageList | keyof typeof PROBLEMS> {
  if (file.size > MAX_PDF_BYTES) {
    return 'size'
  }
  try {
    const { pagesOf } = await import('../lib/pdf-reader.client')
    return listInPages(await pagesOf(file), fitOf, nameColumn) ?? 'noList'
  } catch (error) {
    const name = error instanceof Error ? error.name : ''
    return name === 'PasswordException' ? 'locked' : name === 'TooManyPages' ? 'size' : 'unreadable'
  }
}

const isPdf = (file: File): boolean =>
  file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')

/**
 * The file of an import. A PDF is read in the browser, and its list goes into the box for a pasted
 * one, where the member can compare it with the statement. Other files are read by the server.
 */
export function ListFileField(props: Props) {
  const [reading, setReading] = useState<Reading>({ state: 'none' })
  const latest = useRef<File | null>(null)
  const filled = useRef('')
  const field = useRef<HTMLDivElement>(null)
  const [isReady, setReady] = useState(false)

  const choose = async (input: HTMLInputElement) => {
    const file = input.files?.[0] ?? null
    latest.current = file
    const box = input.form?.elements.namedItem('text')
    const isBox = box instanceof HTMLTextAreaElement
    // The list of another PDF must not be taken for the one of this file.
    if (isBox && filled.current !== '' && box.value === filled.current) {
      box.value = ''
    }
    input.setCustomValidity('')
    if (file === null || !isPdf(file)) {
      setReading({ state: 'none' })
      return
    }
    input.value = ''
    // Holds the form back until the list is there.
    input.setCustomValidity(t('Reading the PDF…'))
    setReading({ state: 'reading' })
    const list = await read(file, props)
    if (latest.current !== file) {
      return
    }
    input.setCustomValidity('')
    if (typeof list === 'string') {
      setReading({ state: 'failed', problem: list })
    } else if (isBox) {
      box.value = list.text
      filled.current = box.value
      setReading({ state: 'read', list })
    }
  }

  // A file chosen before the page was ready for it has had no change to hear of.
  const chooseEarly = useEffectEvent(() => {
    setReady(true)
    const input = field.current?.querySelector('input')
    if (input?.files?.length) {
      void choose(input)
    }
  })
  useEffect(() => chooseEarly(), [])

  return (
    <div ref={field}>
      <FileField
        label={props.label}
        name="file"
        accept={LIST_FILES}
        // Without scripts the browser would send a PDF like any other file.
        hint={
          isReady
            ? `${props.hint} ${t('A PDF is read in your browser, and the file is not sent.')}`
            : props.hint
        }
        onChange={({ currentTarget }) => choose(currentTarget)}
      />
      <p
        role="status"
        className={`text-sm empty:hidden ${reading.state === 'failed' ? 'text-down' : 'text-ink-soft'} mt-2`}
      >
        {reading.state === 'reading' ? t('Reading the PDF…') : null}
        {reading.state === 'failed' ? said(PROBLEMS[reading.problem]) : null}
        {reading.state === 'read'
          ? t(
              'Found {rows} in the PDF. They are in the box below: compare them with the statement, then check the list.',
              { rows: counted(reading.list.rows, 'row', 'rows') },
            )
          : null}
      </p>
      {reading.state === 'read' && reading.list.leftOut.length > 0 ? (
        <p className="mt-2 text-sm text-flag-ink">
          {t('Not read, because its headings are not the same: {headings}.', {
            headings: reading.list.leftOut.join('; '),
          })}
        </p>
      ) : null}
    </div>
  )
}
