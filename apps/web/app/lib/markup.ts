/** One tag of an XML part or a web page, with its place in the source. */
export interface Tag {
  /** In lower case and without its prefix: some programs write `<x:row>` for `<row>`. */
  readonly name: string
  readonly source: string
  readonly closes: boolean
  /** Whether it is `<row/>`, which holds nothing and has no closing tag. */
  readonly empty: boolean
  readonly from: number
  readonly to: number
}

const TAG_NAME = /^<\/?(?:[\w.-]+:)?([\w.-]+)/u

const MAX_NAME = 100

const CODE = /^<(script|style)[\s>]/iu

/** Where a tag ends, past the `>` that its quoted values may hold, or -1. */
function endOfTag(markup: string, from: number): number {
  for (let at = from; at < markup.length; at += 1) {
    const character = markup[at]
    if (character === '>') {
      return at + 1
    }
    if (character === '"' || character === "'") {
      at = markup.indexOf(character, at + 1)
      if (at === -1) {
        return -1
      }
    }
  }
  return -1
}

/**
 * The tags in order. It only moves forward and stops at the first one that never ends, so the time
 * it takes grows with the length of the file and no faster, whoever wrote the file.
 */
export function* tagsIn(markup: string): Generator<Tag> {
  let from = markup.indexOf('<')
  while (from !== -1) {
    const isComment = markup.startsWith('<!--', from)
    const isTag = !isComment && /[a-z/!?]/iu.test(markup[from + 1] ?? '')
    const end = isComment ? markup.indexOf('-->', from) : isTag ? endOfTag(markup, from + 1) : from
    if (end === -1) {
      return
    }
    const name = isTag ? TAG_NAME.exec(markup.slice(from, from + MAX_NAME))?.[1] : undefined
    if (name !== undefined) {
      const source = markup.slice(from, end)
      const closes = source.startsWith('</')
      const empty = source.endsWith('/>')
      yield { name: name.toLowerCase(), source, closes, empty, from, to: end }
    }
    // What a script or a style holds can look like tags, so only its end is looked for.
    const code = CODE.exec(name === undefined ? '' : markup.slice(from, from + MAX_NAME))?.[1]
    if (code === undefined) {
      from = markup.indexOf('<', Math.max(end, from + 1))
    } else {
      const closing = new RegExp(`</${code}`, 'giu')
      closing.lastIndex = end
      from = closing.test(markup) ? closing.lastIndex - code.length - 2 : -1
    }
  }
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  euro: '€',
  pound: '£',
}

const HEXADECIMAL = 16

const characterOf = (code: number): string =>
  code > 0 && code <= 0x10_ff_ff ? String.fromCodePoint(code) : ''

export const unescaped = (text: string): string =>
  text.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|([a-z]{2,8}));/giu, (whole, hex, decimal, name) => {
    if (hex !== undefined) {
      return characterOf(Number.parseInt(hex, HEXADECIMAL))
    }
    return decimal === undefined ? (ENTITIES[name] ?? whole) : characterOf(Number(decimal))
  })

/** A reader for one attribute, by its name with the prefix, if it has one. */
export const attributeReader = (name: string): ((tag: Tag) => string | null) => {
  const pattern = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'iu')
  return ({ source }) => {
    const [, double, single, bare] = source.match(pattern) ?? []
    const value = double ?? single ?? bare
    return value === undefined ? null : unescaped(value)
  }
}
