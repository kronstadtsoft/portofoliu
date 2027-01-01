import { headingPrefixOf } from '@portfolio/shared'

/** What the buttons over a longer text do to it. They write the signs a member could type. */

export type Sign = 'bold' | 'italic' | 'heading' | 'bullets' | 'numbers' | 'quote' | 'link'

/** Put `text` in place of what is between `from` and `to`, then select from `start` to `end`. */
export interface Change {
  readonly from: number
  readonly to: number
  readonly text: string
  readonly start: number
  readonly end: number
}

const STARS = { bold: '**', italic: '*' } as const

const ADDRESS = 'https://'

const LINE_SIGN = /^(?:#{2,3} |[-*•] +|\d{1,3}[.)] +|> ?)/u

const LINE_SIGNS = {
  bullets: () => '- ',
  numbers: (at: number) => `${at + 1}. `,
  quote: () => '> ',
} as const

const HAS_SIGN = { bullets: /^[-*•] /u, numbers: /^\d{1,3}[.)] /u, quote: /^>/u } as const

const starsAt = (text: string, pattern: RegExp): number => text.match(pattern)?.[0].length ?? 0

/** Whether so many stars on both sides make the words bold, or italic. Three do both. */
const isMarked = (sign: 'bold' | 'italic', stars: number): boolean =>
  sign === 'bold' ? stars >= 2 : stars === 1 || stars >= 3

/** The words without the stars, or null when they do not have them. */
const unstarred = (words: string, sign: 'bold' | 'italic'): string | null => {
  const inside = Math.min(starsAt(words, /^\**/u), starsAt(words, /\**$/u))
  const size = STARS[sign].length
  const bare = words.slice(size, -size)
  // Two bold words at the two ends are not one bold text.
  const isOne =
    words.length > 2 * inside && !words.slice(inside, -inside || undefined).includes(STARS[sign])
  return isMarked(sign, inside) && isOne ? bare : null
}

/** The words with the stars around them. Bold words among them are then part of the one bold text. */
const starredWords = (words: string, sign: 'bold' | 'italic'): string =>
  STARS[sign] + (sign === 'bold' ? words.replaceAll(STARS.bold, '') : words) + STARS[sign]

/** What comes before the words of a line: its indent and the sign of a list, a quote or a heading. */
const leadOf = (line: string): string => {
  const indent = line.slice(0, line.length - line.trimStart().length)
  return `${indent}${LINE_SIGN.exec(line.trimStart())?.[0] ?? ''}`
}

/** A mark ends with its line, so each line gets its own, after the sign of a list. */
const starredLines = (chosen: string, sign: 'bold' | 'italic'): string => {
  const lines = chosen.split('\n').map((line) => {
    const lead = leadOf(line)
    const words = line.slice(lead.length).trimEnd()
    return { line, lead, words, bare: unstarred(words, sign) }
  })
  const undo = lines.every(({ words, bare }) => words === '' || bare !== null)
  return lines
    .map(({ line, lead, words, bare }) =>
      words === '' || (bare !== null && !undo)
        ? line
        : `${lead}${undo ? bare : starredWords(words, sign)}`,
    )
    .join('\n')
}

/** The selection without the space at its edges, and without the sign of a line it starts with. */
const narrowed = (text: string, start: number, end: number) => {
  const chosen = text.slice(start, end)
  const isLineStart = start === 0 || text[start - 1] === '\n'
  const lead = isLineStart ? leadOf(chosen).length : 0
  const from = start + lead + chosen.slice(lead).length - chosen.slice(lead).trimStart().length
  return { from, words: text.slice(from, end).trimEnd() }
}

const starred = (text: string, sign: 'bold' | 'italic', start: number, end: number): Change => {
  const stars = STARS[sign]
  const chosen = text.slice(start, end)
  if (chosen.includes('\n') && chosen.trim() !== '') {
    const lines = starredLines(chosen, sign)
    return { from: start, to: end, text: lines, start, end: start + lines.length }
  }
  const { from, words } = narrowed(text, start, end)
  if (words === '') {
    const at = end + stars.length
    return { from: end, to: end, text: stars + stars, start: at, end: at }
  }
  const to = from + words.length
  const around = Math.min(starsAt(text.slice(0, from), /\**$/u), starsAt(text.slice(to), /^\**/u))
  if (isMarked(sign, around)) {
    const size = stars.length
    return { from: from - size, to: to + size, text: words, start: from - size, end: to - size }
  }
  const bare = unstarred(words, sign)
  if (bare !== null) {
    return { from, to, text: bare, start: from, end: from + bare.length }
  }
  const done = starredWords(words, sign)
  const first = from + stars.length
  return { from, to, text: done, start: first, end: from + done.length - stars.length }
}

const linked = (text: string, start: number, end: number): Change => {
  const { from, words: chosen } = narrowed(text, start, end)
  const words = chosen.replaceAll(/[[\]\n]+/gu, ' ').trim()
  const isAddress = /^https?:\/\/\S+$/u.test(words)
  const link = `[${words}](${isAddress ? words : ADDRESS})`
  const at = from + 1 + (isAddress || words === '' ? 0 : words.length + 2)
  return {
    from,
    to: from + chosen.length,
    text: link,
    start: at,
    end: at + (words === '' ? 0 : isAddress ? words.length : ADDRESS.length),
  }
}

/** The whole lines that the selection touches. */
const linesAround = (text: string, start: number, end: number) => {
  const from = text.lastIndexOf('\n', start - 1) + 1
  const next = text.indexOf('\n', end)
  return { from, to: next === -1 ? text.length : next }
}

const headed = (text: string, start: number): Change => {
  const { from, to } = linesAround(text, start, start)
  const line = text.slice(from, to)
  if (headingPrefixOf(line) !== null || /^#{2,3} $/u.test(line)) {
    const bare = line.replace(LINE_SIGN, '')
    return { from, to, text: bare, start: from + bare.length, end: from + bare.length }
  }
  // A heading is one only with a blank line on both sides.
  const before = from === 0 || text.slice(0, from).endsWith('\n\n') ? '' : '\n'
  const after = to === text.length || text.slice(to).startsWith('\n\n') ? '' : '\n'
  const heading = `${before}## ${line.replace(LINE_SIGN, '')}`
  const end = from + heading.length
  return { from, to, text: heading + after, start: end, end }
}

const listed = (
  text: string,
  sign: 'bullets' | 'numbers' | 'quote',
  start: number,
  end: number,
): Change => {
  const { from, to } = linesAround(text, start, end)
  const lines = text.slice(from, to).split('\n')
  const filled = lines.filter((line) => line.trim() !== '')
  const undo = filled.length > 0 && filled.every((line) => HAS_SIGN[sign].test(line))
  let at = -1
  const changed = lines
    .map((line) => {
      if (line.trim() === '' && lines.length > 1) {
        return line
      }
      at += 1
      const bare = line.replace(LINE_SIGN, '')
      return undo ? bare : `${LINE_SIGNS[sign](at)}${bare}`
    })
    .join('\n')
  const last = from + changed.length
  return { from, to, text: changed, start: lines.length > 1 ? from : last, end: last }
}

/** What a button does to the text, with what is selected in it. */
export function signed(text: string, sign: Sign, start: number, end: number): Change {
  switch (sign) {
    case 'bold':
    case 'italic':
      return starred(text, sign, start, end)
    case 'link':
      return linked(text, start, end)
    case 'heading':
      return headed(text, start)
    default:
      return listed(text, sign, start, end)
  }
}
