import { describe, expect, it } from 'vitest'
import {
  lexicalFromText,
  policySkeletonDoc,
  policySkeletonText,
  textFromLexical,
} from '../src/index'
import { isPlainLexical } from '../src/lexicalPlain'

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

  it('accepts bold and italic text, and refuses any other mark', () => {
    for (const format of [1, 2, 3]) {
      expect(isPlainLexical(doc(paragraph(text('Marked', format), text(' and not'))))).toBe(true)
    }
    for (const format of [4, 8, 9, 16]) {
      expect(isPlainLexical(doc(paragraph(text('Marked', format))))).toBe(false)
    }
  })

  it('refuses marks that the signs cannot tell apart', () => {
    expect(isPlainLexical(doc(paragraph(text('half', 2), text('way'))))).toBe(false)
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

  const item = (...children: readonly unknown[]) => ({ type: 'listitem', children })
  const link = (url: unknown) =>
    paragraph({ type: 'link', fields: { url }, children: [text('here')] })

  it('accepts lists, quotes and web links', () => {
    expect(
      isPlainLexical(doc({ type: 'list', listType: 'bullet', children: [item(text('One'))] })),
    ).toBe(true)
    expect(isPlainLexical(doc({ type: 'quote', children: [text('Quoted')] }))).toBe(true)
    expect(isPlainLexical(doc(link('https://example.com/a_(b)')))).toBe(true)
  })

  it('refuses a list, a quote or a link that would not read back', () => {
    for (const list of [
      { type: 'list', listType: 'bullet', children: [] },
      { type: 'list', listType: 'bullet', children: [item()] },
      { type: 'list', listType: 'check', children: [item(text('Done'))] },
      {
        type: 'list',
        listType: 'bullet',
        children: [item({ type: 'list', listType: 'bullet', children: [item(text('Inner'))] })],
      },
      { type: 'quote', children: [] },
      { type: 'quote', children: [text('20% a year')] },
    ]) {
      expect(isPlainLexical(doc(list))).toBe(false)
    }
    for (const url of [undefined, '/inside', 'javascript:alert(1)', 'https://example.com/a b']) {
      expect(isPlainLexical(doc(link(url)))).toBe(false)
    }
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
