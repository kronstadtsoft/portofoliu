import { MAX_LIST_BYTES, plainDecimal } from '@portfolio/shared'
import { t } from '../i18n/text'
import { attributeReader, type Tag, tagsIn, unescaped } from './markup'
import { tabSeparated } from './tab-separated'
import { openZip, type PartReader, TooMuchInZip, UnreadableZip } from './unzip.server'

/** One sheet of a workbook, or one table of a web page, as the text its cells would be copied as. */
export interface Sheet {
  readonly name: string
  readonly text: string
  /** Whether rows at its end are missing, so that it must not be used. */
  readonly isCut: boolean
}

const MAX_COLUMNS = 100

const MAX_ROWS = 20_000

/** Brokers send a handful. Each one is unpacked and read in full, so their number has an end. */
const MAX_SHEETS = 40

/** Of all the sheets together, since a few words can be repeated in every cell. */
const MAX_TEXT = MAX_SHEETS * MAX_LIST_BYTES

/** Pages are often laid out in tables, so the one with the list can come late. */
const MAX_TABLES = 200

/**
 * Collects the cells of one sheet. It stops taking them once the list is too long to be imported,
 * and leaves it too long, so that it is refused and never read in part.
 */
class Grid {
  readonly #rows: string[][] = []
  #row: string[] = []
  #length = 0
  readonly #most: number

  constructor(most = MAX_LIST_BYTES) {
    this.#most = most
  }

  get isFull(): boolean {
    return this.#length > this.#most || this.#rows.length >= MAX_ROWS
  }

  get column(): number {
    return this.#row.length
  }

  put(text: string, column = this.column): void {
    if (text !== '' && column < MAX_COLUMNS && !this.isFull) {
      while (this.column < column) {
        this.#row.push('')
      }
      this.#row[column] = text
      this.#length += text.length
    }
  }

  /** Leaves cells empty, also at the end of a row, where nothing tells them from no cells. */
  skip(cells: number): void {
    for (let left = cells; left > 0 && this.column < MAX_COLUMNS && !this.isFull; left -= 1) {
      this.#row.push('')
      this.#length += 1
    }
  }

  endRow(): void {
    if (this.#row.some((cell) => cell !== '')) {
      this.#rows.push(this.#row)
    }
    this.#row = []
  }

  get rows(): readonly (readonly string[])[] {
    this.endRow()
    return this.#rows
  }
}

/** A tab between columns, and every row as wide as the widest. One too long ends too long. */
function tabbed(rows: readonly (readonly string[])[], most = MAX_LIST_BYTES): string {
  const width = rows.reduce((widest, row) => Math.max(widest, row.length), 0)
  let text = ''
  for (const row of rows) {
    if (text.length > most) {
      break
    }
    const cells = Array.from({ length: width }, (_, at) => row[at] ?? '')
    text += `${text === '' ? '' : '\n'}${tabSeparated(cells)}`
  }
  return text
}

/** What the format of a cell says about its figure. */
interface Style {
  readonly isMoment: boolean
  readonly isPercent: boolean
  /** The words that the format shows beside the figure, most often its currency. */
  readonly beside: string
  /** How many digits a code such as 0700 is filled up to. */
  readonly digits: number
}

const isBuiltInMoment = (id: number): boolean =>
  (id >= 14 && id <= 22) ||
  (id >= 27 && id <= 36) ||
  (id >= 45 && id <= 47) ||
  (id >= 50 && id <= 58)

const isBuiltInPercent = (id: number): boolean => id === 9 || id === 10

const LITERALS = /"([^"]*)"|\\(.)|\[(?:\$([^\]-]*))?[^\]]*\]|([€£$])|./gsu

/**
 * The words in a format such as `#,##0.00 [$lei-418]`, `"$"#,##0.00` or `0.00 \E\U\R`. All of them
 * stay, since a currency that the app does not know must not pass for the member's own.
 */
function wordsBeside(code: string): string {
  const [positive = ''] = code.split(';')
  const shown = positive.replaceAll(
    LITERALS,
    (_, text, single, tagged, bare) => text ?? single ?? tagged ?? bare ?? ' ',
  )
  return /[\p{L}\p{Sc}]/u.test(shown) ? shown.replaceAll(/\s+/gu, ' ').trim() : ''
}

