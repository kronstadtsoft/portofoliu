import splineSans from '@fontsource-variable/spline-sans/files/spline-sans-latin-wght-normal.woff2?url'
import { isRouteErrorResponse, Links, Meta, Outlet, Scripts, ScrollRestoration } from 'react-router'
import type { Route } from './+types/root'
import { ErrorPage, SupportLink } from './components/error-page'
import { AccentLink } from './components/ui'
import fraunces from './fonts/fraunces-latin.woff2?url'
import { currentLanguage } from './i18n/language'
import { phrase, rich, said, t } from './i18n/text'
import { currentTheme } from './lib/theme'
import './app.css'

const NOT_FOUND = 404

const UNAVAILABLE = 503

const MISSING_NOTE = phrase(
  'There is nothing at this address. The link may be mistyped, or the page may have been removed.',
)

// The two faces every page sets above the fold, fetched before the stylesheet names them.
export const links: Route.LinksFunction = () =>
  [fraunces, splineSans].map((href) => ({
    rel: 'preload',
    href,
    as: 'font',
    type: 'font/woff2',
    crossOrigin: 'anonymous',
  }))

function RefusedNote() {
  return (
    <>
      {rich(
        'The server refused this request without saying why. Go back and try again. If it keeps happening, write to {supportLink}.',
        { supportLink: <SupportLink /> },
      )}
    </>
  )
}

function BrokenNote() {
  return (
    <>
      {rich(
        'The page failed while it was being built. Nothing you did caused it, and nothing was changed. Reload in a moment. If it keeps failing, write to {supportLink}.',
        { supportLink: <SupportLink /> },
      )}
    </>
  )
}

const PAPER = { light: '#faf7f1', dark: '#15120e' } as const

/** Tells the browser which colours to draw its own parts in, such as scroll bars and form fields. */
function ThemeMeta() {
  const theme = currentTheme()
  return theme === 'system' ? (
    <>
      <meta name="color-scheme" content="light dark" />
      <meta name="theme-color" media="(prefers-color-scheme: light)" content={PAPER.light} />
      <meta name="theme-color" media="(prefers-color-scheme: dark)" content={PAPER.dark} />
    </>
  ) : (
    <>
      <meta name="color-scheme" content={theme} />
      <meta name="theme-color" content={PAPER[theme]} />
    </>
  )
}

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang={currentLanguage()} data-theme={currentTheme()} className="h-full">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <ThemeMeta />
        <link rel="icon" href="/favicon.ico" sizes="32x32" />
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <Meta />
        <Links />
      </head>
      <body className="flex min-h-full flex-col">
        <div className="flex flex-1 flex-col">{children}</div>
        <StudioCredit />
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  )
}

function StudioCredit() {
  return (
    <footer className="px-6 pb-6 text-center">
      <a
        href="https://kronstadtsoft.ro"
        target="_blank"
        rel="noopener noreferrer"
        className="group inline-block text-[11px] uppercase tracking-[0.18em] text-ink-soft transition-colors hover:text-accent focus-visible:rounded-sm focus-visible:text-accent"
      >
        {rich(
          'Built by <span>Kronstadtsoft</span> <span2>↗</span2><span3> (opens in a new tab)</span3>',
          {
            span: (inner) => (
              <span className="text-ink decoration-accent underline-offset-4 transition-colors group-hover:text-accent group-hover:underline group-focus-visible:text-accent group-focus-visible:underline">
                {inner}
              </span>
            ),
            span2: (inner) => <span aria-hidden="true">{inner}</span>,
            span3: (inner) => <span className="sr-only">{inner}</span>,
          },
        )}
      </a>
    </footer>
  )
}

export default function App() {
  return <Outlet />
}

function FrontPageLink() {
  return <AccentLink href="/">{t('To the front page')}</AccentLink>
}

function DevStack({ error }: { error: unknown }) {
  if (!import.meta.env.DEV || !(error instanceof Error)) {
    return null
  }
  return (
    <pre className="mt-6 max-h-64 overflow-auto rounded-md border border-hairline bg-surface p-4 font-mono text-xs leading-relaxed text-ink-soft">
      <code>{error.stack}</code>
    </pre>
  )
}

function TryAgain({ error }: { error?: unknown }) {
  return (
    <>
      <AccentLink href="">{t('Try again')}</AccentLink> ·{' '}
      <AccentLink href="/">{t('The front page')}</AccentLink>
      {error === undefined ? null : <DevStack error={error} />}
    </>
  )
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  if (isRouteErrorResponse(error)) {
    if (error.status === NOT_FOUND) {
      return (
        <ErrorPage
          code="404"
          title={t('There is no page here')}
          documentTitle={t('Page not found')}
          footer={<FrontPageLink />}
        >
          {said(MISSING_NOTE)}
        </ErrorPage>
      )
    }
    const words = typeof error.data === 'string' && error.data !== '' ? said(error.data) : null
    if (error.status === UNAVAILABLE) {
      return (
        <ErrorPage
          code="503"
          title={t('Your ledger is out of reach')}
          documentTitle={t('Unavailable')}
          footer={<TryAgain />}
        >
          {words ?? <BrokenNote />}
        </ErrorPage>
      )
    }
    return (
      <ErrorPage
        code={String(error.status)}
        title={t('That request was refused')}
        documentTitle={t('Something went wrong')}
        footer={<FrontPageLink />}
      >
        {words ?? <RefusedNote />}
      </ErrorPage>
    )
  }

  return (
    <ErrorPage
      code="500"
      title={t('This is on us')}
      documentTitle={t('Something went wrong')}
      footer={<TryAgain error={error} />}
    >
      <BrokenNote />
    </ErrorPage>
  )
}
