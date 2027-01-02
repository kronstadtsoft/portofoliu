// biome-ignore lint/correctness/noNodejsModules: the worker runtime has it, and nothing else keeps a value per request.
import { AsyncLocalStorage } from 'node:async_hooks'
import { askedTheme, keptTheme, readThemeFrom, type Theme } from './theme'

const store = new AsyncLocalStorage<Theme>()

readThemeFrom(() => store.getStore() ?? 'system')

/** Runs the work of one request in the colours that its visitor chose. */
export const inThemeOf = <Result>(request: Request, work: () => Result): Result =>
  store.run(askedTheme(request) ?? keptTheme(request), work)
