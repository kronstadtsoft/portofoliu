import { describe, expect, it } from 'vitest'
import {
  blocksOfLexical,
  drawnBlocks,
  ITALIC,
  isPlainLexical,
  lexicalFromText,
  textFromLexical,
} from '../src/index'

type Node = Record<string, unknown> & { readonly children?: readonly Node[] }

const nodes = (text: string) => lexicalFromText(text).root.children as readonly Node[]

const runs = (node: Node | undefined) =>
  (node?.children ?? []).map(({ type, text, format }) => (type === 'text' ? [text, format] : type))

const again = (text: string) => textFromLexical(lexicalFromText(text))

describe('marks inside a line', () => {
  it.each([
    [
      '**Moat**: wide',
      [
        ['Moat', 1],
        [': wide', 0],
      ],
    ],
    [
      'a *slow* year',
      [
        ['a ', 0],
        ['slow', 2],
        [' year', 0],
      ],
    ],
    ['***both***', [['both', 3]]],
    [
      '*slow **and** sure*',
      [
        ['slow ', 2],
        ['and', 3],
        [' sure', 2],
      ],
    ],
    ['5*3*2 and 2 * 3 * 4', [['5*3*2 and 2 * 3 * 4', 0]]],
    ['(P/E)*(EPS)*(1+g) and 10%*P*(1+g)', [['(P/E)*(EPS)*(1+g) and 10%*P*(1+g)', 0]]],
    ['a ** b ** c, *, **', [['a ** b ** c, *, **', 0]]],
    ['*one\ntwo*', [['*one', 0], 'linebreak', ['two*', 0]]],
    ['snake_case_name', [['snake_case_name', 0]]],
  ])('reads %s', (text, expected) => {
    expect(runs(nodes(text)[0])).toEqual(expected)
    expect(again(text)).toBe(text)
  })

  it('reads a web link, with the marks of its words', () => {
    const text = 'See [the **report**](https://example.com/a_(b)?c=1).'
    const link = nodes(text)[0]?.children?.[1]
    expect(link).toMatchObject({
      type: 'link',
      fields: { linkType: 'custom', url: 'https://example.com/a_(b)?c=1' },
    })
    expect(runs(link)).toEqual([
      ['the ', 0],
      ['report', 1],
    ])
    expect(again(text)).toBe(text)
  })

  it('leaves any other address as it was typed', () => {
    for (const text of ['[a](javascript:alert(1))', '[a](/inside)', '[a]', '[a](https://b c)']) {
      expect(nodes(text)[0]?.children?.every(({ type }) => type === 'text')).toBe(true)
      expect(again(text)).toBe(text)
    }
  })

  it.each(['abc\n', '> abc\n', '- abc\n  def\n', '**a** b ', '[a](https://x.io) b '])(
    'holds a long text of %j',
    (piece) => {
      const text = piece.repeat(6000).trim()
      expect(again(text)).toBe(text)
    },
  )

  it('is quick on a long line of signs that never close', () => {
    const started = performance.now()
    lexicalFromText(`${'**a '.repeat(10_000)}\n${'[a'.repeat(10_000)}\n${' *a'.repeat(10_000)}`)
    expect(performance.now() - started).toBeLessThan(3000)
  })
})

describe('lists and quotes', () => {
  const shape = (text: string) => blocksOfLexical(lexicalFromText(text))

  it('reads a list with bullets or numbers, also right after a line of text', () => {
    expect(shape('Risks:\n- rates\n* freight\n• strikes\nThat is all.')).toEqual([
      { type: 'paragraph', text: 'Risks:' },
      { type: 'list', start: null, items: ['rates', 'freight', 'strikes'] },
      { type: 'paragraph', text: 'That is all.' },
    ])
    expect(shape('3. third\n4) fourth')).toEqual([
      { type: 'list', start: 3, items: ['third', 'fourth'] },
    ])
    expect(shape('1. a\n1. b')).toEqual([{ type: 'list', start: 1, items: ['a', 'b'] }])
  })

  it('reads a heading right above a list', () => {
    expect(shape('## Risks\n- rates')).toEqual([
      { type: 'heading', tag: 'h2', text: 'Risks' },
      { type: 'list', start: null, items: ['rates'] },
    ])
  })

  it('never changes a number that is out of turn', () => {
    expect(shape('3. a\n7. b')).toEqual([
      { type: 'list', start: 3, items: ['a'] },
      { type: 'list', start: 7, items: ['b'] },
    ])
    expect(shape('In\n12. line')).toEqual([{ type: 'paragraph', text: 'In\n12. line' }])
    expect(shape('2026. A good year')).toEqual([{ type: 'paragraph', text: '2026. A good year' }])
  })

  it('keeps an indented line with its item', () => {
    const text = '- rates\n  - at home\n  - abroad\n- freight'
    expect(shape(text)).toEqual([
      { type: 'list', start: null, items: ['rates\n- at home\n- abroad', 'freight'] },
    ])
    expect(again(text)).toBe(text)
  })

  it('reads a quote, and not a comparison or a negative number', () => {
    expect(shape('> Be fearful\n>\n> when others are greedy')).toEqual([
      { type: 'quote', text: 'Be fearful\n\nwhen others are greedy' },
    ])
    for (const text of ['> 20% a year', '>= 5', '> €100', '-5% in May', '>']) {
      expect(shape(text)).toEqual([{ type: 'paragraph', text }])
    }
  })
})

describe('any text', () => {
  /** The same pieces in the same order on every run. */
  const texts = (count: number): readonly string[] => {
    const pieces = [
      '*',
      '**',
      '***',
      'a',
      'b c',
      ' ',
      '\n',
      '\n\n',
      '- ',
      '1. ',
      '2. ',
      '> ',
      '5',
      '[',
      '](https://x.io)',
      '## ',
      '  ',
    ]
    let seed = 7
    const next = (below: number) => {
      seed = (seed * 48_271) % 2_147_483_647
      return seed % below
    }
    return Array.from({ length: count }, () =>
      Array.from({ length: 1 + next(14) }, () => pieces[next(pieces.length)]).join(''),
    )
  }

  it('settles after one reading, stays open to editing, and loses no word', () => {
    // Two links in a row to the same address become one.
    const words = (text: string) => text.replaceAll('https://x.io', '').replaceAll(/[^abc5]/gu, '')
    for (const text of texts(4000)) {
      const doc = lexicalFromText(text)
      const settled = textFromLexical(doc)
      expect(lexicalFromText(settled), JSON.stringify(text)).toEqual(doc)
      expect(isPlainLexical(doc), JSON.stringify(text)).toBe(true)
      expect(words(settled), JSON.stringify(text)).toBe(words(text))
    }
  })
})

describe('drawnBlocks', () => {
  it('gives marks that signs could not hold, and leaves typed stars alone', () => {
    const text = (words: string, format: number) => ({ type: 'text', text: words, format })
    const doc = {
      root: {
        children: [
          { type: 'paragraph', children: [text('un', ITALIC), text('believable', 0)] },
          { type: 'quote', children: [text('**old**', 0)] },
        ],
      },
    }
    expect(drawnBlocks(doc)).toEqual([
      {
        type: 'paragraph',
        text: [
          { text: 'un', format: ITALIC, url: null },
          { text: 'believable', format: 0, url: null },
        ],
      },
      { type: 'quote', text: [{ text: '**old**', format: 0, url: null }] },
    ])
  })
})
