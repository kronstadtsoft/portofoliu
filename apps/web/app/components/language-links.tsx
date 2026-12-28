import { useLocation } from 'react-router'
import { currentLanguage, LANGUAGE_NAMES, LANGUAGE_PARAM, LANGUAGES } from '../i18n/language'
import { t } from '../i18n/text'

const LINK =
  "relative rounded-sm underline-offset-2 hover:text-ink hover:underline after:absolute after:-inset-x-1.5 after:-inset-y-3 after:content-['']"

/**
 * The same page in the other languages. These load the page again, because a page keeps the
 * language it arrived in. Each name is written in its own language, for whoever reads only that.
 */
export function LanguageLinks({ className = 'text-xs' }: { className?: string }) {
  const { pathname, search } = useLocation()
  const here = currentLanguage()
  const hrefFor = (language: string): string => {
    const params = new URLSearchParams(search)
    params.set(LANGUAGE_PARAM, language)
    return `${pathname}?${params.toString()}`
  }
  return (
    <nav aria-label={t('Language')} className={`flex gap-x-4 text-ink-soft ${className}`}>
      {LANGUAGES.map((language) => (
        <a
          key={language}
          href={hrefFor(language)}
          lang={language}
          aria-current={language === here ? 'true' : undefined}
          className={`${LINK} ${language === here ? 'font-medium text-ink' : ''}`}
        >
          {LANGUAGE_NAMES[language]}
        </a>
      ))}
    </nav>
  )
}
