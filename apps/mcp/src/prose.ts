import { type LexicalDoc, lexicalFromText } from '@portfolio/shared'
import { asArray, asRecord } from './json'

const MAX_PROSE_LENGTH = 20_000

const HEADING_MARKS: Record<string, string> = { h1: '## ', h2: '## ', h3: '### ' }

const BLOCK_BREAK = '\n\n'

// Only the forms the member's own editor writes come back in: paragraphs, line breaks and
// `## ` or `### ` headings. Anything else an assistant sends is kept as the text it typed, so no
// link, embed or formatting reaches the ledger through this door.
const lexicalFromMarkdown = (markdown: string): LexicalDoc => lexicalFromText(markdown)

const inlineText = (node: Record<string, unknown>): string => {
  if (node['type'] === 'linebreak') {
    return '\n'
  }

  const text = node['text']

  if (typeof text === 'string') {
    return text
  }

  return asArray(node['children'])
    .map((child) => inlineText(asRecord(child) ?? {}))
    .join('')
}

const blockText = (node: Record<string, unknown>): readonly string[] => {
  const type = node['type']

  if (type === 'heading') {
    return [`${HEADING_MARKS[String(node['tag'])] ?? '## '}${inlineText(node)}`]
  }

  if (type === 'list') {
    return [
      asArray(node['children'])
        .map((item) => `- ${inlineText(asRecord(item) ?? {})}`)
        .join('\n'),
    ]
  }

  if (type === 'quote' || type === 'paragraph') {
    return [inlineText(node)]
  }

  return asArray(node['children']).flatMap((child) => blockText(asRecord(child) ?? {}))
}

/** The member's prose as the same plain Markdown subset this server accepts. */
const markdownFromLexical = (doc: unknown): string | null => {
  const root = asRecord(asRecord(doc)?.['root'])

  if (root === null) {
    return null
  }

  const text = blockText(root)
    .map((block) => block.trim())
    .filter((block) => block !== '')
    .join(BLOCK_BREAK)

  return text === '' ? null : text
}

export { lexicalFromMarkdown, MAX_PROSE_LENGTH, markdownFromLexical }
