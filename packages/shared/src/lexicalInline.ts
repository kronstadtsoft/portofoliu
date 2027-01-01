/** The marks inside a line of a longer text: `**bold**`, `*italic*` and `[words](https://…)`. */

export type Node = Readonly<Record<string, unknown>>

export const BOLD = 1

export const ITALIC = 2

/** Text with the same marks and link. A line break is a run of its own. */
export interface Run {
  readonly text: string
  /** `BOLD`, `ITALIC`, their sum, or 0. */
  readonly format: number
  readonly url: string | null
}

const NEW_LINE = '\n'

const MARKS = [
  { bit: BOLD, sign: '**' },
  { bit: ITALIC, sign: '*' },
] as const

// A mark ends on the line it starts on. The bound keeps a long line of lone stars quick to read.
// A single star beside a letter or a digit is a star, as in 5*3*2.
const MARKED =
  /\[(?=\S)(?<words>[^[\]\n]{1,500})(?<=\S)\]\((?<url>https?:\/\/[^\s()]+(?:\([^\s()]*\)[^\s()]*)?)\)|\*\*(?=\S)(?<bold>.{0,2000}?\S)\*\*(?!\*)|(?<![\p{L}\p{N}*])\*(?=[^\s*])(?<italic>.{0,2000}?[^\s*])\*(?![\p{L}\p{N}*])/u

const webAddress = (value: unknown): string | null =>
  typeof value === 'string' && MARKED.exec(`[a](${value})`)?.groups?.['url'] === value
    ? value
    : null

/** The runs, with the neighbours that are alike put together. */
const joined = (runs: readonly Run[]): readonly Run[] => {
  const out: Run[] = []
  for (const run of runs) {
    const last = out.at(-1)
    if (run.text === '') {
      continue
    }
    if (
      last !== undefined &&
      last.format === run.format &&
      last.url === run.url &&
      last.text !== NEW_LINE &&
      run.text !== NEW_LINE
    ) {
      out[out.length - 1] = { ...last, text: last.text + run.text }
    } else {
      out.push(run)
    }
  }
  return out
}

const plainRuns = (text: string, format = 0, url: string | null = null): readonly Run[] =>
  text
    .split(NEW_LINE)
    .flatMap((line, at) => [
      ...(at === 0 ? [] : [{ text: NEW_LINE, format: 0, url: null }]),
      { text: line, format, url },
    ])

const withMark = (format: number, bit: number): number =>
  // biome-ignore lint/suspicious/noBitwiseOperators: the editor packs the marks of a text into one integer.
  format | bit

const marked = (text: string, format: number, url: string | null): readonly Run[] => {
  const runs: Run[] = []
  let rest = text
  for (let found = MARKED.exec(rest); found !== null; found = MARKED.exec(rest)) {
    const { words, url: to, bold, italic } = found.groups ?? {}
    const bit = bold === undefined ? (italic === undefined ? 0 : ITALIC) : BOLD
    runs.push(
      ...plainRuns(rest.slice(0, found.index), format, url),
      ...marked(words ?? bold ?? italic ?? '', withMark(format, bit), to ?? url),
    )
    rest = rest.slice(found.index + found[0].length)
  }
  return [...runs, ...plainRuns(rest, format, url)]
}

const has = (format: number, bit: number): boolean =>
  // biome-ignore lint/suspicious/noBitwiseOperators: the editor packs the marks of a text into one integer.
  (format & bit) !== 0

/** The runs with the space at their edges outside the marks, where the signs can hold them. */
const tightened = (runs: readonly Run[]): readonly Run[] => {
  const pieces = runs.flatMap((run) =>
    run.text === NEW_LINE ? [run] : run.text.split(/(\s+)/u).map((text) => ({ ...run, text })),
  )
  const isSpace = ({ text }: Run) => text !== NEW_LINE && text.trim() === ''
  const solid = joined(pieces)
  return joined(
    solid.map((run, at) => {
      if (!isSpace(run)) {
        return run
      }
      const before = solid[at - 1]
      const after = solid[at + 1]
      return {
        text: run.text,
        // biome-ignore lint/suspicious/noBitwiseOperators: the editor packs the marks of a text into one integer.
        format: (before?.format ?? 0) & (after?.format ?? 0),
        url: before?.url === after?.url ? (before?.url ?? null) : null,
      }
    }),
  )
}

/** How many of the runs, from the first, the test holds for. */
const reach = (runs: readonly Run[], test: (run: Run) => boolean): number => {
  const end = runs.findIndex((run) => !test(run))
  return end === -1 ? runs.length : end
}

