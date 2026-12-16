import {
  HEADING_PREFIXES,
  headingPrefixOf,
  PARAGRAPH_BREAK,
  PLAIN_HEADING_TAGS,
  type PlainHeadingTag,
} from '@portfolio/shared'

function asNode(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null
  }
  return value as Record<string, unknown>
}

function typeOf(node: Record<string, unknown>): string {
  const type = node['type']
  return typeof type === 'string' ? type : ''
}

function childrenOf(node: Record<string, unknown>): readonly Record<string, unknown>[] {
  const raw = node['children']
  if (!Array.isArray(raw)) {
    return []
  }
  return (raw as readonly unknown[]).flatMap((entry) => {
    const child = asNode(entry)
    return child === null ? [] : [child]
  })
}

function rootOf(doc: unknown): Record<string, unknown> | null {
  const root = asNode(asNode(doc)?.['root'])
  return root === null || typeOf(root) !== 'root' ? null : root
}

function isPlainText(node: Record<string, unknown>): boolean {
  if (typeOf(node) !== 'text') {
    return false
  }
  const format = node['format']
  const style = node['style']
  const mode = node['mode']
  return (
    (format === 0 || format === undefined) &&
    (style === '' || style === undefined) &&
    (mode === 'normal' || mode === undefined)
  )
}

function isPlainInline(node: Record<string, unknown>): boolean {
  return typeOf(node) === 'linebreak' || isPlainText(node)
}

function unstyledBlock(node: Record<string, unknown>): boolean {
  const format = node['format']
  const indent = node['indent']
  return (format === '' || format === undefined) && (indent === 0 || indent === undefined)
}

function plainTag(node: Record<string, unknown>): PlainHeadingTag | null {
  const tag = node['tag']
  return PLAIN_HEADING_TAGS.find((known) => known === tag) ?? null
}

function runsOf(node: Record<string, unknown>): string {
  return childrenOf(node)
    .map((child) => {
      if (typeOf(child) === 'linebreak') {
        return '\n'
      }
      const text = child['text']
      return typeof text === 'string' ? text : ''
    })
    .join('')
}

function isPlainParagraph(node: Record<string, unknown>): boolean {
  if (typeOf(node) !== 'paragraph' || !unstyledBlock(node)) {
    return false
  }
  if (!childrenOf(node).every(isPlainInline)) {
    return false
  }
  return headingPrefixOf(runsOf(node)) === null
}

function isPlainHeading(node: Record<string, unknown>): boolean {
  const tag = plainTag(node)
  if (typeOf(node) !== 'heading' || tag === null || !unstyledBlock(node)) {
    return false
  }
  const children = childrenOf(node)
  if (children.length === 0 || !children.every(isPlainText)) {
    return false
  }
  return !runsOf(node).includes('\n')
}

export function isPlainLexical(doc: unknown): boolean {
  if (doc === null || doc === undefined) {
    return true
  }
  const root = rootOf(doc)
  if (root === null) {
    return false
  }
  return childrenOf(root).every((node) => isPlainParagraph(node) || isPlainHeading(node))
}

function blockText(node: Record<string, unknown>): string {
  const tag = plainTag(node)
  if (typeOf(node) === 'heading' && tag !== null) {
    return `${HEADING_PREFIXES[tag]}${runsOf(node)}`
  }
  return runsOf(node)
}

export function lexicalToText(doc: unknown): string {
  const root = rootOf(doc)
  if (root === null) {
    return ''
  }
  return childrenOf(root)
    .filter((node) => typeOf(node) === 'paragraph' || isPlainHeading(node))
    .map(blockText)
    .join(PARAGRAPH_BREAK)
    .trim()
}

export { lexicalFromText as textToLexical } from '@portfolio/shared'
