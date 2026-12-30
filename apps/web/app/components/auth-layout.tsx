import type { ReactNode } from 'react'
import { isRouteErrorResponse, useRouteError } from 'react-router'
import { rich, said, spoken, t } from '../i18n/text'
import { LanguageLinks } from './language-links'
import { Colophon, Wordmark } from './shell'
import { AccentLink, Notice } from './ui'

export function AuthLayout({
  title,
  lede,
  children,
  footer,
}: {
  title: string
  lede: ReactNode
  children: ReactNode
  footer?: ReactNode
}) {
  return (
    <main className="flex flex-1">
      <section className="relative hidden flex-1 flex-col justify-between overflow-hidden bg-accent-wash p-10 lg:flex">
        <Wordmark />
        <div>
          <p className="font-display text-5xl font-medium leading-[1.08] tracking-tightest">
            {rich('The quiet ledger of{br}everything you own.', { br: <br /> })}
          </p>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-ink-soft">
            {t(
              'Net worth across brokers, currencies and continents. Research with a margin of safety.',
            )}
          </p>
        </div>
        <Colophon />
      </section>
      <section className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Wordmark />
          </div>
          <h1 className="font-display text-2xl font-medium tracking-tightest">{said(title)}</h1>
          <p className="mt-1 text-sm leading-relaxed text-ink-soft">{spoken(lede)}</p>
          {children}
          {footer === undefined ? null : (
            <div className="mt-8 border-t border-hairline pt-5 text-sm text-ink-soft">{footer}</div>
          )}
          <LanguageLinks className="mt-8 text-xs" />
        </div>
      </section>
    </main>
  )
}

export function AuthOutcome({
  title,
  lede,
  note,
  aside,
  footer,
}: {
  title: string
  lede: ReactNode
  note: ReactNode
  aside?: ReactNode
  footer?: ReactNode
}) {
  return (
    <AuthLayout title={title} lede={lede} footer={footer}>
      <div className="mt-8 space-y-4">
        {aside}
        <Notice>{note}</Notice>
      </div>
    </AuthLayout>
  )
}

export function AuthErrorBoundary() {
  const error = useRouteError()
  const refused = isRouteErrorResponse(error) && error.status === 403

  if (refused) {
    return (
      <AuthOutcome
        title={t('That request was refused')}
        lede={t('It did not come from this site.')}
        note={t(
          'A sign-in or password form only works when it is submitted from a page on this site. Open the page again and retry from there.',
        )}
        footer={<AccentLink to="/login">{t('Back to sign in')}</AccentLink>}
      />
    )
  }

  return (
    <AuthOutcome
      title={t('This is on us')}
      lede={t('The sign-in service did not answer.')}
      note={t(
        'Nothing was changed and nothing was sent. Try again in a moment; if it keeps happening, it is on our side, not yours.',
      )}
      footer={<AccentLink to="/login">{t('Back to sign in')}</AccentLink>}
    />
  )
}
