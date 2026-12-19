const MIN_PASSWORD_LENGTH = 12

const MAX_PASSWORD_LENGTH = 128

const PASSWORD_RULE =
  `At least ${MIN_PASSWORD_LENGTH} characters. Leave out your address, your name, common ` +
  'words and runs like 1234.'

// The rule in the `passwordrules` syntax, so a password manager generates a password the rule
// accepts instead of guessing at the length.
const PASSWORD_RULES_ATTRIBUTE = `minlength: ${MIN_PASSWORD_LENGTH}; maxlength: ${MAX_PASSWORD_LENGTH};`

const SHORT_PASSWORD_MESSAGE = `Use a password of at least ${MIN_PASSWORD_LENGTH} characters.`

type Source = 'common' | 'address' | 'name' | 'product' | 'sequence'

type PasswordProblemCode = Source | 'short' | 'long' | 'few'

/** Every reason a password is refused, keyed so a reason can travel in a URL. */
const PASSWORD_MESSAGES: Readonly<Record<PasswordProblemCode, string>> = {
  short: SHORT_PASSWORD_MESSAGE,
  long: `Use a password of at most ${MAX_PASSWORD_LENGTH} characters.`,
  few: 'This password uses too few different characters. Mix in more of them.',
  common:
    'This password is built from words on every list of common passwords. Choose something ' +
    'less predictable.',
  address:
    'This password is built from your email address. Choose one that has nothing to do with it.',
  name: 'This password is built from your name. Choose one that has nothing to do with it.',
  product:
    'This password is built from the name Portofoliu. Choose one that has nothing to do with it.',
  sequence:
    'This password is mostly a run or a repeat, such as 1234, abcd, qwerty or a year. Add ' +
    'something less predictable.',
}

// Stripped of everything predictable, a password must keep at least this many characters.
const MIN_UNPREDICTABLE = 6

const MIN_DISTINCT = 5

const MIN_PART = 3

const MIN_RUN = 3

const PRODUCT_NAMES = ['portofoliu', 'portfolio'] as const

// The cores of the long passwords that lead every breach list, matched after the usual
// letter-for-digit swaps are undone. Short on purpose: the runs and repeats below catch the rest.
const COMMON_WORDS = [
  'password',
  'passwort',
  'parola',
  'iloveyou',
  'letmein',
  'welcome',
  'football',
  'baseball',
  'basketball',
  'soccer',
  'hockey',
  'monkey',
  'dragon',
  'master',
  'sunshine',
  'princess',
  'superman',
  'batman',
  'starwars',
  'pokemon',
  'shadow',
  'freedom',
  'whatever',
  'trustno',
  'changeme',
  'secret',
  'admin',
  'login',
  'hello',
  'loveme',
  'lovely',
  'angel',
  'flower',
  'summer',
  'winter',
  'michael',
  'jordan',
  'charlie',
  'jessica',
  'liverpool',
  'chelsea',
  'arsenal',
  'barcelona',
  'juventus',
  'manchester',
  'internet',
  'computer',
  'samsung',
  'google',
  'mustang',
  'ferrari',
  'cookie',
  'cheese',
  'chocolate',
  'butterfly',
  'iubire',
  'romania',
  'bucuresti',
  'steaua',
  'dinamo',
  'correcthorsebatterystaple',
] as const

const RUNS = [
  'abcdefghijklmnopqrstuvwxyz',
  '01234567890',
  'qwertyuiop',
  'asdfghjkl',
  'zxcvbnm',
  'qwertzuiop',
  'azertyuiop',
  '1qaz2wsx3edc4rfv5tgb6yhn',
] as const

const UNLEET: Readonly<Record<string, string>> = {
  '@': 'a',
  '4': 'a',
  '8': 'b',
  '3': 'e',
  '1': 'i',
  '!': 'i',
  '0': 'o',
  $: 's',
  '5': 's',
  '7': 't',
}

const YEAR = /(?:19|20)\d\d/g

const normalisePassword = (password: string): string => password.normalize('NFKC')

interface PasswordContext {
  readonly email?: string | null | undefined
  readonly name?: string | null | undefined
}

class Marks {
  readonly sources: (Source | null)[]

  constructor(length: number) {
    this.sources = Array.from({ length }, () => null)
  }

  mark(from: number, to: number, source: Source): void {
    for (let index = from; index < to; index += 1) {
      this.sources[index] ??= source
    }
  }

  markEvery(haystack: readonly string[], needle: string, source: Source): void {
    if (needle.length < MIN_PART) {
      return
    }
    const text = haystack.join('')
    for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + 1)) {
      this.mark(at, at + needle.length, source)
    }
  }
}

