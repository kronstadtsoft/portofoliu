import { StrictMode, startTransition } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { HydratedRouter } from 'react-router/dom'
import { readLanguageFrom, toLanguage } from './i18n/language'
import { learn } from './i18n/text'
import { readThemeFrom, toTheme } from './lib/theme'

// The page arrives in one language and one theme and stays in them: a change loads it again.
const language = toLanguage(document.documentElement.lang)
const theme = toTheme(document.documentElement.dataset['theme'])

const ready =
  language === 'ro'
    ? Promise.all([import('./i18n/ro'), import('./i18n/ro/answers')]).then(
        ([{ RO }, { ANSWERS }]) => learn(RO, ANSWERS),
      )
    : null

const start = () => {
  readLanguageFrom(() => language)
  readThemeFrom(() => theme)
  startTransition(() => {
    hydrateRoot(
      document,
      <StrictMode>
        <HydratedRouter />
      </StrictMode>,
    )
  })
}

if (ready === null) {
  start()
} else {
  // Without the texts the page would hydrate in English over Romanian, so it starts in neither.
  // Without them at all, it still has to work, so it then goes on in English.
  void ready.then(start, start)
}
