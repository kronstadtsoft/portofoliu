import { isRouteErrorResponse, useLocation, useRouteError } from 'react-router'
import { CMS_UNAVAILABLE, READ_REFUSED } from '../lib/cms-read'
import { SupportLink } from './error-page'
import { AccentLink, Notice, type NoticeTone, PageHeading } from './ui'

const NOT_FOUND = 404

const FORBIDDEN = 403

const UNAVAILABLE = 503

const HOLDINGS = { to: '/holdings', label: 'Holdings' }
const RESEARCH = { to: '/research', label: 'Research' }
const SETTINGS = { to: '/settings', label: 'Settings' }
const NET_WORTH = { to: '/', label: 'Net worth' }

const SECTIONS: Readonly<Record<string, { readonly to: string; readonly label: string }>> = {
  accounts: HOLDINGS,
  holdings: HOLDINGS,
  research: RESEARCH,
  artifacts: RESEARCH,
  policy: { to: '/policy', label: 'Methodology' },
  calendar: { to: '/calendar', label: 'Calendar' },
  templates: SETTINGS,
  settings: SETTINGS,
}

function backLink(pathname: string): { readonly to: string; readonly label: string } {
  const section = SECTIONS[pathname.split('/')[1] ?? '']
  return section === undefined || section.to === pathname ? NET_WORTH : section
}

interface Shown {
  readonly title: string
  readonly tone: NoticeTone
  readonly body: React.ReactNode
}

function textOf(data: unknown): string | null {
  return typeof data === 'string' && data !== '' ? data : null
}

function shown(error: unknown): Shown {
  if (isRouteErrorResponse(error)) {
    if (error.status === NOT_FOUND) {
      return {
        title: 'Not found',
        tone: 'quiet',
        body: 'There is nothing at this address. It may have been deleted, or the link may be wrong.',
      }
    }
    if (error.status === FORBIDDEN) {
      return { title: 'Not allowed', tone: 'warn', body: textOf(error.data) ?? READ_REFUSED }
    }
    if (error.status === UNAVAILABLE) {
      return { title: 'Out of reach', tone: 'warn', body: textOf(error.data) ?? CMS_UNAVAILABLE }
    }
    return {
      title: `Error ${error.status}`,
      tone: 'alert',
      body: textOf(error.data) ?? 'This page could not be loaded. Reload in a moment.',
    }
  }
  return {
    title: 'Nothing came back',
    tone: 'warn',
    body:
      import.meta.env.DEV && error instanceof Error ? (
        error.message
      ) : (
        <>
          This page could not reach your ledger. Nothing is out of date; the data is missing from
          this page only. Reload in a moment. If it keeps happening, write to <SupportLink />.
        </>
      ),
  }
}

export function RouteErrorBoundary() {
  const error = useRouteError()
  const { pathname } = useLocation()
  const { title, tone, body } = shown(error)
  const back = backLink(pathname)
  return (
    <div className="max-w-xl space-y-6">
      <title>{`${title} — Portofoliu`}</title>
      <PageHeading title={title} />
      <Notice tone={tone}>{body}</Notice>
      <p className="text-sm">
        <AccentLink to={back.to}>Back to {back.label}</AccentLink>
      </p>
    </div>
  )
}
