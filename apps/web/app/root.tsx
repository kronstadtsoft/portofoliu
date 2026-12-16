import { isRouteErrorResponse, Links, Meta, Outlet, Scripts, ScrollRestoration } from 'react-router'
import type { Route } from './+types/root'
import { ErrorPage } from './components/error-page'
import { AccentLink } from './components/ui'
import './app.css'

const NOT_FOUND = 404

const MISSING_NOTE =
  'Nothing lives at this address. The link may be mistyped, or what it pointed to may since have been removed. Everything that does exist is reachable from the front page.'

const REFUSED_NOTE =
  'The server declined this one and did not say much about why. Going back and trying again is reasonable; if it keeps happening, it is worth mentioning to the owner.'

const BROKEN_NOTE =
  'The page failed while it was being put together. Nothing you did caused it, and nothing was changed. Reload in a moment; if it keeps failing, it is worth mentioning to the owner.'

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="color-scheme" content="light dark" />
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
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
        Built by{' '}
        <span className="text-ink decoration-accent underline-offset-4 transition-colors group-hover:text-accent group-hover:underline group-focus-visible:text-accent group-focus-visible:underline">
          Kronstadtsoft
        </span>{' '}
        <span aria-hidden="true">↗</span>
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    </footer>
  )
}

export default function App() {
  return <Outlet />
}

function FrontPageLink() {
  return <AccentLink href="/">To the front page</AccentLink>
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

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  if (isRouteErrorResponse(error)) {
    if (error.status === NOT_FOUND) {
      return (
        <ErrorPage code="404" title="There is no page here" footer={<FrontPageLink />}>
          {MISSING_NOTE}
        </ErrorPage>
      )
    }
    return (
      <ErrorPage
        code={String(error.status)}
        title="That request was refused"
        footer={<FrontPageLink />}
      >
        {error.statusText === '' ? REFUSED_NOTE : error.statusText}
      </ErrorPage>
    )
  }

  return (
    <ErrorPage
      code="500"
      title="This is on us"
      footer={
        <>
          <AccentLink href="">Try again</AccentLink> ·{' '}
          <AccentLink href="/">The front page</AccentLink>
          <DevStack error={error} />
        </>
      }
    >
      {BROKEN_NOTE}
    </ErrorPage>
  )
}
