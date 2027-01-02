/** The blocks of a longer text: paragraphs, headings, lists and quotes. */

export const PLAIN_HEADING_TAGS = ['h2', 'h3'] as const

export type PlainHeadingTag = (typeof PLAIN_HEADING_TAGS)[number]

export const HEADING_PREFIXES: Record<PlainHeadingTag, string> = { h2: '## ', h3: '### ' }

export const PARAGRAPH_BREAK = '\n\n'

export type BlockOf<Words> =
  | { readonly type: 'paragraph' | 'quote'; readonly text: Words }
  | { readonly type: 'heading'; readonly tag: PlainHeadingTag; readonly text: Words }
  /** `start` is the number of the first item, or null for a list with bullets. */
  | { readonly type: 'list'; readonly start: number | null; readonly items: readonly Words[] }

export type Block = BlockOf<string>

const ITEM = /^(?:[-*•]|(?<number>\d{1,3})[.)]) +(?<text>\S.*)$/u

// `> 20% margin` is a comparison, not somebody's words.
const QUOTED = /^>(?: ?(?![\d\s=.,+\-~%$€£])(?<text>.+))?$/u

const INDENT = '  '

export function headingPrefixOf(block: string): PlainHeadingTag | null {
  if (block.includes('\n')) {
    return null
  }
  for (const tag of PLAIN_HEADING_TAGS) {
    const prefix = HEADING_PREFIXES[tag]
    if (block.startsWith(prefix) && block.length > prefix.length) {
      return tag
    }
  }
  return null
}

const itemOf = (line: string) => {
  const { number, text } = ITEM.exec(line)?.groups ?? {}
  return text === undefined ? null : { number: number === undefined ? null : Number(number), text }
}

/** The block that a line starts. Inside a paragraph, a list with numbers starts only at 1. */
const opened = (line: string, first: boolean): Block => {
  const item = itemOf(line)
  if (item !== null && (first || item.number === null || item.number === 1)) {
    return { type: 'list', start: item.number, items: [item.text] }
  }
  const quoted = QUOTED.exec(line)?.groups?.['text']
  return quoted === undefined ? { type: 'paragraph', text: line } : { type: 'quote', text: quoted }
}

/** The list with the next line in it, or null when the line is not part of it. */
const longer = (list: Extract<Block, { type: 'list' }>, line: string): Block | null => {
  const { start, items } = list
  if (line.startsWith(INDENT)) {
    const more = line.slice(INDENT.length)
    const last = `${items.at(-1) ?? ''}${more.trim() === '' ? '' : `\n${more}`}`
    return { ...list, items: [...items.slice(0, -1), last] }
  }
  const item = itemOf(line)
  // Many write 1. before every item, and another number that is out of turn has to stay.
  const inTurn =
    start === null
      ? item?.number === null
      : item?.number === start + items.length || (item?.number === 1 && start === 1)
  return item !== null && inTurn ? { ...list, items: [...items, item.text] } : null
}

/** The block with the next line in it, or null when the line starts another one. */
const grown = (block: Block, line: string): Block | null => {
  switch (block.type) {
    case 'list':
      return longer(block, line)
    case 'quote': {
      const quoted = QUOTED.exec(line)
      return quoted === null
        ? null
        : { ...block, text: `${block.text}\n${quoted.groups?.['text'] ?? ''}` }
    }
    case 'paragraph':
      return opened(line, false).type === 'paragraph'
        ? { ...block, text: `${block.text}\n${line}` }
        : null
    default:
      return null
  }
}

/** A paragraph that is one line with the sign of a heading is that heading. */
const headed = (block: Block): Block => {
  const tag = block.type === 'paragraph' ? headingPrefixOf(block.text) : null
  return tag === null || block.type !== 'paragraph'
    ? block
    : { type: 'heading', tag, text: block.text.slice(HEADING_PREFIXES[tag].length) }
}

const blocksIn = (text: string): readonly Block[] => {
  const blocks: Block[] = []
  for (const line of text.split('\n')) {
    const last = blocks.at(-1)
    const more = last === undefined ? null : grown(last, line)
    if (more === null) {
      blocks.push(opened(line, last?.type !== 'paragraph'))
    } else {
      blocks[blocks.length - 1] = more
    }
  }
  return blocks.map(headed)
}

/** Lines that end one way, and nothing empty around them. */
export const normalText = (text: string): string =>
  text.replaceAll('\r\n', '\n').replaceAll('\r', '\n').trim()

/** A blank line ends a block, and a list or a quote also ends where its signs do. */
export const blocksOfText = (text: string): readonly Block[] =>
  normalText(text).split(PARAGRAPH_BREAK).flatMap(blocksIn)

export const textOfBlock = (block: Block): string => {
  switch (block.type) {
    case 'heading':
      return `${HEADING_PREFIXES[block.tag]}${block.text}`
    case 'list':
      return block.items
        .map((item, at) => {
          const sign = block.start === null ? '-' : `${block.start + at}.`
          return `${sign} ${item.replaceAll('\n', `\n${INDENT}`)}`
        })
        .join('\n')
    case 'quote':
      return block.text
        .split('\n')
        .map((line) => (line === '' ? '>' : `> ${line}`))
        .join('\n')
    default:
      return block.text
  }
}

/** Whether the text of a list or a quote reads back as that same block. */
export const blockHolds = (block: Block): boolean =>
  JSON.stringify(blocksIn(textOfBlock(block))) === JSON.stringify([block])
