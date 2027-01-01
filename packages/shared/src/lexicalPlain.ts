import { blocksOfNode, headingPrefixOf, PLAIN_HEADING_TAGS } from './lexical'
import { blockHolds } from './lexicalBlocks'
import { asNode, childNodes, isSigned, type Node, runsOfNode, textOfRuns } from './lexicalInline'

const unstyled = (node: Node): boolean =>
  ['', undefined].includes(node['format'] as string | undefined) &&
  [0, undefined].includes(node['indent'] as number | undefined)

const wordsOf = (node: Node): string =>
  runsOfNode(node)
    .map(({ text }) => text)
    .join('')

function isPlainBlock(node: Node): boolean {
  if (!unstyled(node)) {
    return false
  }
  switch (node['type']) {
    case 'paragraph':
      return isSigned(node) && headingPrefixOf(textOfRuns(runsOfNode(node))) === null
    case 'heading': {
      const words = wordsOf(node)
      return (
        PLAIN_HEADING_TAGS.some((tag) => tag === node['tag']) &&
        words !== '' &&
        !words.includes('\n') &&
        isSigned(node)
      )
    }
    case 'quote':
      return isSigned(node) && blocksOfNode(node).every(blockHolds)
    case 'list':
      return (
        ['bullet', 'number'].includes(String(node['listType'])) &&
        childNodes(node).every(
          (item) => item['type'] === 'listitem' && unstyled(item) && isSigned(item),
        ) &&
        blocksOfNode(node).every(blockHolds)
      )
    default:
      return false
  }
}

/** Whether a text with Markdown signs can hold the whole document, so that it can be edited as one. */
export function isPlainLexical(doc: unknown): boolean {
  if (doc === null || doc === undefined) {
    return true
  }
  const root = asNode(asNode(doc)?.['root'])
  return root?.['type'] === 'root' && childNodes(root).every(isPlainBlock)
}
