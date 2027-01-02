import { toCurrencyCode } from '@portfolio/shared'
import type { Fit } from './list-files'
import { tabSeparated } from './tab-separated'

/** A run of text on a page, measured from its left and bottom edges. */
export interface Piece {
  readonly text: string
  readonly left: number
  readonly right: number
  readonly bottom: number
  readonly height: number
}

interface Span {
  readonly left: number
  readonly right: number
}

interface Cell extends Span {
  readonly text: string
}

interface Line {
  readonly cells: readonly Cell[]
  readonly bottom: number
  readonly height: number
  readonly page: number
}

// In heights of the text. A gap within a phrase is narrower than one between two columns, and
// runs of one line can stand a little higher or lower than each other.
const COLUMN_GAP = 0.6
const SPACE = 0.12
const SAME_LINE = 0.35
const NEXT_LINE = 1.35
const NEXT_HEADING = 1.7
const APART_FROM_LIST = 3

/** From this score on, the headings have what an import cannot do without. */
const FITS = 100

const HEADING_LINES = 3

const oneSpaced = (text: string): string => text.replace(/\s+/gu, ' ').trim()

// Kept between figures that cannot be told apart, so that the row is reported and not misread.
const APART = ' / '

/** What goes between two runs of one phrase. Two that meet in digits may be two figures. */
function jointOf(before: string, after: string, isSpaced: boolean): string {
  return /\d\s*$/u.test(before) && /^\s*[-+(]?[.,]?\d/u.test(after) ? APART : isSpaced ? ' ' : ''
}

function cellsOf(pieces: readonly Piece[]): readonly Cell[] {
  const cells: Cell[] = []
  for (const { text, left, right, height } of [...pieces].sort((a, b) => a.left - b.left)) {
    const last = cells.at(-1)
    const gap = last === undefined ? Number.POSITIVE_INFINITY : (left - last.right) / height
    if (last === undefined || gap > COLUMN_GAP) {
      cells.push({ text, left, right })
    } else {
      cells[cells.length - 1] = {
        text: `${last.text}${jointOf(last.text, text, gap > SPACE)}${text}`,
        left: last.left,
        right: Math.max(last.right, right),
      }
    }
  }
  return cells.map((cell) => ({ ...cell, text: oneSpaced(cell.text) }))
}

function linesOf(pieces: readonly Piece[], page: number): readonly Line[] {
  const lines: Piece[][] = []
  const shown = pieces.filter(({ text, height }) => text.trim() !== '' && height > 0)
  for (const piece of [...shown].sort((a, b) => b.bottom - a.bottom)) {
    const line = lines.at(-1)
    const [first] = line ?? []
    if (first !== undefined && first.bottom - piece.bottom <= first.height * SAME_LINE) {
      line?.push(piece)
    } else {
      lines.push([piece])
    }
  }
  return lines.map((line) => ({
    cells: cellsOf(line),
    bottom: line[0]?.bottom ?? 0,
    height: Math.max(...line.map(({ height }) => height)),
    page,
  }))
}

/** How far below one line the next one is, in heights of the text. */
const dropBetween = (above: Line, below: Line): number =>
  above.page === below.page
    ? (above.bottom - below.bottom) / Math.max(above.height, below.height)
    : Number.POSITIVE_INFINITY

const overlaps = (a: Span, b: Span): boolean => a.left < b.right && b.left < a.right

/** Two lines of headings as one, where `Average` stands above `price`. */
function stacked(above: readonly Cell[], below: readonly Cell[]): readonly Cell[] {
  const cells = [...above]
  for (const cell of below) {
    const at = cells.findIndex((other) => overlaps(other, cell))
    const over = cells[at]
    if (over === undefined) {
      cells.push(cell)
    } else {
      cells[at] = {
        text: `${over.text} ${cell.text}`,
        left: Math.min(over.left, cell.left),
        right: Math.max(over.right, cell.right),
      }
    }
  }
  return cells.sort((a, b) => a.left - b.left)
}

const textsOf = (cells: readonly Cell[]): readonly string[] => cells.map(({ text }) => text)

interface Heading {
  readonly cells: readonly Cell[]
  readonly text: string
  readonly score: number
  /** The first line under it. */
  readonly next: number
}

/** The headings that start at a line, in as many lines as make the most sense. */
function headingAt(lines: readonly Line[], at: number, fitOf: Fit): Heading | null {
  let best: Heading | null = null
  let cells: readonly Cell[] = []
  for (let next = at; next < at + HEADING_LINES; next += 1) {
    const line = lines[next]
    const above = lines[next - 1]
    if (line === undefined || (next > at && above && dropBetween(above, line) > NEXT_HEADING)) {
      break
    }
    // Headings have words. A line with a figure is already a row.
    if (line.cells.some(({ text }) => /^[^\p{L}]*\d[^\p{L}]*$/u.test(text))) {
      break
    }
    cells = next === at ? line.cells : stacked(cells, line.cells)
    if (cells.length > 1) {
      const text = tabSeparated(textsOf(cells))
      const score = fitOf(text)
      if (score >= FITS && score > (best?.score ?? 0)) {
        best = { cells, text, score, next: next + 1 }
      }
    }
  }
  return best
}

const isAtLeast = (heading: Heading | null, other: Heading): boolean =>
  heading !== null && heading.score >= other.score

/** A column as its cells show it, with the heading that names it. */
interface Band extends Span {
  readonly cells: readonly Cell[]
}

/** Whether a cell is a figure, with or without its currency, and not a name such as `3M`. */
const isFigure = ({ text }: Cell): boolean =>
  /^(?:\p{L}{3} )?[^\p{L}]*\d[^\p{L}]*(?: ?\p{L}{3})?$/u.test(text) &&
  !/\d\p{L}(?!\p{L})/u.test(text)

const isCurrency = ({ text }: Cell): boolean =>
  /^(?:\p{L}{0,2}\p{Sc}|lei|leu)$/iu.test(text) ||
  (/^[A-Z]{3}$/u.test(text) && toCurrencyCode(text) !== undefined)

const CURRENCY_HEADING = /currency|ccy|moned|valut/iu

/**
 * Where the columns are, by the cells of all rows. The narrow ones come first, so that a long name
 * that runs into the next column does not make one column of two.
 */
function bandsOf(lines: readonly Line[]): readonly Band[] {
  let bands: readonly Band[] = []
  const cells = lines.flatMap((line) => line.cells)
  for (const cell of cells.sort((a, b) => a.right - a.left - (b.right - b.left))) {
    const under = bands.filter((band) => overlaps(band, cell))
    const [only] = under
    if (under.length <= 1) {
      const band = {
        left: Math.min(cell.left, only?.left ?? cell.left),
        right: Math.max(cell.right, only?.right ?? cell.right),
        cells: [...(only?.cells ?? []), cell],
      }
      bands = [...bands.filter((other) => other !== only), band]
    }
  }
  return [...bands].sort((a, b) => a.left - b.left)
}

/** The place of the last heading that ends before a column starts, or -1. */
const headingBefore = (headings: readonly Cell[], { left }: Span): number =>
  headings.filter((heading) => heading.right <= left).length - 1

// Columns of figures that never have a currency.
const NO_AMOUNT =
  /quantity|qty|units|shares|volum|number|cantit|unit[aă][tț]i|ac[tț]iuni|date?\b|%/iu

/**
 * The column of each band: the place of its heading, or a half more for one that has no heading of
 * its own, such as a currency after an amount.
 *
 * A heading and its cells share a column, so where they overlap there is no doubt. A band between
 * two headings is under the first when it has figures, which stand at the right of their column,
 * and under the second when it has words, which stand at the left. Currencies that have no heading
 * of their own go with the figures next to them.
 */
function placesOf(headings: readonly Cell[], bands: readonly Band[]): readonly number[] {
  const over = bands.map((band) => {
    const above = headings.filter((heading) => overlaps(heading, band))
    const nearest = above.sort((a, b) => distance(a, band) - distance(b, band))[0]
    if (nearest !== undefined) {
      return headings.indexOf(nearest)
    }
    const before = headingBefore(headings, band)
    const beside = [before, before + 1].find((place) =>
      CURRENCY_HEADING.test(headings[place]?.text ?? ''),
    )
    return band.cells.every(isCurrency) ? (beside ?? null) : null
  })
  const ofCurrency = bands.map(
    (band, at) =>
      band.cells.every(isCurrency) && !CURRENCY_HEADING.test(headings[over[at] ?? -1]?.text ?? ''),
  )
  const taken = new Set(over.filter((_, at) => !ofCurrency[at]))
  const places = bands.map((band, at) => {
    const known = over[at]
    if (ofCurrency[at] || (known !== null && known !== undefined)) {
      return known ?? null
    }
    const before = headingBefore(headings, band)
    const isFigures = band.cells.filter(isFigure).length * 2 > band.cells.length
    const place = isFigures ? before : before + 1
    if (place < 0 || place >= headings.length || taken.has(place)) {
      return before + UNNAMED
    }
    taken.add(place)
    return place
  })
  return places.map((place, at) => {
    const band = bands[at]
    if (!ofCurrency[at] || band === undefined || (place !== null && !taken.has(place))) {
      return place ?? UNNAMED
    }
    const gapTo = (other: Band) => Math.max(other.left - band.right, band.left - other.right)
    const figures = bands.filter(
      (other, index) =>
        other.cells.some(isFigure) && !NO_AMOUNT.test(headings[places[index] ?? -1]?.text ?? ''),
    )
    // A sign can stand at the left edge of its column, far from the figure and close to another.
    const after = band.cells.every(({ text }) => /\p{Sc}$/u.test(text))
      ? figures.filter((other) => other.left >= band.right)
      : []
    const [nearest] = (after.length > 0 ? after : figures).sort((a, b) => gapTo(a) - gapTo(b))
    return places[nearest === undefined ? -1 : bands.indexOf(nearest)] ?? place ?? UNNAMED
  })
}

const UNNAMED = 0.5

/** Cells line up at the left, at the right or in the middle, so the closest of the three counts. */
const distance = (a: Span, b: Span): number =>
  Math.min(
    Math.abs(a.left - b.left),
    Math.abs(a.right - b.right),
    Math.abs(a.left + a.right - b.left - b.right) / 2,
  )

/** The cells of one row by the place of their column. */
type Row = Map<number, string>

interface Columns {
  readonly headings: readonly Cell[]
  readonly bands: readonly Band[]
  readonly places: readonly number[]
}

/**
 * The currency of each column of figures that shows only one, and maybe not in every row: many
 * statements print the sign beside the first amount and the sum.
 */
function currenciesOver({ bands, places }: Columns): ReadonlyMap<number, string> {
  const shown = new Map<number, Set<string>>()
  for (const [at, band] of bands.entries()) {
    const place = places[at] ?? -1
    const isBeside = bands.some((_, index) => index !== at && places[index] === place)
    if (isBeside && band.cells.every(isCurrency)) {
      shown.set(place, new Set([...(shown.get(place) ?? []), ...textsOf(band.cells)]))
    }
  }
  return new Map(
    [...shown].flatMap(([place, [only, ...others]]) =>
      only === undefined || others.length > 0 ? [] : [[place, only] as const],
    ),
  )
}

function placeOf({ bands, places }: Columns, cell: Cell): number {
  const under = bands.filter((band) => overlaps(band, cell))
  const near = (under.length === 0 ? [...bands] : under).sort(
    (a, b) => distance(a, cell) - distance(b, cell),
  )[0]
  return near === undefined ? -1 : (places[bands.indexOf(near)] ?? -1)
}

function rowOf(columns: Columns, { cells }: Line): Row {
  const row: Row = new Map()
  for (const cell of cells) {
    const place = placeOf(columns, cell)
    const covers = [columns.bands, columns.headings].some(
      (spans) => spans.filter((span) => overlaps(span, cell)).length > 1,
    )
    const text =
      covers && /^[\d.,\s-]+$/u.test(cell.text) ? cell.text.replaceAll(' ', APART) : cell.text
    const before = row.get(place)
    const joint = /\d/u.test(before ?? '') && /\d/u.test(text) ? APART : ' '
    row.set(place, before === undefined ? text : `${before}${joint}${text}`)
  }
  for (const [place, currency] of currenciesOver(columns)) {
    const figure = row.get(place) ?? ''
    if (/^[^\p{L}\p{Sc}]*\d[^\p{L}\p{Sc}]*$/u.test(figure)) {
      row.set(place, `${figure} ${currency}`)
    }
  }
  return row
}

// Gaps between lines that differ by less than this are the same gap.
const SAME_GAP = 0.1

/**
 * How many of the lines between two rows belong to the first of them. The widest gap divides them,
 * wherever in its row the document puts a name of several lines. Null when all gaps are the same,
 * as around the title of a group.
 */
function dividedAt(lines: readonly Line[]): number | null {
  const gaps = lines.slice(1).map((line, at) => dropBetween(lines[at] ?? line, line))
  const widest = Math.max(...gaps)
  return widest - Math.min(...gaps) < SAME_GAP ? null : gaps.indexOf(widest)
}

/**
 * An amount and its currency can stand so close that they look like one phrase. They are two cells
 * when the currency is under a heading of its own.
 */
function apartFromCurrency(headings: readonly Cell[], cell: Cell): readonly Cell[] {
  const heading = headings.find(({ text }) => CURRENCY_HEADING.test(text))
  const [, figure, word] = /^([^\p{L}]*\d[^\p{L}]*?) ?(\p{L}{3})$/u.exec(cell.text) ?? []
  if (heading === undefined || figure === undefined || word === undefined) {
    return [cell]
  }
  // Letters are about as wide as digits, and a heading leaves more room than the difference.
  const width = ((cell.right - cell.left) * word.length) / cell.text.length
  const amount = { text: figure, left: cell.left, right: cell.right - width * 1.5 }
  const currency = { text: word, left: cell.right - width, right: cell.right }
  return overlaps(heading, currency) && !overlaps(heading, amount) ? [amount, currency] : [cell]
}

/** A row with the place of its line in the document. */
interface PlacedRow {
  readonly row: Row
  readonly line: Line
}

/** The rows under a heading, each with all the lines of its name. */
function rowsUnder(
  headings: readonly Cell[],
  written: readonly Line[],
  name: number,
): readonly PlacedRow[] {
  const lines = written.map((line) => ({
    ...line,
    cells: line.cells.flatMap((cell) => apartFromCurrency(headings, cell)),
  }))
  const nameHeading = headings[name]
  // A figure alone is a row when its name stands on the lines above and below it.
  const isAlone = ({ cells: [only, ...others] }: Line) =>
    others.length === 0 &&
    only !== undefined &&
    nameHeading !== undefined &&
    isFigure(only) &&
    only.left > nameHeading.right
  const isRow = (line: Line) => line.cells.length > 1 || isAlone(line)
  const bands = bandsOf(lines.filter(isRow))
  const columns = { headings, bands, places: placesOf(headings, bands) }
  const places = lines.flatMap((line, at) => (isRow(line) ? [at] : []))
  const rows = places.map((at) =>
    rowOf(columns, lines[at] ?? { cells: [], bottom: 0, height: 0, page: 0 }),
  )
  const isName = ({ cells: [only] }: Line) =>
    only !== undefined &&
    /\p{L}/u.test(only.text) &&
    (placeOf(columns, only) === name || (nameHeading !== undefined && overlaps(nameHeading, only)))
  /** The words of the lines that follow each other closely, starting at the row itself. */
  const near = (from: readonly Line[]): string[] => {
    const end = from.findIndex(
      (line, at) =>
        at > 0 && (!isName(line) || Math.abs(dropBetween(from[at - 1] ?? line, line)) > NEXT_LINE),
    )
    return from.slice(1, end === -1 ? undefined : end).flatMap(({ cells }) => cells[0]?.text ?? [])
  }
  const join = (row: Row | undefined, before: readonly string[], after: readonly string[]) => {
    const words = [...before, row?.get(name) ?? '', ...after].join(' ').trim()
    if (row !== undefined && words !== '') {
      row.set(name, words)
    }
  }
  for (let index = 0; index <= places.length; index += 1) {
    const [from, to] = [places[index - 1] ?? 0, places[index] ?? lines.length]
    const between = lines.slice(from, to + 1)
    const [above, below] = [rows[index - 1], rows[index]]
    const kept =
      above === undefined ? -1 : below === undefined ? between.length : dividedAt(between)
    if (kept !== null) {
      join(above, [], near(between.slice(0, kept + 1)))
      join(below, near(between.slice(kept + 1).reverse()).reverse(), [])
    }
  }
  return rows.flatMap((row, index) => {
    const at = places[index] ?? -1
    const [line, own] = [lines[at], written[at]]
    const isNameless = line !== undefined && isAlone(line) && !row.has(name)
    return own === undefined || isNameless ? [] : [{ row, line: own }]
  })
}

const PAGE_NUMBER = /^(?:page|pagina|pag\.?) \d+(?:\D{1,6}\d+)?$/iu

// Rows have more, except in the smallest tables, and those do not come again word for word.
const MARGIN_CELLS = 3

/**
 * The lines without what each page repeats at its top or bottom, such as the name of the broker
 * and a page number. Such a line comes at the same height on several pages, with nothing else in
 * it than the number of the page, and stands alone on one of them.
 */
function withoutMargins(
  lines: readonly Line[],
  isHeading: (at: number) => boolean,
): readonly Line[] {
  const seen = new Map<string, { readonly pages: Set<number>; isAlone: boolean }>()
  // As it is, and with its numbers counted from the page.
  const keysOf = ({ cells, bottom, page }: Line) => {
    const text = textsOf(cells).join(' ')
    const numbered = text.replaceAll(
      /(?<![\d.,/-])\d+(?![\d.,/-])/gu,
      (number) => `p${Number(number) - page}`,
    )
    return [text, numbered].map((written) => `${Math.round(bottom)} ${written}`)
  }
  const isEdge = (line: Line, at: number) =>
    line.cells.length <= MARGIN_CELLS &&
    (lines[at - 1]?.page !== line.page || lines[at + 1]?.page !== line.page) &&
    !isHeading(at)
  for (const [at, line] of lines.entries()) {
    const gaps = [lines[at - 1], lines[at + 1]].map((other) =>
      other === undefined ? Number.POSITIVE_INFINITY : Math.abs(dropBetween(line, other)),
    )
    for (const key of isEdge(line, at) ? keysOf(line) : []) {
      const known = seen.get(key) ?? { pages: new Set(), isAlone: false }
      known.pages.add(line.page)
      known.isAlone ||= Math.min(...gaps) > APART_FROM_LIST
      seen.set(key, known)
    }
  }
  return lines.filter(
    (line, at) =>
      !isEdge(line, at) ||
      keysOf(line).every((key) => {
        const known = seen.get(key)
        return known === undefined || known.pages.size === 1 || !known.isAlone
      }),
  )
}

const CURRENCY_TITLE = /^(?:[\p{L} ]*\b(?:in|în|currency|moned[aă]|valut[aă]):? )?([A-Z]{3})$/u

/**
 * The currency that a title gives to the rows below it, such as `USD` or `Positions in GBP`, for
 * each line. A name can also end with a currency on its second line, close to the first.
 */
function currenciesBy(lines: readonly Line[]): ReadonlyMap<Line, string> {
  const by = new Map<Line, string>()
  let current: string | undefined
  for (const [at, line] of lines.entries()) {
    const [only] = line.cells
    const code = CURRENCY_TITLE.exec(only?.text ?? '')?.[1]
    const [above, below] = [lines[at - 1], lines[at + 1]]
    const endsName =
      above !== undefined &&
      above.cells.length > 1 &&
      dropBetween(above, line) + SAME_GAP <
        (below === undefined ? Number.POSITIVE_INFINITY : dropBetween(line, below))
    if (line.cells.length === 1 && !endsName && toCurrencyCode(code) !== undefined) {
      current = code
    }
    if (current !== undefined) {
      by.set(line, current)
    }
  }
  return by
}

/** One table: its headings, and the lines below them as far as they are in it. */
interface Section extends Heading {
  readonly lines: readonly Line[]
}

/** Two tables that stand side by side with the same headings, as two. Any other one stays one. */
function sideBySide(section: Section, fitOf: Fit): readonly Section[] {
  const half = section.cells.length / 2
  const texts = textsOf(section.cells)
  const [left, right] = [section.cells.slice(0, half), section.cells.slice(half)]
  const [end, start] = [left.at(-1), right[0]]
  if (
    half < 2 ||
    end === undefined ||
    start === undefined ||
    !Number.isInteger(half) ||
    texts.slice(half).some((title, at) => title !== texts[at])
  ) {
    return [section]
  }
  const middle = (end.right + start.left) / 2
  const text = tabSeparated(textsOf(left))
  const part = (cells: readonly Cell[], isIn: (cell: Cell) => boolean): Section => ({
    ...section,
    cells,
    text,
    score: fitOf(text),
    lines: section.lines.flatMap((line) => {
      const own = line.cells.filter(isIn)
      return own.length === 0 ? [] : [{ ...line, cells: own }]
    }),
  })
  return [part(left, ({ left: at }) => at < middle), part(right, ({ left: at }) => at >= middle)]
}

export interface PageList {
  readonly text: string
  readonly rows: number
  /** The headings of other tables that fit as well and are not in the text. */
  readonly leftOut: readonly string[]
}

// Two tables of the same kind differ by a column or two, and those of another kind by more.
const SAME_KIND = 10

/** The place of the currency that a title gives, after all other columns. */
const OF_GROUP = 1000

/**
 * The list in a document that has only places on a page: the table whose headings fit the import
 * best, as copied cells would be. Null when no table has the headings that the import needs.
 */
export function listInPages(
  pages: readonly (readonly Piece[])[],
  fits: Fit,
  nameColumn: (headings: readonly string[]) => number | undefined,
): PageList | null {
  const known = new Map<string, number>()
  const fitOf = (text: string): number => {
    const score = known.get(text) ?? fits(text)
    known.set(text, score)
    return score
  }
  const written = pages
    .flatMap((pieces, page) => linesOf(pieces, page))
    .filter(({ cells }) => !cells.some(({ text }) => PAGE_NUMBER.test(text)))
  const lines = withoutMargins(written, (at) => headingAt(written, at, fitOf) !== null)
  const headings: (Heading & { readonly at: number })[] = []
  for (let at = 0; at < lines.length; at += 1) {
    const heading = headingAt(lines, at, fitOf)
    // A title above the headings is not one of them, unless they need it.
    const isTitled =
      heading !== null &&
      lines[at]?.cells.length === 1 &&
      isAtLeast(headingAt(lines, at + 1, fitOf), heading)
    if (heading !== null && !isTitled) {
      headings.push({ ...heading, at })
      at = heading.next - 1
    }
  }
  const sections = headings.flatMap((heading, index) =>
    sideBySide({ ...heading, lines: lines.slice(heading.next, headings[index + 1]?.at) }, fitOf),
  )
  const most = Math.max(0, ...sections.map(({ score }) => score))
  const best = sections.find(({ score }) => score === most)
  if (best === undefined) {
    return null
  }
  const titles = textsOf(best.cells)
  const name = nameColumn(titles) ?? -1
  const currencies = titles.some((title) => CURRENCY_HEADING.test(title))
    ? new Map<Line, string>()
    : currenciesBy(lines)
  // The headings come again on each page, and for some brokers for each account.
  const rows = sections
    .filter(({ text }) => text === best.text)
    .flatMap(({ cells, lines: below }) => rowsUnder(cells, below, name))
    .map(({ row, line }) => {
      const currency = currencies.get(line)
      return currency === undefined ? row : new Map(row).set(OF_GROUP, currency)
    })
  const places = [
    ...new Set([...best.cells.keys(), ...rows.flatMap((row) => [...row.keys()])]),
  ].sort((a, b) => a - b)
  const others = sections.filter(
    ({ text, score }) => text !== best.text && score > most - SAME_KIND,
  )
  return {
    text: [
      tabSeparated(
        places.map((place) => (place === OF_GROUP ? 'Currency' : (titles[place] ?? ''))),
      ),
      ...rows.map((row) => tabSeparated(places.map((place) => row.get(place) ?? ''))),
    ].join('\n'),
    rows: rows.length,
    leftOut: [...new Set(others.map(({ cells }) => textsOf(cells).join(', ')))],
  }
}
