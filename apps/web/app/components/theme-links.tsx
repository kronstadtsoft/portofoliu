import { phrase, said, t } from '../i18n/text'
import { currentTheme, THEME_PARAM, THEMES } from '../lib/theme'
import { ChoiceLinks } from './choice-links'

const THEME_NAMES = {
  system: phrase('Same as the device'),
  light: phrase('Light'),
  dark: phrase('Dark'),
} as const

/** Where the choice stands on the page with the settings, which is too long to start from the top. */
export const APPEARANCE_ID = 'appearance'

export function ThemeLinks({ id, className }: { id?: string; className?: string }) {
  return (
    <ChoiceLinks
      label={t('Appearance')}
      param={THEME_PARAM}
      chosen={currentTheme()}
      choices={THEMES.map((value) => ({ value, label: said(THEME_NAMES[value]) }))}
      {...(id === undefined ? {} : { id })}
      {...(className === undefined ? {} : { className })}
    />
  )
}
