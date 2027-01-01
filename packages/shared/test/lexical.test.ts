import { describe, expect, it } from 'vitest'
import { POLICY_SECTIONS, policySkeletonDoc } from '../src/index'
import { lexicalFromText, textFromLexical } from '../src/lexical'

const text = (value: string) => ({ type: 'text', text: value })

const doc = (...children: unknown[]) => ({ root: { type: 'root', children } })

const paragraph = (...children: unknown[]) => ({ type: 'paragraph', children })

const heading = (tag: string, ...children: unknown[]) => ({ type: 'heading', tag, children })

describe('textFromLexical', () => {
  it('keeps the text of an h1 as the top heading of the plain subset', () => {
    expect(textFromLexical(doc({ type: 'heading', tag: 'h1', children: [text('Title')] }))).toBe(
      '## Title',
    )
  })

  it('reads lists, quotes and nested blocks with their signs', () => {
    const listed = doc(
      { type: 'list', children: [{ type: 'listitem', children: [text('Moat')] }] },
      { type: 'quote', children: [text('Quoted')] },
      { type: 'layout', children: [{ type: 'paragraph', children: [text('Inside')] }] },
    )

    expect(textFromLexical(listed)).toBe('- Moat\n\n> Quoted\n\nInside')
  })

  it('is empty for anything that is not a document', () => {
    expect(textFromLexical(null)).toBe('')
    expect(textFromLexical({ root: 'nope' })).toBe('')
    expect(textFromLexical(doc())).toBe('')
    expect(textFromLexical(doc(paragraph()))).toBe('')
  })

  it('separates paragraphs with a blank line', () => {
    expect(textFromLexical(doc(paragraph(text('One.')), paragraph(text('Two.'))))).toBe(
      'One.\n\nTwo.',
    )
  })

  it('turns a line break into a single newline', () => {
    expect(textFromLexical(doc(paragraph(text('One.'), { type: 'linebreak' }, text('Two.'))))).toBe(
      'One.\nTwo.',
    )
  })

  it('joins the runs inside one paragraph', () => {
    expect(textFromLexical(doc(paragraph(text('Half '), text('and half.'))))).toBe('Half and half.')
  })

  it('reads an h2 and an h3 back with their prefixes', () => {
    expect(textFromLexical(doc(heading('h2', text('Purpose')), paragraph(text('Why.'))))).toBe(
      '## Purpose\n\nWhy.',
    )
    expect(textFromLexical(doc(heading('h3', text('Detail'))))).toBe('### Detail')
  })
})

describe('lexicalFromText', () => {
  it('writes one paragraph per blank-line-separated block', () => {
    const built = lexicalFromText('One.\n\nTwo.')
    expect(built.root.children).toHaveLength(2)
    expect(textFromLexical(built)).toBe('One.\n\nTwo.')
  })

  it('writes an empty paragraph for empty text, which reads back as empty', () => {
    const built = lexicalFromText('')
    expect(built.root.children).toHaveLength(1)
    expect(textFromLexical(built)).toBe('')
  })

  it('round-trips text without loss', () => {
    for (const sample of [
      'A single line.',
      'One.\n\nTwo.',
      'One.\nStill one.\n\nTwo.',
      'Punctuation — dashes, “quotes”, and 100% signs.',
      'One.\n\n\n\nTwo.',
      'One.\n\n\n\n\n\nTwo.',
      'One.\n\n\nTwo.',
      '## Thesis\n\nOne.\nStill one.',
      '### Risk',
    ]) {
      expect(textFromLexical(lexicalFromText(sample))).toBe(sample)
    }
  })

  it('normalises carriage returns and surrounding blank lines away', () => {
    expect(textFromLexical(lexicalFromText('\n\nOne.\r\n\r\nTwo.\n\n'))).toBe('One.\n\nTwo.')
  })

  it('writes a blank paragraph as a paragraph node with no children', () => {
    const [, blank] = lexicalFromText('One.\n\n\n\nTwo.').root.children
    expect(blank?.type).toBe('paragraph')
    expect(blank?.['children']).toEqual([])
  })

  it('round-trips a document that already holds an empty paragraph', () => {
    const stored = doc(paragraph(text('a')), paragraph(), paragraph(text('b')))
    expect(textFromLexical(stored)).toBe('a\n\n\n\nb')
    expect(textFromLexical(lexicalFromText(textFromLexical(stored)))).toBe('a\n\n\n\nb')
  })

  it('writes a prefixed line as a heading node', () => {
    const [node] = lexicalFromText('## Purpose').root.children as readonly Record<string, unknown>[]
    expect(node).toMatchObject({ type: 'heading', tag: 'h2' })
    const [smaller] = lexicalFromText('### Detail').root.children as readonly Record<
      string,
      unknown
    >[]
    expect(smaller).toMatchObject({ type: 'heading', tag: 'h3' })
  })

  it('leaves a prefix that heads a multi-line block as ordinary text', () => {
    const [node] = lexicalFromText('## Purpose\nand more').root.children as readonly Record<
      string,
      unknown
    >[]
    expect(node).toMatchObject({ type: 'paragraph' })
  })
})

describe('the seeded methodology skeleton', () => {
  it('opens every section with an h2 heading node', () => {
    const headings = policySkeletonDoc()
      .root.children.filter((node) => node.type === 'heading')
      .map((node) => node['tag'])
    expect(headings).toEqual(POLICY_SECTIONS.map(() => 'h2'))
  })
})
