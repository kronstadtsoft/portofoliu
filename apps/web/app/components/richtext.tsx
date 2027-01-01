import type { ReactNode } from 'react'
import { SectionTitle } from './research-ui'

interface LexicalNode {
  readonly [key: string]: unknown
}

const IS_BOLD = 1
const IS_ITALIC = 2
const IS_STRIKETHROUGH = 4
const IS_UNDERLINE = 8
const IS_CODE = 16
const IS_SUBSCRIPT = 32
const IS_SUPERSCRIPT = 64

const SAFE_PROTOCOLS = ['http:', 'https:', 'mailto:']

function asNode(value: unknown): LexicalNode | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }
  return value as LexicalNode
}

function stringAt(node: LexicalNode, key: string): string {
  const value = node[key]
  return typeof value === 'string' ? value : ''
}

function childrenOf(node: LexicalNode): LexicalNode[] {
  const raw = node['children']
  if (!Array.isArray(raw)) {
    return []
  }
  const nodes: LexicalNode[] = []
  for (const entry of raw) {
    const child = asNode(entry)
    if (child !== null) {
      nodes.push(child)
    }
  }
  return nodes
}

function safeUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value === '') {
    return null
  }
  try {
    const url = new URL(value, 'https://relative.invalid')
    return SAFE_PROTOCOLS.includes(url.protocol) ? value : null
  } catch {
    return null
  }
}

function Children({ node }: { node: LexicalNode }) {
  return childrenOf(node).map((child, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: Lexical nodes carry no stable id and this tree is rendered read-only — it never reorders, so position is the identity.
    <Node key={index} node={child} />
  ))
}

function hasMark(format: number, mark: number): boolean {
  // biome-ignore lint/suspicious/noBitwiseOperators: Lexical packs every text mark into one integer, so masking is the only way to read them back.
  return (format & mark) !== 0
}

function marked(text: string, format: number): ReactNode {
  let content: ReactNode = text
  if (hasMark(format, IS_CODE)) {
    content = (
      <code className="rounded-sm bg-accent-wash px-1 py-px font-mono text-[0.88em]">
        {content}
      </code>
    )
  }
  if (hasMark(format, IS_STRIKETHROUGH)) {
    content = <s>{content}</s>
  }
  if (hasMark(format, IS_UNDERLINE)) {
    content = <u className="underline underline-offset-2">{content}</u>
  }
  if (hasMark(format, IS_ITALIC)) {
    content = <em>{content}</em>
  }
  if (hasMark(format, IS_BOLD)) {
    content = <strong className="font-semibold">{content}</strong>
  }
  if (hasMark(format, IS_SUBSCRIPT)) {
    content = <sub>{content}</sub>
  }
  if (hasMark(format, IS_SUPERSCRIPT)) {
    content = <sup>{content}</sup>
  }
  return content
}

function TextNode({ node }: { node: LexicalNode }) {
  const text = stringAt(node, 'text')
  if (text === '') {
    return null
  }
  const format = typeof node['format'] === 'number' ? node['format'] : 0
  return marked(text, format)
}

function HeadingNode({ node }: { node: LexicalNode }) {
  const tag = stringAt(node, 'tag')
  if (tag === 'h1' || tag === 'h2') {
    return (
      <h2 className="mt-7 mb-2 font-display text-xl font-medium tracking-tightest first:mt-0">
        <Children node={node} />
      </h2>
    )
  }
  return (
    <h3 className="mt-5 mb-1.5 font-display text-base font-medium tracking-tightest first:mt-0">
      <Children node={node} />
    </h3>
  )
}

function ListNode({ node }: { node: LexicalNode }) {
  const shared = 'my-3 space-y-1.5 pl-5 marker:text-ink-faint'
  if (stringAt(node, 'listType') === 'number') {
    const { start } = node
    return (
      <ol
        className={`list-decimal ${shared}`}
        start={typeof start === 'number' && start !== 1 ? start : undefined}
      >
        <Children node={node} />
      </ol>
    )
  }
  return (
    <ul className={`list-disc ${shared}`}>
      <Children node={node} />
    </ul>
  )
}

function LinkNode({ node }: { node: LexicalNode }) {
  const fields = asNode(node['fields'])
  const href = safeUrl(fields === null ? node['url'] : fields['url'])
  if (href === null) {
    return <Children node={node} />
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className="text-accent underline underline-offset-2 decoration-accent/40 hover:decoration-accent"
    >
      <Children node={node} />
    </a>
  )
}

function Node({ node }: { node: LexicalNode }): ReactNode {
  switch (stringAt(node, 'type')) {
    case 'text':
      return <TextNode node={node} />
    case 'linebreak':
      return <br />
    case 'tab':
      return <span className="inline-block w-6" />
    case 'horizontalrule':
      return <hr className="my-7 border-hairline" />
    case 'paragraph':
      return (
        <p className="my-3 leading-[1.72] first:mt-0 last:mb-0">
          <Children node={node} />
        </p>
      )
    case 'heading':
      return <HeadingNode node={node} />
    case 'quote':
      return (
        <blockquote className="my-4 border-l-2 border-accent/40 pl-4 text-ink-soft italic">
          <Children node={node} />
        </blockquote>
      )
    case 'list':
      return <ListNode node={node} />
    case 'listitem':
      return (
        <li className="leading-[1.72]">
          <Children node={node} />
        </li>
      )
    case 'link':
    case 'autolink':
      return <LinkNode node={node} />
    default:
      return <Children node={node} />
  }
}

export function isRichTextEmpty(value: unknown): boolean {
  const root = asNode(asNode(value)?.['root'])
  if (root === null) {
    return true
  }
  const nodes = childrenOf(root)
  if (nodes.length === 0) {
    return true
  }
  return nodes.every((node) => {
    const type = stringAt(node, 'type')
    return type === 'paragraph' && childrenOf(node).length === 0
  })
}

export function RichText({ value, className = '' }: { value: unknown; className?: string }) {
  const root = asNode(asNode(value)?.['root'])
  if (root === null || isRichTextEmpty(value)) {
    return null
  }
  return (
    <div className={`text-[15px] leading-relaxed text-ink ${className}`}>
      <Children node={root} />
    </div>
  )
}

export function ProseSection({
  title,
  value,
  className = '',
}: {
  title: string
  value: unknown
  className?: string
}) {
  if (isRichTextEmpty(value)) {
    return null
  }
  return (
    <section className={className}>
      <SectionTitle>{title}</SectionTitle>
      <RichText value={value} className="max-w-prose" />
    </section>
  )
}