// The longest format that Excel takes.
const MAX_CODE = 255

function styleOf(id: number, code: string | undefined): Style {
  if (code === undefined) {
    return { isMoment: isBuiltInMoment(id), isPercent: isBuiltInPercent(id), beside: '', digits: 0 }
  }
  // Without words, locales and colours, and the padding that shows no character of its own.
  const bare = code.replaceAll(/"[^"]*"|\\.|\[(?!h+\]|m+\]|s+\])[^\]]*\]|_.|\*./giu, '')
  return {
    isMoment: /[dmyhs]/iu.test(bare) && !/general/iu.test(bare),
    isPercent: bare.includes('%'),
    beside: wordsBeside(code),
    digits: /^0+$/u.test(code) ? code.length : 0,
  }
}

// More than Excel itself allows.
const MAX_STYLES = 70_000

const formatId = attributeReader('numFmtId')
const formatCode = attributeReader('formatCode')

/** The styles of the cells, in the order that the cells number them. */
function stylesIn(xml: string): readonly Style[] {
  const codes = new Map<number, string>()
  const styles: Style[] = []
  const known = new Map<number, Style>()
  let within = ''
  for (const tag of tagsIn(xml)) {
    if (tag.name === 'numfmts' || tag.name === 'cellxfs') {
      within = tag.closes ? '' : tag.name
    } else if (within === 'numfmts' && tag.name === 'numfmt' && !tag.closes) {
      codes.set(Number(formatId(tag)), (formatCode(tag) ?? '').slice(0, MAX_CODE))
    } else if (within === 'cellxfs' && tag.name === 'xf' && !tag.closes) {
      const id = Number(formatId(tag) ?? 0)
      const style = known.get(id) ?? styleOf(id, codes.get(id))
      known.set(id, style)
      styles.push(style)
      if (styles.length > MAX_STYLES) {
        throw new TooMuchInZip('too many styles')
      }
    }
  }
  return styles
}

const DAY_MS = 86_400_000

const EPOCH_1900 = Date.UTC(1899, 11, 30)

const EPOCH_1904 = Date.UTC(1904, 0, 1)

const DAY_LENGTH = 'yyyy-mm-dd'.length

const CLOCK_END = 'yyyy-mm-ddThh:mm:ss'.length

/** The day and time that Excel keeps as a number of days, written so that it reads one way only. */
function momentOf(serial: number, epoch: number): string {
  const moment = new Date(epoch + Math.round((serial * DAY_MS) / 1000) * 1000)
  if (Number.isNaN(moment.getTime())) {
    return String(serial)
  }
  const iso = moment.toISOString()
  const day = iso.slice(0, DAY_LENGTH)
  const clock = iso.slice(DAY_LENGTH + 1, CLOCK_END)
  if (serial >= 0 && serial < 1) {
    return clock
  }
  return Number.isInteger(serial) ? day : `${day} ${clock}`
}

// Excel shows fifteen digits. The ones after them are noise, as in 0.30000000000000004.
const DIGITS = 15

/**
 * A figure as it is, with the mark that says so (see `EXACT` in `importTable.ts`): a list can also
 * have figures typed as text, and how those are written is a question of its own.
 */
function written(figure: number, { isPercent, beside, digits }: Style): string {
  const plain = plainDecimal(Number((isPercent ? figure * 100 : figure).toPrecision(DIGITS)))
  const exact = plain.includes('.') ? `=${plain}` : plain.padStart(digits, '0')
  return `${exact}${isPercent ? '%' : ''} ${beside}`.trim()
}

const ALPHABET = 26

/** The place of a column from a reference such as `AB12`, counted from 0. */
const columnOf = (reference: string | null): number | undefined => {
  const letters = /^[A-Z]{1,3}/u.exec(reference ?? '')?.[0]
  return letters === undefined
    ? undefined
    : [...letters].reduce((sum, letter) => sum * ALPHABET + letter.charCodeAt(0) - 64, 0) - 1
}

