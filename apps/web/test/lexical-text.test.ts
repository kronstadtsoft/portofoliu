import {
  lexicalFromText,
  policySkeletonDoc,
  policySkeletonText,
  textFromLexical,
} from '@portfolio/shared'
import { describe, expect, it } from 'vitest'
import { isPlainLexical } from '../app/lib/lexical-text'

const text = (value: string, format = 0, style = '') => ({
  type: 'text',
  text: value,
  format,
  style,
  mode: 'normal',
  detail: 0,
  version: 1,
})

const paragraph = (...children: readonly unknown[]) => ({
  type: 'paragraph',
  children,
  direction: 'ltr',
  format: '',
  indent: 0,
  textFormat: 0,
  version: 1,
})

const heading = (tag: string, ...children: readonly unknown[]) => ({
  type: 'heading',
  tag,
  children,
  direction: 'ltr',
  format: '',
  indent: 0,
  version: 1,
})

const doc = (...children: readonly unknown[]) => ({
  root: { type: 'root', children, direction: 'ltr', format: '', indent: 0, version: 1 },
})

describe('isPlainLexical', () => {
  it('accepts an absent document', () => {
    expect(isPlainLexical(null)).toBe(true)
    expect(isPlainLexical(undefined)).toBe(true)
  })

  it('accepts an empty root and an empty paragraph', () => {
    expect(isPlainLexical(doc())).toBe(true)
    expect(isPlainLexical(doc(paragraph()))).toBe(true)
  })

  it('accepts paragraphs of unformatted text and line breaks', () => {
    expect(isPlainLexical(doc(paragraph(text('One.'), { type: 'linebreak' }, text('Two.'))))).toBe(
      true,
    )
  })

  it('refuses a text node carrying a format mark', () => {
    expect(isPlainLexical(doc(paragraph(text('Bold', 1))))).toBe(false)
  })

  it('refuses a text node carrying an inline style', () => {
    expect(isPlainLexical(doc(paragraph(text('Coloured', 0, 'color: red'))))).toBe(false)
  })

  it('accepts an h2 or h3 whose children are unformatted text', () => {
    expect(isPlainLexical(doc(heading('h2', text('Title'))))).toBe(true)
    expect(isPlainLexical(doc(heading('h3', text('Smaller'))))).toBe(true)
  })

  it('refuses a heading the round trip cannot reproduce', () => {
    expect(isPlainLexical(doc(heading('h1', text('Title'))))).toBe(false)
    expect(isPlainLexical(doc(heading('h2', text('Bold', 1))))).toBe(false)
    expect(isPlainLexical(doc(heading('h2')))).toBe(false)
    expect(
      isPlainLexical(doc(heading('h2', text('One'), { type: 'linebreak' }, text('Two')))),
    ).toBe(false)
  })

  it('refuses a paragraph whose only line would read back as a heading', () => {
    expect(isPlainLexical(doc(paragraph(text('## Purpose'))))).toBe(false)
    expect(isPlainLexical(doc(paragraph(text('### Detail'))))).toBe(false)
    expect(isPlainLexical(doc(paragraph(text('#not a heading'))))).toBe(true)
  })

  it('refuses lists, quotes and links', () => {
    expect(isPlainLexical(doc({ type: 'list', listType: 'bullet', children: [] }))).toBe(false)
    expect(isPlainLexical(doc({ type: 'quote', children: [text('Quoted')] }))).toBe(false)
    expect(
      isPlainLexical(doc(paragraph({ type: 'link', fields: {}, children: [text('here')] }))),
    ).toBe(false)
  })

  it('refuses an indented or aligned paragraph', () => {
    expect(isPlainLexical(doc({ ...paragraph(text('a')), indent: 1 }))).toBe(false)
    expect(isPlainLexical(doc({ ...paragraph(text('a')), format: 'center' }))).toBe(false)
  })

  it('refuses something that is not a Lexical document at all', () => {
    expect(isPlainLexical({ root: 'nope' })).toBe(false)
    expect(isPlainLexical('a string')).toBe(false)
  })
})

describe('lexicalFromText', () => {
  it('produces a document the plain check accepts', () => {
    expect(isPlainLexical(lexicalFromText('One.\n\nTwo.\nStill two.'))).toBe(true)
    expect(isPlainLexical(lexicalFromText(''))).toBe(true)
  })

  it('keeps a blank paragraph between two blocks', () => {
    const built = lexicalFromText('One.\n\n\n\nTwo.')
    expect(built.root.children).toHaveLength(3)
    expect(isPlainLexical(built)).toBe(true)
    expect(textFromLexical(built)).toBe('One.\n\n\n\nTwo.')
  })
})

describe('headings round-trip markdown-style', () => {
  it('round-trips a mixed document without loss', () => {
    for (const sample of [
      '## Purpose\n\nOne paragraph.',
      '## Purpose\n\nOne.\n\n### Detail\n\nTwo.\nStill two.',
      '## Purpose\n\n## Principles',
      '##\n\nNot a heading — nothing follows the hashes.',
      '## Purpose\nand more',
    ]) {
      expect(textFromLexical(lexicalFromText(sample))).toBe(sample)
      expect(isPlainLexical(lexicalFromText(sample))).toBe(true)
    }
  })
})

describe('the seeded methodology skeleton', () => {
  it('is a document the textarea editor can hold and give back unchanged', () => {
    const seeded = policySkeletonDoc()
    expect(isPlainLexical(seeded)).toBe(true)
    expect(textFromLexical(seeded)).toBe(policySkeletonText())
    expect(textFromLexical(lexicalFromText(textFromLexical(seeded)))).toBe(policySkeletonText())
  })
})
