import { MAX_LIST_BYTES } from '@portfolio/shared'
import { phrase } from '../i18n/text'
import type { FormFailure } from './payload-errors'

const TOO_LONG = phrase('That file is too large.')

const NOT_TEXT = phrase(
  'That is not a CSV file. In Excel or Google Sheets, save the sheet as CSV first.',
)

/** `code` names the refusal for the phone, which has its own words for it. */
export const refused = (message: string, code?: string): FormFailure => ({
  ...(code === undefined ? {} : { code }),
  message,
  fields: {},
})

const UTF_16_MARKS = ['fffe', 'feff']

/** Reads a file as the text it holds: most lists are UTF-8, and older Excel writes others. */
function decoded(bytes: Uint8Array): string {
  const mark = [...bytes.slice(0, 2)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  if (UTF_16_MARKS.includes(mark)) {
    return new TextDecoder(mark === 'fffe' ? 'utf-16le' : 'utf-16be').decode(bytes)
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    // The byte that is `Ł` here is `£` in the Western files, and `Ł` never stands alone.
    return new TextDecoder('windows-1250').decode(bytes).replace(/(?<!\p{L})Ł(?!\p{L})/gu, '£')
  }
}

// Not trimmed: a list may start with an empty heading, which is a tab and nothing before it.
export const rawText = (form: FormData): string => String(form.get('text') ?? '')

/** The text of the chosen file, or else what was pasted. */
export async function listIn(form: FormData, empty: string): Promise<string | FormFailure> {
  const file = form.get('file')
  const chosen = file instanceof File && file.size > 0 ? file : null
  if ((chosen?.size ?? rawText(form).length) > MAX_LIST_BYTES) {
    return refused(TOO_LONG, 'import-too-large')
  }
  const text = chosen === null ? rawText(form) : decoded(await chosen.bytes())
  if (text.includes('\0')) {
    return refused(NOT_TEXT, 'import-not-text')
  }
  return text.trim() === '' ? refused(empty, 'import-empty') : text
}