// How Excel keeps a character that XML does not allow, such as `_x000D_` for the end of a line.
const withoutCodes = (text: string): string =>
  text.replaceAll(/_x([\dA-F]{4})_/giu, (_, code: string) => {
    const character = String.fromCharCode(Number.parseInt(code, 16))
    return character < ' ' ? '' : character
  })

/** Gathers the words between `<t>` tags, without the reading aids that some languages carry. */
class Words {
  readonly #xml: string
  text = ''
  #from: number | null = null
  #aside = false

  constructor(xml: string) {
    this.#xml = xml
  }

  read(tag: Tag): void {
    if (tag.name === 'rph') {
      this.#aside = !(tag.closes || tag.empty)
    } else if (tag.name === 't' && !this.#aside) {
      if (tag.closes && this.#from !== null) {
        if (tag.from - this.#from + this.text.length > MAX_LIST_BYTES) {
          throw new TooMuchInZip('a text is too long')
        }
        this.text += withoutCodes(unescaped(this.#xml.slice(this.#from, tag.from)))
      }
      this.#from = tag.closes || tag.empty ? null : tag.to
    }
  }
}

function sharedIn(xml: string): readonly string[] {
  const shared: string[] = []
  let words = new Words(xml)
  for (const tag of tagsIn(xml)) {
    if (tag.name !== 'si') {
      words.read(tag)
    } else if (tag.closes || tag.empty) {
      shared.push(words.text)
      words = new Words(xml)
    }
  }
  return shared
}

interface Book {
  readonly shared: readonly string[]
  readonly styles: readonly Style[]
  readonly epoch: number
}

const PLAIN: Style = { isMoment: false, isPercent: false, beside: '', digits: 0 }

// A formula that was never worked out. Kept as text, so that its row is reported and not imported
// without the figure.
const NO_RESULT = '#N/A'

const typeOf = attributeReader('t')
const styleAt = attributeReader('s')
const placeOf = attributeReader('r')

function cellText(cell: Tag, value: string, { shared, styles, epoch }: Book): string {
  const type = typeOf(cell)
  if (type === 's') {
    const text = shared[Number(value)]
    if (text === undefined) {
      throw new UnreadableZip('a cell names a text that the file does not have')
    }
    return text
  }
  if (type === 'b') {
    return value === '1' ? 'TRUE' : 'FALSE'
  }
  if (type === 'd') {
    return value.replace(/^(\d{4}-\d{2}-\d{2})T/u, '$1 ')
  }
  const figure = Number(value)
  if (value === '' || (type !== null && type !== 'n') || !Number.isFinite(figure)) {
    return withoutCodes(value)
  }
  const style = styles[Number(styleAt(cell) ?? 0)] ?? PLAIN
  return style.isMoment ? momentOf(figure, epoch) : written(figure, style)
}

function gridOf(xml: string, book: Book, most: number): Grid {
  const grid = new Grid(most)
  let cell: Tag | null = null
  let words = new Words(xml)
  let from: number | null = null
  let text: string | null = null
  let hasFormula = false
  let next = 0
  for (const tag of tagsIn(xml)) {
    if (grid.isFull) {
      break
    }
    if (tag.name === 'row') {
      grid.endRow()
      next = 0
    } else if (tag.name === 'c') {
      if (!tag.closes) {
        cell = tag
        words = new Words(xml)
        text = null
        hasFormula = false
      }
      if (cell !== null && (tag.closes || tag.empty)) {
        const column = columnOf(placeOf(cell)) ?? next
        const hasNoResult = hasFormula && !text && typeOf(cell) !== 'str'
        const inline = typeOf(cell) === 'inlineStr' ? words.text : null
        grid.put((inline ?? (hasNoResult ? NO_RESULT : (text ?? ''))).trim(), column)
        next = column + 1
        cell = null
      }
    } else if (cell !== null && tag.name === 'v') {
      if (tag.empty) {
        text = ''
      } else if (tag.closes && from !== null) {
        if (tag.from - from > MAX_LIST_BYTES) {
          throw new TooMuchInZip('a value is too long')
        }
        text = cellText(cell, unescaped(xml.slice(from, tag.from)), book)
      }
      from = tag.closes ? null : tag.to
    } else if (cell !== null && tag.name === 'f') {
      hasFormula = true
    } else {
      words.read(tag)
    }
  }
  return grid
}

const linkId = attributeReader('Id')
const linkType = attributeReader('Type')
const linkTarget = attributeReader('Target')

interface Links {
  readonly byId: ReadonlyMap<string, string>
  readonly byType: ReadonlyMap<string, string>
}

/** The parts that a part of the file links to, by the name it has for each and by their type. */
async function linksOf(part: PartReader, path: string): Promise<Links> {
  const slash = path.lastIndexOf('/') + 1
  const [folder, name] = [path.slice(0, slash), path.slice(slash)]
  const byId = new Map<string, string>()
  const byType = new Map<string, string>()
  for (const tag of tagsIn((await part(`${folder}_rels/${name}.rels`)) ?? '')) {
    const target = tag.name === 'relationship' ? linkTarget(tag) : null
    if (target !== null) {
      // Each is an address, relative to the folder of the part or to the root of the file.
      const { pathname } = new URL(target, `file:///${folder}`)
      const linked = decodeURIComponent(pathname.slice(1))
      byId.set(linkId(tag) ?? '', linked)
      byType.set((linkType(tag) ?? '').replace(/^.*\//u, ''), linked)
    }
  }
  return { byId, byType }
}

const sheetName = attributeReader('name')
const sheetState = attributeReader('state')
const sheetLink = attributeReader('\\w+:id')
const startsIn1904 = attributeReader('date1904')

/** The visible sheets of an Excel file (.xlsx), each read up to just over `most` characters. */
export async function sheetsIn(
  bytes: Uint8Array,
  most = MAX_LIST_BYTES,
): Promise<readonly Sheet[]> {
  const part = openZip(bytes)
  const root = await linksOf(part, '')
  const path = root.byType.get('officeDocument') ?? 'xl/workbook.xml'
  const workbook = await part(path)
  if (workbook === null) {
    throw new UnreadableZip('not a workbook')
  }
  const links = await linksOf(part, path)
  const linked = async (type: string): Promise<string> =>
    (await part(links.byType.get(type) ?? '')) ?? ''
  const named = new Map<string, string>()
  let epoch = EPOCH_1900
  for (const tag of tagsIn(workbook)) {
    if (tag.name === 'workbookpr' && /^(?:1|true)$/iu.test(startsIn1904(tag) ?? '')) {
      epoch = EPOCH_1904
    }
    const target = tag.name === 'sheet' ? links.byId.get(sheetLink(tag) ?? '') : undefined
    if (target !== undefined && (sheetState(tag) ?? 'visible') === 'visible') {
      named.set(target, sheetName(tag) ?? '')
    }
  }
  const book: Book = {
    shared: sharedIn(await linked('sharedStrings')),
    styles: stylesIn(await linked('styles')),
    epoch,
  }
  const sheets: Sheet[] = []
  let read = 0
  for (const [target, name] of [...named].slice(0, MAX_SHEETS)) {
    if (read > MAX_TEXT) {
      throw new TooMuchInZip('the sheets are too long together')
    }
    const xml = await part(target)
    const grid = xml === null ? new Grid(most) : gridOf(xml, book, most)
    const sheet = { name, text: tabbed(grid.rows, most), isCut: grid.isFull }
    read += sheet.text.length
    sheets.push(sheet)
  }
  return sheets.filter(({ text }) => text !== '')
}

const columnSpan = attributeReader('colspan')
const rowSpan = attributeReader('rowspan')

/** Where a page starts a new line, in a character that no page has. */
const LINE = '\u0001'

const STARTS_LINE: ReadonlySet<string> = new Set(['br', 'div', 'p', 'li', 'ul', 'table', 'tr'])

/** A cell in one line. Figures from two lines stay apart, so that they are not read as one. */
function inOneLine(text: string): string {
  const lines = text
    .split(LINE)
    .map((line) => line.replaceAll(/\s+/gu, ' ').trim())
    .filter((line) => line !== '')
  return lines.join(lines.filter((line) => /\d/u.test(line)).length > 1 ? ' / ' : ' ')
}

/** Reads one table of a web page, whose cells may cover the ones to the right and below. */
class Table {
  readonly grid: Grid
  /** How many more rows each column is covered for. */
  readonly #covered: number[] = []
  #cell: { readonly tag: Tag; text: string } | null = null

  constructor(most: number) {
    this.grid = new Grid(most)
  }

  add(text: string): void {
    if (this.#cell !== null && this.#cell.text.length <= MAX_LIST_BYTES) {
      this.#cell.text += text
    }
  }

  open(tag: Tag): void {
    this.close()
    this.#pastCovered()
    this.#cell = { tag, text: '' }
  }

  close(): void {
    if (this.#cell === null) {
      return
    }
    const { tag, text } = this.#cell
    const column = this.grid.column
    const across = Math.min(Math.max(Number(columnSpan(tag)) || 1, 1), MAX_COLUMNS)
    const below = Math.min(Math.max(Number(rowSpan(tag)) || 1, 1), MAX_ROWS) - 1
    this.grid.skip(across)
    this.grid.put(inOneLine(unescaped(text)), column)
    for (let at = column; below > 0 && at < column + across; at += 1) {
      this.#covered[at] = below
    }
    this.#cell = null
  }

  endRow(): void {
    this.close()
    // A row is left at its own end and again at the start of the next one.
    if (this.grid.column > 0) {
      this.#pastCovered()
      this.grid.endRow()
    }
  }

  #pastCovered(): void {
    for (let left = this.#covered[this.grid.column] ?? 0; left > 0; ) {
      this.#covered[this.grid.column] = left - 1
      const before = this.grid.column
      this.grid.skip(1)
      left = this.grid.column === before ? 0 : (this.#covered[this.grid.column] ?? 0)
    }
  }
}

type Rows = readonly (readonly string[])[]

interface Cells {
  readonly rows: Rows
  readonly isCut: boolean
}

/**
 * Puts together the tables that are one list: some brokers repeat the headings for each account,
 * and others keep them in a table of their own above the rows.
 */
function joined(tables: readonly Cells[]): readonly Cells[] {
  const lists: { readonly heading: string; readonly width: number; rows: Rows; isCut: boolean }[] =
    []
  for (const { rows, isCut } of tables) {
    const [first = []] = rows
    const heading = first.join('\t')
    const same = first.length > 1 ? lists.find((list) => list.heading === heading) : undefined
    const above = lists.at(-1)
    if (same !== undefined) {
      same.rows = [...same.rows, ...rows.slice(1)]
      same.isCut ||= isCut
    } else if (above?.rows.length === 1 && above.width > 1 && above.width === first.length) {
      above.rows = [...above.rows, ...rows]
      above.isCut ||= isCut
    } else {
      lists.push({ heading, width: first.length, rows, isCut })
    }
  }
  return lists
}

/** Each table of a web page. Many brokers send one under the name of an Excel file (.xls). */
export function tablesIn(html: string, most = MAX_LIST_BYTES): readonly Sheet[] {
  const done: Table[] = []
  const open: Table[] = []
  let from = 0
  for (const tag of tagsIn(html)) {
    const table = open.at(-1)
    if (!(tag.closes && (tag.name === 'script' || tag.name === 'style'))) {
      table?.add(html.slice(from, tag.from))
    }
    from = tag.to
    if (STARTS_LINE.has(tag.name)) {
      table?.add(LINE)
    }
    if (tag.name === 'table' && !tag.closes && done.length + open.length < MAX_TABLES) {
      open.push(new Table(most))
    } else if (tag.name === 'table' && tag.closes) {
      done.push(...open.splice(-1))
      table?.endRow()
    } else if (tag.name === 'tr') {
      table?.endRow()
    } else if (tag.name === 'td' || tag.name === 'th') {
      if (tag.closes) {
        table?.close()
      } else {
        table?.open(tag)
      }
    }
  }
  const tables = [...done, ...open]
    .map(({ grid }) => ({ rows: grid.rows, isCut: grid.isFull }))
    .filter(({ rows }) => rows.length > 0)
  return joined(tables).map(({ rows, isCut }, at) => ({
    name: t('Table {number}', { number: at + 1 }),
    text: tabbed(rows, most),
    isCut,
  }))
}
