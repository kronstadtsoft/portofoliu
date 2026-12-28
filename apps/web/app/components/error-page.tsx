import { SUPPORT_ADDRESS } from '@portfolio/shared'
import type { ReactNode } from 'react'
import { t } from '../i18n/text'
import { Wordmark } from './shell'
import { KICKER } from './ui'

export function SupportLink() {
  return (
    <a href={`mailto:${SUPPORT_ADDRESS}`} className="underline underline-offset-2">
      {SUPPORT_ADDRESS}
    </a>
  )
}

export function ErrorPage({
  code,
  title,
  documentTitle,
  children,
  footer,
}: {
  code: string
  title: string
  documentTitle: string
  children: ReactNode
  footer: ReactNode
}) {
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <title>{t('{documentTitle} — Portofoliu', { documentTitle })}</title>
      <div className="w-full max-w-md">
        <a href="/" className="inline-block">
          <Wordmark />
        </a>
        <p className={`mt-10 ${KICKER}`}>{code}</p>
        <h1 className="mt-1 font-display text-2xl font-medium tracking-tightest">{title}</h1>
        <p className="mt-3 text-sm leading-relaxed text-ink-soft">{children}</p>
        <div className="mt-8 border-t border-hairline pt-5 text-sm text-ink-soft">{footer}</div>
      </div>
    </main>
  )
}
