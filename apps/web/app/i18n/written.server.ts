import { currentLanguage } from './language'
import { SAMPLE, WRITTEN } from './ro/written'

type Dictionary = Readonly<Record<string, string>>

const EVERYTHING: Dictionary = { ...SAMPLE, ...WRITTEN }

/** The fields of a starter document, or of the sample portfolio, that hold its words. */
const WORDED: ReadonlySet<string> = new Set([
  'name',
  'description',
  'label',
  'hint',
  'title',
  'text',
  'note',
  'institution',
  'notes',
  'rationaleNote',
  'revisionReason',
])

function swap(value: unknown, words: Dictionary, holdsWords = true): unknown {
  if (typeof value === 'string') {
    return holdsWords && Object.hasOwn(words, value) ? words[value] : value
  }
  if (Array.isArray(value)) {
    return value.map((one: unknown) => swap(one, words, false))
  }
  return typeof value === 'object' && value !== null
    ? Object.fromEntries(
        Object.entries(value).map(([key, one]) => [key, swap(one, words, WORDED.has(key))]),
      )
    : value
}

/** The collections whose first rows this project wrote, and not the member. */
const STARTED_BY_US = /^\/api\/(?:checklist-templates|policies)\b/u

/**
 * An answer of the ledger, with the starter checklists and methodology in the language of the
 * page. They are stored in English for everyone, and saving one keeps it as it was shown.
 */
export const starterWords = (path: string, answer: unknown): unknown =>
  currentLanguage() === 'ro' && STARTED_BY_US.test(path) ? swap(answer, WRITTEN) : answer

/** The same for the sample portfolio, where this project wrote everything. */
export const sampleWords = (answer: unknown): unknown =>
  currentLanguage() === 'ro' ? swap(answer, EVERYTHING) : answer
