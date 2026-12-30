import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { currentLanguage } from '../i18n/language'
import { t } from '../i18n/text'
import { Wordmark } from './shell'
import { FOOTER_LINK, KICKER, PageHeading } from './ui'

export const CONTROLLER_NAME = 'KRONSTADT FAMILY INVEST SRL'
export const CONTROLLER_TRADE_REGISTER = 'J2020000762081'

const LEGAL_UPDATED = '28 December 2026'

const SIBLING = {
  Privacy: { to: '/terms', label: 'Terms' },
  Terms: { to: '/privacy', label: 'Privacy' },
} as const

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className={KICKER}>{title}</h2>
      {children}
    </section>
  )
}

export function LegalProse({ children }: { children: ReactNode }) {
  return <p className="mt-3 text-sm leading-relaxed text-ink-soft">{children}</p>
}

export function LegalList({ children }: { children: ReactNode }) {
  return <ul className="mt-3 space-y-2 text-sm leading-relaxed text-ink-soft">{children}</ul>
}

export function LegalTerm({ children }: { children: ReactNode }) {
  return <strong className="font-medium text-ink">{children}</strong>
}

export function LegalPage({
  title,
  children,
}: {
  title: keyof typeof SIBLING
  children: ReactNode
}) {
  const sibling = SIBLING[title]
  return (
    <div lang="en" className="mx-auto w-full max-w-2xl px-6 py-12 sm:py-16">
      <header>
        <Link to="/" className="inline-block">
          <Wordmark />
        </Link>
      </header>
      <main className="mt-10">
        {currentLanguage() === 'en' ? null : (
          <p lang={currentLanguage()} className="mb-8 text-sm text-ink-soft">
            {t('This page is available only in English.')}
          </p>
        )}
        <PageHeading kicker="Portofoliu" title={title} />
        <p className="mt-3 text-xs text-ink-faint">Last updated {LEGAL_UPDATED}</p>
        {children}
      </main>
      <nav
        aria-label="Legal pages"
        className="mt-12 flex flex-wrap gap-x-5 gap-y-2 border-t border-hairline pt-5 text-sm text-ink-soft"
      >
        <Link to={sibling.to} className={FOOTER_LINK}>
          {sibling.label}
        </Link>
        <Link to="/" className={FOOTER_LINK}>
          To the front page
        </Link>
      </nav>
    </div>
  )
}
