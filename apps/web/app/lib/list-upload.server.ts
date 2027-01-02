import { describeError, MAX_LIST_BYTES, MAX_WORKBOOK_BYTES } from '@portfolio/shared'
import { phrase } from '../i18n/text'
import { type Fit, SHEET, type SheetRead } from './list-files'
import { log } from './log.server'
import type { FormFailure } from './payload-errors'
import { TooMuchInZip } from './unzip.server'
import { type Sheet, sheetsIn, tablesIn } from './workbook.server'

const TOO_LONG = phrase(
  'That file is too large. A list can have 512 KB of text, also inside an Excel file, and an Excel file can have 2 MB. Leave out the rows or columns you do not need.',
)

const NOT_TEXT = phrase('That file cannot be read. Choose an Excel (.xlsx) or CSV file.')

const OLD_EXCEL = phrase(
  'That is an older Excel file, or one with a password. Open it in Excel or Google Sheets and save it as .xlsx, without a password.',
)

const PDF = phrase('This PDF was not read. Choose it again, or download the list as Excel or CSV.')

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

const startsWith = (bytes: Uint8Array, mark: readonly number[]): boolean =>
  mark.every((byte, at) => bytes[at] === byte)

const ZIP_MARK = [0x50, 0x4b, 0x03, 0x04]

const OLE_MARK = [0xd0, 0xcf, 0x11, 0xe0]

const PDF_MARK = [0x25, 0x50, 0x44, 0x46]

const WEB_PAGE =
  /^\s*(?:<\?xml[^>]*>\s*)?<(?:!doctype html|html|head|body|meta|title|table|style|script|div|center)\b/iu

// The Excel of 2003 could save a workbook as one XML file, also under the name `.xls`.
const EXCEL_2003 = /^\s*<\?xml[^>]*>[^<]*(?:<\?[^>]*>[^<]*)*<(?:\w+:)?Workbook\b/u

/** A list, and the sheet it comes from when the file has others that were not read. */
export interface List {
  readonly text: string
  readonly sheet: SheetRead | null
}

/** Why no list was read. A file with other sheets may hold the list in one of those. */
export type RefusedList = FormFailure & { readonly sheet?: SheetRead | null }

// The headings are looked for in the first rows only, and one sheet can be as long as a list.
const START_LENGTH = 20_000

/**
 * The one that was asked for, or else the one that fits best. Of two alike, the first, as a broker
 * puts the main list first.
 */
function bestOf(sheets: readonly Sheet[], fitOf: Fit, asked: string): List | RefusedList {
  const [first = { name: '', text: '', isCut: false }, ...others] = sheets
  let best = first
  let most = others.length === 0 ? 0 : fitOf(first.text.slice(0, START_LENGTH))
  for (const sheet of others) {
    const score = fitOf(sheet.text.slice(0, START_LENGTH))
    if (score > most) {
      best = sheet
      most = score
    }
  }
  if (asked !== '') {
    best = sheets.find(({ name }) => name === asked) ?? best
  }
  const all = sheets.map(({ name }) => name).filter((name) => name !== '')
  const sheet = others.length === 0 || best.name === '' ? null : { name: best.name, all }
  return best.isCut
    ? { ...refused(TOO_LONG, 'import-too-large'), sheet }
    : { text: best.text, sheet }
}

async function listOf(
  file: File,
  fitOf: Fit,
  most: number,
  asked: string,
): Promise<List | RefusedList> {
  const bytes = await file.bytes()
  if (startsWith(bytes, OLE_MARK)) {
    return refused(OLD_EXCEL, 'import-not-text')
  }
  if (startsWith(bytes, PDF_MARK)) {
    return refused(PDF, 'import-not-text')
  }
  if (bytes.byteLength > Math.max(MAX_WORKBOOK_BYTES, most)) {
    return refused(TOO_LONG, 'import-too-large')
  }
  if (startsWith(bytes, ZIP_MARK)) {
    try {
      return bestOf(await sheetsIn(bytes, most), fitOf, asked)
    } catch (error) {
      log('warn', 'a workbook could not be read', { detail: describeError(error) })
      return error instanceof TooMuchInZip
        ? refused(TOO_LONG, 'import-too-large')
        : refused(NOT_TEXT, 'import-not-text')
    }
  }
  const text = decoded(bytes)
  if (EXCEL_2003.test(text.slice(0, START_LENGTH))) {
    return refused(OLD_EXCEL, 'import-not-text')
  }
  return WEB_PAGE.test(text) ? bestOf(tablesIn(text, most), fitOf, asked) : { text, sheet: null }
}

/** The list in the chosen file, or else the one that was pasted. */
export async function listIn(
  form: FormData,
  empty: string,
  fitOf: Fit,
  most = MAX_LIST_BYTES,
): Promise<List | RefusedList> {
  const file = form.get('file')
  const chosen = file instanceof File && file.size > 0 ? file : null
  const list =
    chosen === null
      ? { text: rawText(form), sheet: null }
      : await listOf(chosen, fitOf, most, String(form.get(SHEET) ?? ''))
  if (!('text' in list)) {
    return list
  }
  if (list.text.length > most) {
    return refused(TOO_LONG, 'import-too-large')
  }
  if (list.text.includes('\0')) {
    return refused(NOT_TEXT, 'import-not-text')
  }
  return list.text.trim() === '' ? refused(empty, 'import-empty') : list
}
