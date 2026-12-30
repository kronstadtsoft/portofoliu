import { createElement, Fragment, type ReactNode } from 'react'
import { currentLanguage } from './language'
import type { Text } from './ro'

export type { Text } from './ro'

type Values = Readonly<Record<string, string | number | null | undefined>>

type Dictionary = Readonly<Record<string, string>>

let dictionary: Dictionary = {}

/** What the ledger and the shared package say, which comes here as finished sentences. */
let answers: Dictionary = {}

interface Shape {
  readonly pattern: RegExp
  readonly words: string
}

/** The places that hold a word of ours. The others hold a number, or a name the member gave. */
const OURS: ReadonlySet<string> = new Set(['noun', 'rule'])

/** The texts with places in them, for sentences that arrive with the places already filled. */
let shapes: readonly Shape[] | null = null

/** Loads the Romanian texts, which a page in English does without. */
export const learn = (texts: Dictionary, sentences: Dictionary = {}): void => {
  dictionary = { ...sentences, ...texts }
  answers = sentences
  shapes = null
}

const DE_FROM = 20

const HUNDRED = 100

/** Romanian joins some numbers to their noun with "de", as in "20 de zile". */
const takesDe = (count: number): boolean => {
  const rest = Math.abs(count) % HUNDRED
  return rest >= DE_FROM || (count !== 0 && rest === 0)
}

const DIGITS = /\D/gu

/**
 * Puts values into the `{name}` places of a text. A Romanian text writes `{name:de}` where the
 * noun after a number may need its "de".
 */
const fill = (words: string, values: Values): string =>
  words.replace(/\{(\w+)(:de)?\}/gu, (place, name: string, joined: string | undefined) => {
    if (!Object.hasOwn(values, name)) {
      return place
    }
    const value = String(values[name] ?? '')
    return joined !== undefined && takesDe(Number(value.replace(DIGITS, '')))
      ? `${value} de`
      : value
  })

const shapeOf = ([english, words]: readonly [string, string]): Shape => ({
  pattern: new RegExp(
    `^${english
      .replaceAll(/[$()*+./?[\\\]^{|}]/gu, '\\$&')
      .replaceAll(/\\\{(\w+)\\\}/gu, '(?<$1>.+?)')}$`,
    'u',
  ),
  words,
})

/** A finished sentence of the ledger, such as "You already have a tag called …". */
function filledIn(sentence: string): string | null {
  shapes ??= Object.entries(answers).flatMap((entry) =>
    entry[0].includes('{') ? [shapeOf(entry)] : [],
  )
  for (const { pattern, words } of shapes) {
    const values = pattern.exec(sentence)?.groups
    if (values !== undefined) {
      return fill(
        words,
        Object.fromEntries(
          Object.entries(values).map(([name, value]) => [
            name,
            OURS.has(name) ? said(value) : value,
          ]),
        ),
      )
    }
  }
  return null
}

/**
 * A text from elsewhere, such as an answer of the ledger or a label of the shared package, in the
 * language of the page. Not for what a member wrote: a holding named "Cash" keeps its name.
 */
export const said = (words: string): string => {
  if (currentLanguage() !== 'ro') {
    return words
  }
  return Object.hasOwn(dictionary, words)
    ? (dictionary[words] ?? words)
    : (filledIn(words) ?? words)
}

/** The same for what may be a text or an element. */
export const spoken = (words: ReactNode): ReactNode =>
  typeof words === 'string' ? said(words) : words

/**
 * A text in the language of the page. The English one is its own key, so a text without a
 * translation does not compile.
 */
export const t = (words: Text, values: Values = {}): string => fill(said(words), values)

/** Marks a text that is written down before there is a page, for `said` to put in its language. */
export const phrase = <Words extends Text>(words: Words): Words => words

/** "1 holding", "3 holdings", "20 de dețineri". */
export const counted = (count: number, one: Text, many: Text): string => {
  if (count === 1) {
    return `1 ${said(one)}`
  }
  return `${count}${currentLanguage() === 'ro' && takesDe(count) ? ' de' : ''} ${said(many)}`
}

type Wrap = (inner: ReactNode) => ReactNode

type Parts = Readonly<Record<string, ReactNode | Wrap>>

/**
 * A text with elements in it. `<a>…</a>` goes through the function named `a`, and `{name}` is
 * replaced with the element or value of that name.
 */
export const rich = (words: Text, parts: Parts): ReactNode => {
  const put = (piece: string): readonly ReactNode[] =>
    piece.split(/(\{\w+\})/gu).map((one) => {
      const part = /^\{\w+\}$/u.test(one) ? parts[one.slice(1, -1)] : one
      return typeof part === 'function' ? one : part
    })
  const pieces = said(words)
    .split(/(<\w+>.*?<\/\w+>)/gu)
    .flatMap((piece) => {
      const [, name = '', inner = ''] = /^<(\w+)>(.*)<\/\w+>$/u.exec(piece) ?? []
      const wrap = parts[name]
      return typeof wrap === 'function'
        ? [wrap(createElement(Fragment, null, ...put(inner)))]
        : put(piece)
    })
  return createElement(Fragment, null, ...pieces)
}
