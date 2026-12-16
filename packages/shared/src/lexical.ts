const PLAIN_HEADING_TAGS = ['h2', 'h3'] as const

type PlainHeadingTag = (typeof PLAIN_HEADING_TAGS)[number]

const HEADING_PREFIXES: Record<PlainHeadingTag, string> = { h2: '## ', h3: '### ' }

const PARAGRAPH_BREAK = '\n\n'

// The two index signatures mirror Payload's generated rich-text field type. Without them
// this document is not assignable to a `policies.body`, and each caller needs a cast.
interface LexicalNode {
  readonly type: string
  readonly version: number
  readonly [field: string]: unknown
}

interface LexicalDoc {
  readonly root: {
    readonly type: 'root'
    readonly children: LexicalNode[]
    readonly direction: 'ltr' | null
    readonly format: ''
    readonly indent: 0
    readonly version: 1
  }
  readonly [field: string]: unknown
}

function headingPrefixOf(block: string): PlainHeadingTag | null {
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

function textNode(text: string): LexicalNode {
  return { type: 'text', text, format: 0, style: '', mode: 'normal', detail: 0, version: 1 }
}

function lineBreak(): LexicalNode {
  return { type: 'linebreak', version: 1 }
}

function heading(tag: PlainHeadingTag, text: string): LexicalNode {
  return {
    type: 'heading',
    tag,
    children: [textNode(text)],
    direction: 'ltr',
    format: '',
    indent: 0,
    version: 1,
  }
}

function paragraph(text: string): LexicalNode {
  const lines = text.split('\n')
  const children = lines.flatMap((line, index) =>
    index === 0 ? [textNode(line)] : [lineBreak(), textNode(line)],
  )
  return {
    type: 'paragraph',
    children: children.filter((child) => child['text'] !== ''),
    direction: 'ltr',
    format: '',
    indent: 0,
    textFormat: 0,
    textStyle: '',
    version: 1,
  }
}

function blockNode(text: string): LexicalNode {
  const tag = headingPrefixOf(text)
  return tag === null ? paragraph(text) : heading(tag, text.slice(HEADING_PREFIXES[tag].length))
}

function lexicalFromText(text: string): LexicalDoc {
  const normalised = text.replaceAll('\r\n', '\n').replaceAll('\r', '\n').trim()
  const blocks = normalised === '' ? [''] : normalised.split(PARAGRAPH_BREAK)
  return {
    root: {
      type: 'root',
      children: blocks.map(blockNode),
      direction: 'ltr',
      format: '',
      indent: 0,
      version: 1,
    },
  }
}

export type { LexicalDoc, LexicalNode, PlainHeadingTag }
export { HEADING_PREFIXES, headingPrefixOf, lexicalFromText, PARAGRAPH_BREAK, PLAIN_HEADING_TAGS }
