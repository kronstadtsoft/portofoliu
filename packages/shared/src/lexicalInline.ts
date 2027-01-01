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
// A single star beside a letter or a digit is a star, as in 5*3*2, and so is one that follows a
// bracket, as in (a)*(b)*(c).
const MARKED =
  /\[(?=\S)(?<words>[^[\]\n]{1,500})(?<=\S)\]\((?<url>https?:\/\/[^\s()]+(?:\([^\s()]*\)[^\s()]*)?)\)|\*\*(?=\S)(?<bold>.{0,2000}?\S)\*\*(?!\*)|(?<![\p{L}\p{N}*)\]%])\*(?=[^\s*])(?<italic>.{0,2000}?[^\s*])\*(?![\p{L}\p{N}*])/u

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
  const parts: (readonly Run[])[] = []
  let rest = text
  for (let found = MARKED.exec(rest); found !== null; found = MARKED.exec(rest)) {
    const { words, url: to, bold, italic } = found.groups ?? {}
    const bit = bold === undefined ? (italic === undefined ? 0 : ITALIC) : BOLD
    parts.push(
      plainRuns(rest.slice(0, found.index), format, url),
      marked(words ?? bold ?? italic ?? '', withMark(format, bit), to ?? url),
    )
    rest = rest.slice(found.index + found[0].length)
  }
  return [...parts.flat(), ...plainRuns(rest, format, url)]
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

/** Where the stretch of runs from this one on ends, for which the test holds. */
const endOf = (runs: readonly Run[], from: number, test: (run: Run) => boolean): number => {
  let end = from
  for (let run = runs[end]; run !== undefined && test(run); run = runs[end]) {
    end += 1
  }
  return end
}

// A long text has thousands of runs, so these go through them in a loop, not by calling themselves.
const signed = (runs: readonly Run[]): string => {
  let text = ''
  let at = 0
  for (let run = runs[at]; run !== undefined; run = runs[at]) {
    const { url, format } = run
    if (url !== null) {
      const end = endOf(runs, at, (next) => next.url === url)
      text += `[${signed(runs.slice(at, end).map((next) => ({ ...next, url: null })))}](${url})`
      at = end
      continue
    }
    if (format === 0) {
      text += run.text
      at += 1
      continue
    }
    // The mark that goes on for longer is the outer one.
    const [outer = { ...MARKS[0], end: at + 1 }] = MARKS.filter(({ bit }) => has(format, bit))
      .map((mark) => ({
        ...mark,
        end: endOf(runs, at, (next) => has(next.format, mark.bit) && next.url === null),
      }))
      .sort((left, right) => right.end - left.end)
    const inner = runs
      .slice(at, outer.end)
      .map((next) => ({ ...next, format: next.format - outer.bit }))
    text += `${outer.sign}${signed(inner)}${outer.sign}`
    at = outer.end
  }
  return text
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
  const nodes: Node[] = []
  let at = 0
  for (let run = runs[at]; run !== undefined; run = runs[at]) {
    const { url } = run
    const end = url === null ? at + 1 : endOf(runs, at, (next) => next.url === url)
    nodes.push(
      url === null
        ? textNode(run)
        : {
            type: 'link',
            children: runs.slice(at, end).map(textNode),
            direction: 'ltr',
            format: '',
            indent: 0,
            version: 3,
            fields: { linkType: 'custom', newTab: true, url },
          },
    )
    at = end
  }
  return nodes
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