const signed = (runs: readonly Run[]): string => {
  const [first] = runs
  if (first === undefined) {
    return ''
  }
  if (first.url !== null) {
    const { url } = first
    const end = reach(runs, (run) => run.url === url)
    const words = runs.slice(0, end).map((run) => ({ ...run, url: null }))
    return `[${signed(words)}](${url})${signed(runs.slice(end))}`
  }
  // The mark that goes on for longer is the outer one.
  const [outer] = MARKS.map((mark) => ({
    ...mark,
    end: reach(runs, (run) => has(run.format, mark.bit) && run.url === null),
  }))
    .filter(({ end }) => end > 0)
    .sort((left, right) => right.end - left.end)
  if (outer === undefined) {
    return `${first.text}${signed(runs.slice(1))}`
  }
  const inner = runs.slice(0, outer.end).map((run) => ({ ...run, format: run.format - outer.bit }))
  return `${outer.sign}${signed(inner)}${outer.sign}${signed(runs.slice(outer.end))}`
}

const sameRuns = (left: readonly Run[], right: readonly Run[]): boolean =>
  JSON.stringify(tightened(left)) === JSON.stringify(tightened(right))

/** The runs as text, with their signs. */
export const textOfRuns = (runs: readonly Run[]): string => signed(tightened(runs))

/**
 * The runs of a text. Signs that would not read back the same, such as marks that cross, stay in it
 * as they were typed, so that a member never loses a character to them.
 */
export const runsOfText = (text: string): readonly Run[] => {
  const runs = tightened(marked(text, 0, null))
  return sameRuns(marked(textOfRuns(runs), 0, null), runs) ? runs : joined(plainRuns(text))
}

/** Whether the signs can hold every mark and link of the runs. */
export const signsHold = (runs: readonly Run[]): boolean =>
  // Text without marks is what somebody typed, whatever it will read as.
  runs.every(({ format, url }) => format === 0 && url === null) ||
  sameRuns(runsOfText(textOfRuns(runs)), runs)

const textNode = ({ text, format }: Run): Node =>
  text === NEW_LINE
    ? { type: 'linebreak', version: 1 }
    : { type: 'text', text, format, style: '', mode: 'normal', detail: 0, version: 1 }

/** The nodes that Payload's editor stores for the runs. */
export const nodesOfRuns = (runs: readonly Run[]): readonly Node[] => {
  const [first] = runs
  if (first === undefined) {
    return []
  }
  const { url } = first
  const end = url === null ? 1 : reach(runs, (run) => run.url === url)
  const nodes = runs.slice(0, end).map(textNode)
  return [
    ...(url === null
      ? nodes
      : [
          {
            type: 'link',
            children: nodes,
            direction: 'ltr',
            format: '',
            indent: 0,
            version: 3,
            fields: { linkType: 'custom', newTab: true, url },
          },
        ]),
    ...nodesOfRuns(runs.slice(end)),
  ]
}

export const asNode = (value: unknown): Node | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Node) : null

export const childNodes = (node: Node): readonly Node[] => {
  const children = node['children']
  return Array.isArray(children)
    ? (children as readonly unknown[]).flatMap((child): readonly Node[] => {
        const found = asNode(child)
        return found === null ? [] : [found]
      })
    : []
}

const urlOf = (node: Node): string | null =>
  node['type'] === 'link' || node['type'] === 'autolink'
    ? webAddress(asNode(node['fields'])?.['url'] ?? node['url'])
    : null

/** The runs of a stored block. Marks that have no sign here, such as underlining, are left out. */
export const runsOfNode = (node: Node, url: string | null = null): readonly Run[] =>
  joined(
    childNodes(node).flatMap((child): readonly Run[] => {
      if (child['type'] === 'linebreak') {
        return plainRuns(NEW_LINE)
      }
      const { text, format } = child
      return typeof text === 'string'
        ? // biome-ignore lint/suspicious/noBitwiseOperators: the editor packs the marks of a text into one integer.
          plainRuns(text, typeof format === 'number' ? format & (BOLD | ITALIC) : 0, url)
        : runsOfNode(child, urlOf(child) ?? url)
    }),
  )

const isAbsent = (value: unknown, usual: unknown): boolean => value === undefined || value === usual

/** Whether the children of a block hold nothing but what the signs can say. */
export const isSigned = (node: Node): boolean =>
  childNodes(node).every((child) => {
    switch (child['type']) {
      case 'linebreak':
        return true
      case 'text':
        return (
          [undefined, 0, BOLD, ITALIC, BOLD + ITALIC].includes(
            child['format'] as number | undefined,
          ) &&
          isAbsent(child['style'], '') &&
          isAbsent(child['mode'], 'normal')
        )
      case 'link':
      case 'autolink':
        return (
          urlOf(child) !== null &&
          childNodes(child).length > 0 &&
          childNodes(child).every(({ type }) => type === 'text') &&
          isSigned(child)
        )
      default:
        return false
    }
  }) && signsHold(runsOfNode(node))
