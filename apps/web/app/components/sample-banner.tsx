import { Form, useLocation, useSearchParams } from 'react-router'
import { phrase, said, t } from '../i18n/text'
import { UNSAVED_PARAM } from '../lib/sample/notice'
import { LanguageLinks } from './language-links'
import { ThemeLinks } from './theme-links'
import { AccentLink, Button, ButtonLink } from './ui'

const ABOUT = phrase(
  'Every company, price and account here is invented. Look around as much as you like: nothing you change is saved.',
)

const UNSAVED = phrase(
  'That was not saved, because this is a sample. Sign up free to keep a portfolio of your own.',
)

/** Sits above every page of the sample ledger, with the ways out of it. */
export function SampleBanner() {
  const [params] = useSearchParams()
  const { pathname } = useLocation()
  const words = params.get(UNSAVED_PARAM) === null ? ABOUT : UNSAVED
  return (
    <section
      aria-label={t('Sample portfolio')}
      data-print="hide"
      className="mb-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-md border border-hairline bg-accent-wash px-5 py-4"
    >
      <div className="max-w-lg text-sm leading-relaxed">
        <p className="font-medium">{t('You are in a sample portfolio')}</p>
        <p role="status" className="text-ink-soft">
          {said(words)}
        </p>
        <p className="mt-1">
          <AccentLink to={`/login?next=${encodeURIComponent(pathname)}`}>
            {t('Already a member? Sign in')}
          </AccentLink>
        </p>
        <div className="mt-3 flex flex-wrap gap-x-8 gap-y-3">
          <LanguageLinks />
          <ThemeLinks />
        </div>
      </div>
      <Form method="post" action="/sample" className="flex flex-wrap items-center gap-3">
        <ButtonLink to="/signup">{t('Sign up free')}</ButtonLink>
        <Button variant="quiet">{t('Leave the sample')}</Button>
      </Form>
    </section>
  )
}
