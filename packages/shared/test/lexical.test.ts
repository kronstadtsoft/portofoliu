import { describe, expect, it } from 'vitest'
import { lexicalFromText, textFromLexical } from '../src/lexical'

const text = (value: string) => ({ type: 'text', text: value })

const doc = (...children: unknown[]) => ({ root: { type: 'root', children } })

describe('textFromLexical', () => {
  it('reads back what lexicalFromText wrote, blank paragraphs and headings included', () => {
    for (const sample of ['One.\n\n\n\nTwo.', '## Thesis\n\nOne.\nStill one.', '### Risk']) {
      expect(textFromLexical(lexicalFromText(sample))).toBe(sample)
    }
  })

  it('keeps the text of an h1 as the top heading of the plain subset', () => {
    expect(textFromLexical(doc({ type: 'heading', tag: 'h1', children: [text('Title')] }))).toBe(
      '## Title',
    )
  })

  it('reads lists, quotes and nested blocks as plain text', () => {
    const listed = doc(
      { type: 'list', children: [{ type: 'listitem', children: [text('Moat')] }] },
      { type: 'quote', children: [text('Quoted')] },
      { type: 'layout', children: [{ type: 'paragraph', children: [text('Inside')] }] },
    )

    expect(textFromLexical(listed)).toBe('- Moat\n\nQuoted\n\nInside')
  })

  it('is empty for anything that is not a document', () => {
    expect(textFromLexical(null)).toBe('')
    expect(textFromLexical({ root: 'nope' })).toBe('')
  })
})
