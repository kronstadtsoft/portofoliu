import {
  type Block,
  type BlockOf,
  blocksOfText,
  HEADING_PREFIXES,
  headingPrefixOf,
  normalText,
  PARAGRAPH_BREAK,
  PLAIN_HEADING_TAGS,
  type PlainHeadingTag,
  textOfBlock,
} from './lexicalBlocks'
import {
  asNode,
  BOLD,
  childNodes,
  ITALIC,
  isSigned,
  type Node,
  nodesOfRuns,
  type Run,
  runsOfNode,
  runsOfText,
  textOfRuns,
} from './lexicalInline'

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

const element = (
  type: string,
  children: readonly Node[],
  more: Readonly<Record<string, unknown>> = {},
): LexicalNode => ({
  type,
  ...more,
  children,
  direction: 'ltr',
  format: '',
  indent: 0,
  version: 1,
})

const inlineNodes = (text: string): readonly Node[] => nodesOfRuns(runsOfText(text))

function blockNode(block: Block): LexicalNode {
  switch (block.type) {
    case 'heading':
      return element('heading', inlineNodes(block.text), { tag: block.tag })
    case 'list': {
      const start = block.start ?? 1
      return element(
        'list',
        block.items.map((item, at) =>
          element('listitem', inlineNodes(item), { value: start + at }),
        ),
        block.start === null
          ? { listType: 'bullet', tag: 'ul', start }
          : { listType: 'number', tag: 'ol', start },
      )
    }
    case 'quote':
      return element('quote', inlineNodes(block.text))
    default:
      return element('paragraph', inlineNodes(block.text), { textFormat: 0, textStyle: '' })
  }
}

/** The document that a text with Markdown signs stands for. */
function lexicalFromText(text: string): LexicalDoc {
  return {
    root: {
      type: 'root',
      children: blocksOfText(text).map(blockNode),
      direction: 'ltr',
      format: '',
      indent: 0,
      version: 1,
    },
  }
}

// The plain subset has no h1, so an h1 from elsewhere reads as the subset's top heading rather
// than losing its text, and anything below h3 reads as h3.
const headingTag = (tag: unknown): PlainHeadingTag => (tag === 'h1' || tag === 'h2' ? 'h2' : 'h3')

/** The blocks of a stored node, with the words of each as `wordsOf` gives them. */
function blocksWith<Words>(
  node: Node,
  wordsOf: (runs: readonly Run[]) => Words,
): readonly BlockOf<Words>[] {
  const text = () => wordsOf(runsOfNode(node))
  switch (node['type']) {
    case 'heading':
      return [{ type: 'heading', tag: headingTag(node['tag']), text: text() }]
    case 'paragraph':
      return [{ type: 'paragraph', text: text() }]
    case 'quote':
      return [{ type: 'quote', text: text() }]
    case 'list': {
      const { start } = node
      const numbered = node['listType'] === 'number'
      return [
        {
          type: 'list',
          start: numbered ? (typeof start === 'number' ? start : 1) : null,
          items: childNodes(node).map((item) => wordsOf(runsOfNode(item))),
        },
      ]
    }
    default:
      return childNodes(node).flatMap((child) => blocksWith(child, wordsOf))
  }
}

/** The blocks of a stored node, each text with its signs. */
const blocksOfNode = (node: Node): readonly Block[] => blocksWith(node, textOfRuns)

/** The text of one stored block with its signs, or null when it holds more than they can say. */
function signedText(node: Node): string | null {
  return isSigned(node) ? textOfRuns(runsOfNode(node)) : null
}

/** One stored piece of text with the signs for bold and italic. Its other marks are left out. */
function markedText(text: string, format: number): string {
  return textOfRuns(runsOfNode({ children: [{ type: 'text', text, format }] }))
}

/** Whether a member left a text of a stored document as it was. */
function isSameText(doc: unknown, text: string): boolean {
  return textFromLexical(doc) === normalText(text)
}

function blocksOfLexical(doc: unknown): readonly Block[] {
  const root = asNode(asNode(doc)?.['root'])
  return root === null ? [] : blocksOfNode(root)
}

/** The blocks of a stored document with their marks and links, for a screen that draws them. */
function drawnBlocks(doc: unknown): readonly BlockOf<readonly Run[]>[] {
  const root = asNode(asNode(doc)?.['root'])
  return root === null ? [] : blocksWith(root, (runs) => runs)
}

/**
 * The text `lexicalFromText` reads back to the same document, for any document it wrote; other
 * blocks come out as the nearest plain text.
 */
function textFromLexical(doc: unknown): string {
  return blocksOfLexical(doc).map(textOfBlock).join(PARAGRAPH_BREAK).trim()
}

export type { Block, BlockOf, LexicalDoc, LexicalNode, PlainHeadingTag, Run }
export {
  BOLD,
  blocksOfLexical,
  blocksOfNode,
  drawnBlocks,
  HEADING_PREFIXES,
  headingPrefixOf,
  ITALIC,
  isSameText,
  lexicalFromText,
  markedText,
  PARAGRAPH_BREAK,
  PLAIN_HEADING_TAGS,
  signedText,
  textFromLexical,
}
