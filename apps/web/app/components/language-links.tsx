import { currentLanguage, LANGUAGE_NAMES, LANGUAGE_PARAM, LANGUAGES } from '../i18n/language'
import { t } from '../i18n/text'
import { ChoiceLinks } from './choice-links'

/** Each name is written in its own language, for whoever reads only that. */
export function LanguageLinks({ className }: { className?: string }) {
  return (
    <ChoiceLinks
      label={t('Language')}
      param={LANGUAGE_PARAM}
      chosen={currentLanguage()}
      choices={LANGUAGES.map((value) => ({ value, label: LANGUAGE_NAMES[value], lang: value }))}
      {...(className === undefined ? {} : { className })}
    />
  )
}
