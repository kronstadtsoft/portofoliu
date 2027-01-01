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

const starred = (text: string, sign: 'bold' | 'italic', start: number, end: number): Change => {
  const stars = STARS[sign]
  const chosen = text.slice(start, end)
  if (chosen.trim() === '') {
    return {
      from: end,
      to: end,
      text: stars + stars,
      start: end + stars.length,
      end: end + stars.length,
    }
  }
  if (chosen.includes('\n')) {
    // A mark ends with its line, so each line gets its own, after the sign of a list.
    const lines = chosen
      .split('\n')
      .map((line) => {
        const before = `${/^\s*/u.exec(line)?.[0] ?? ''}${LINE_SIGN.exec(line.trimStart())?.[0] ?? ''}`
        const words = line.slice(before.length).trimEnd()
        return words === '' ? line : `${before}${stars}${words}${stars}`
      })
      .join('\n')
    return { from: start, to: end, text: lines, start, end: start + lines.length }
  }
  const from = start + chosen.length - chosen.trimStart().length
  const words = chosen.trim()
  const to = from + words.length
  const around = Math.min(starsAt(text.slice(0, from), /\**$/u), starsAt(text.slice(to), /^\**/u))
  if (isMarked(sign, around)) {
    const size = stars.length
    return { from: from - size, to: to + size, text: words, start: from - size, end: to - size }
  }
  const inside = Math.min(starsAt(words, /^\**/u), starsAt(words, /\**$/u))
  if (isMarked(sign, inside) && words.length > 2 * inside) {
    const bare = words.slice(stars.length, -stars.length)
    return { from, to, text: bare, start: from, end: from + bare.length }
  }
  return {
    from,
    to,
    text: `${stars}${words}${stars}`,
    start: from + stars.length,
    end: to + stars.length,
  }
}

const linked = (text: string, start: number, end: number): Change => {
  const words = text
    .slice(start, end)
    .replaceAll(/[[\]\n]+/gu, ' ')
    .trim()
  const isAddress = /^https?:\/\/\S+$/u.test(words)
  const link = `[${words}](${isAddress ? words : ADDRESS})`
  const at = start + 1 + (isAddress || words === '' ? 0 : words.length + 2)
  return {
    from: start,
    to: end,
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
