// biome-ignore lint/correctness/noNodejsModules: the worker runtime has it, and nothing else keeps a value per request.
import { AsyncLocalStorage } from 'node:async_hooks'
import { askedLanguage, type Language, languageOf, readLanguageFrom } from './language'
import { RO } from './ro'
import { ANSWERS } from './ro/answers'
import { learn } from './text'

const store = new AsyncLocalStorage<Language>()

readLanguageFrom(() => store.getStore() ?? 'en')
learn(RO, ANSWERS)

/**
 * The phone app and the public files word nothing here, or in English only. The app names its
 * language in the address where an answer has words of ours in it, such as the account of a holding.
 */
const SPEAKS_ENGLISH = [
  '/api/',
  '/robots.txt',
  '/sitemap.xml',
  '/llms.txt',
  '/feed.ics',
  '/version',
]

/** Runs the work of one request in the language that its visitor reads. */
export const inLanguageOf = <Result>(request: Request, work: () => Result): Result => {
  const { pathname } = new URL(request.url)
  const language = SPEAKS_ENGLISH.some((path) => pathname.startsWith(path))
    ? ((pathname.startsWith('/api/mobile/') ? askedLanguage(request) : null) ?? 'en')
    : languageOf(request)
  return store.run(language, work)
}