const reversed = (value: string): string => [...value].reverse().join('')

const markRuns = (chars: readonly string[], marks: Marks): void => {
  const sequences = RUNS.flatMap((run) => [run, reversed(run)])
  for (let start = 0; start < chars.length; start += 1) {
    let end = start + 1
    while (
      end < chars.length &&
      sequences.some((run) => run.includes(chars.slice(start, end + 1).join('')))
    ) {
      end += 1
    }
    if (end - start >= MIN_RUN) {
      marks.mark(start, end, 'sequence')
    }
  }
}

const markRepeats = (chars: readonly string[], marks: Marks): void => {
  for (let size = 1; size * 2 <= chars.length; size += 1) {
    for (let start = 0; start + size * 2 <= chars.length; start += 1) {
      const unit = chars.slice(start, start + size).join('')
      if (chars.slice(start + size, start + size * 2).join('') === unit) {
        marks.mark(start + size, start + size * 2, 'sequence')
      }
    }
  }
}

const markYears = (chars: readonly string[], marks: Marks): void => {
  for (const match of chars.join('').matchAll(YEAR)) {
    marks.mark(match.index, match.index + match[0].length, 'sequence')
  }
}

const partsOf = (value: string | null | undefined): string[] =>
  (value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter((part) => part.length >= MIN_PART)

const addressParts = (email: string | null | undefined): string[] => {
  const address = (email ?? '').normalize('NFKC').toLowerCase().trim()
  const local = address.split('@')[0] ?? ''
  return [address, local, ...partsOf(local)]
}

const PRECEDENCE: readonly Source[] = ['common', 'address', 'name', 'product', 'sequence']

const dominantSource = (marks: Marks): Source => {
  const count = (wanted: Source): number =>
    marks.sources.filter((source) => source === wanted).length
  return PRECEDENCE.reduce((best, source) => (count(source) > count(best) ? source : best))
}

/** The code of a refusal message, for a caller that only received the words. */
const passwordProblemCodeOf = (message: string): PasswordProblemCode | null =>
  (Object.keys(PASSWORD_MESSAGES) as PasswordProblemCode[]).find(
    (code) => PASSWORD_MESSAGES[code] === message,
  ) ?? null

const passwordProblemCode = (
  password: string,
  context: PasswordContext = {},
): PasswordProblemCode | null => {
  const text = normalisePassword(password).toLowerCase()
  const points = [...text]
  if (points.length < MIN_PASSWORD_LENGTH) {
    return 'short'
  }
  if (points.length > MAX_PASSWORD_LENGTH) {
    return 'long'
  }
  if (new Set(points).size < MIN_DISTINCT) {
    return 'few'
  }
  const chars = text.split('')
  const plain = chars.map((char) => UNLEET[char] ?? char)
  const marks = new Marks(chars.length)
  for (const word of COMMON_WORDS) {
    marks.markEvery(plain, word, 'common')
  }
  for (const part of addressParts(context.email)) {
    marks.markEvery(chars, part, 'address')
    marks.markEvery(plain, part, 'address')
  }
  for (const part of partsOf(context.name)) {
    marks.markEvery(plain, part, 'name')
  }
  for (const product of PRODUCT_NAMES) {
    marks.markEvery(plain, product, 'product')
  }
  markYears(chars, marks)
  markRuns(chars, marks)
  markRepeats(chars, marks)
  const unpredictable = marks.sources.filter((source) => source === null).length
  return unpredictable >= MIN_UNPREDICTABLE ? null : dominantSource(marks)
}

/**
 * Why a password would be refused, in words for the person choosing it, or null when it is
 * acceptable. Every place a password is set calls this, so a member sees the same rule before
 * they submit as the CMS enforces after.
 */
const passwordProblem = (password: string, context: PasswordContext = {}): string | null => {
  const code = passwordProblemCode(password, context)
  return code === null ? null : PASSWORD_MESSAGES[code]
}

/**
 * What a password change or reset did to the member's other ways in, as apps/cms answers it:
 * all ended, the API keys ended but the assistant connections still standing, or all kept.
 */
type AccessAfterChange = 'ended' | 'keys-only' | 'kept'

export type { AccessAfterChange, PasswordContext, PasswordProblemCode }
export {
  normalisePassword,
  PASSWORD_MESSAGES,
  PASSWORD_RULE,
  PASSWORD_RULES_ATTRIBUTE,
  passwordProblem,
  passwordProblemCodeOf,
  SHORT_PASSWORD_MESSAGE,
}
