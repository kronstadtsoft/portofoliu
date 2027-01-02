import { CMS_ORIGIN, type UserRole } from '@portfolio/shared'
import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { Form, Link, useLocation, useNavigation } from 'react-router'
import { phrase, rich, said, t } from '../i18n/text'
import { HideAmountsButton } from './amounts'
import { SampleBanner } from './sample-banner'
import { FOOTER_LINK } from './ui'

const NAV = [
  { to: '/', label: phrase('Net worth'), also: ['/summary', '/alerts'] },
  {
    to: '/holdings',
    label: phrase('Holdings'),
    also: ['/accounts', '/transactions', '/return', '/exposure', '/targets'],
  },
  { to: '/research', label: phrase('Research') },
  { to: '/policy', label: phrase('Methodology') },
  { to: '/calendar', label: phrase('Calendar') },
] as const

const SETTINGS = { to: '/settings', label: phrase('Settings'), also: ['/templates'] } as const

const CMS_ADMIN = `${CMS_ORIGIN}/admin`

export function Wordmark() {
  return (
    <span className="font-display text-lg font-semibold tracking-tightest">
      {rich('Portofoliu<span>.</span>', {
        span: (inner) => <span className="text-accent">{inner}</span>,
      })}
    </span>
  )
}

export const REPOSITORY_URL = 'https://github.com/kronstadtsoft/portofoliu'

export function Colophon() {
  return (
    <p className="text-[11px] uppercase tracking-[0.18em] text-ink-faint">
      <Link to="/assistants" className={FOOTER_LINK}>
        {t('AI assistants')}
      </Link>{' '}
      ·{' '}
      <a href={REPOSITORY_URL} target="_blank" rel="noopener noreferrer" className={FOOTER_LINK}>
        {rich('GitHub<span> (opens in a new tab)</span>', {
          span: (inner) => <span className="sr-only">{inner}</span>,
        })}
      </a>{' '}
      ·{' '}
      <Link to="/privacy" className={FOOTER_LINK}>
        {t('Privacy')}
      </Link>{' '}
      ·{' '}
      <Link to="/terms" className={FOOTER_LINK}>
        {t('Terms')}
      </Link>
    </p>
  )
}

// The 44 px hit area reaches 6 px past the pill, so the phone nav leaves 12 px between its rows.
// Narrower on a phone, where all five sections have to fit one row from 360 px up.
const NAV_PILL =
  "block rounded-md px-3 py-1.5 text-sm max-md:px-1.5 max-md:text-[13px] max-[24.25rem]:px-1 max-md:relative max-md:after:absolute max-md:after:inset-x-0 max-md:after:-inset-y-1.5 max-md:after:content-['']"

function navClass(current: boolean): string {
  return current
    ? `${NAV_PILL} bg-accent-wash font-medium text-accent`
    : `${NAV_PILL} text-ink-soft transition-colors hover:bg-accent-wash hover:text-ink`
}

type Section = (typeof NAV)[number] | typeof SETTINGS

const under = (pathname: string, prefix: string): boolean =>
  pathname === prefix || pathname.startsWith(`${prefix}/`)

/**
 * The one test of which section a page belongs to, for the highlight and for `aria-current`
 * alike. A section owns the pages filed under it too: accounts belong to Holdings.
 */
function isCurrent(item: Section, pathname: string): boolean {
  const also: readonly string[] = 'also' in item ? item.also : []
  // Every path is under `/`, so the dashboard counts by itself alone.
  const own = item.to === '/' ? pathname === '/' : under(pathname, item.to)
  return own || also.some((prefix) => under(pathname, prefix))
}

function NavItem({ item }: { item: Section }) {
  const current = isCurrent(item, useLocation().pathname)
  return (
    <Link to={item.to} aria-current={current ? 'page' : undefined} className={navClass(current)}>
      {said(item.label)}
    </Link>
  )
}

const TOP_LINK =
  "rounded-md px-2 py-1 text-xs text-ink-faint underline-offset-2 hover:text-ink hover:underline max-md:relative max-md:after:absolute max-md:after:inset-x-0 max-md:after:-inset-y-3 max-md:after:content-['']"

function SignOut({ className }: { className: string }) {
  return (
    <Form method="post" action="/logout" className={className}>
      <button type="submit" className={TOP_LINK}>
        {t('Sign out')}
      </button>
    </Form>
  )
}

function PhoneSettings() {
  const current = isCurrent(SETTINGS, useLocation().pathname)
  return (
    <Link
      to={SETTINGS.to}
      aria-current={current ? 'page' : undefined}
      className={`${TOP_LINK} ${current ? 'font-medium text-accent' : ''}`}
    >
      {said(SETTINGS.label)}
    </Link>
  )
}

export function SkipLink({ target }: { target: string }) {
  return (
    <a
      href={`#${target}`}
      className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:border focus:border-hairline focus:bg-surface focus:px-3 focus:py-2 focus:text-sm"
    >
      {t('Skip to content')}
    </a>
  )
}

/**
 * Moves focus to the new page's heading when the path changes, so a screen reader announces
 * where a link led. A change of query only (a filter, a sort, a range) leaves focus alone.
 */
function useFocusOnNavigate() {
  const { pathname } = useLocation()
  const shown = useRef(pathname)
  useEffect(() => {
    if (shown.current === pathname) {
      return
    }
    shown.current = pathname
    document.querySelector<HTMLElement>('main h1')?.focus()
  }, [pathname])
}

const PENDING_DELAY_MS = 150

function usePendingShown(): boolean {
  const pending = useNavigation().state !== 'idle'
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (!pending) {
      setShown(false)
      return
    }
    const timer = setTimeout(() => {
      setShown(true)
    }, PENDING_DELAY_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [pending])
  return shown
}

function PendingBar({ shown }: { shown: boolean }) {
  return (
    <div
      role="progressbar"
      aria-label={t('Loading')}
      aria-hidden={!shown}
      className={`pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden transition-opacity duration-200 ${
        shown ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <div className="h-full w-1/3 bg-accent motion-safe:animate-pending motion-reduce:w-full" />
    </div>
  )
}

export function Shell({
  email,
  role,
  sample = false,
  children,
}: {
  email: string
  role: UserRole
  /** A visitor in the sample ledger has no settings to open and no session to end. */
  sample?: boolean
  children: ReactNode
}) {
  const pending = usePendingShown()
  const mainId = useId()
  useFocusOnNavigate()
  return (
    <div className="flex flex-1">
      <SkipLink target={mainId} />
      <PendingBar shown={pending} />
      <aside className="sticky top-0 flex h-dvh w-52 shrink-0 flex-col border-r border-hairline px-4 py-6 max-md:hidden">
        <Wordmark />
        <nav aria-label={t('Main')} className="mt-8 space-y-0.5">
          {NAV.map((item) => (
            <NavItem key={item.to} item={item} />
          ))}
          {role === 'owner' ? (
            <a
              href={CMS_ADMIN}
              target="_blank"
              rel="noreferrer"
              className="block rounded-md px-3 py-1.5 text-sm text-ink-soft transition-colors hover:bg-accent-wash hover:text-ink"
            >
              {t('Admin ↗')}
            </a>
          ) : null}
        </nav>
        <div className="mt-auto space-y-2 border-t border-hairline pt-4">
          {sample ? null : (
            <>
              <NavItem item={SETTINGS} />
              <p className="truncate px-3 text-xs text-ink-faint" title={email}>
                {email}
              </p>
            </>
          )}
          <HideAmountsButton className={`mx-1 block ${TOP_LINK}`} />
          {sample ? null : <SignOut className="px-1" />}
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="space-y-1.5 border-b border-hairline px-5 pt-4 pb-1.5 md:hidden">
          <div className="flex items-center justify-between gap-3">
            <Wordmark />
            <div className="-mr-2 flex items-center gap-1">
              <HideAmountsButton className={TOP_LINK} />
              {sample ? null : (
                <>
                  <PhoneSettings />
                  <SignOut className="" />
                </>
              )}
            </div>
          </div>
          <nav
            aria-label={t('Main')}
            className="-mx-2 flex flex-wrap max-[24.25rem]:-mx-3 gap-y-3 py-1.5"
          >
            {NAV.map((item) => (
              <NavItem key={item.to} item={item} />
            ))}
          </nav>
        </header>
        <main
          id={mainId}
          tabIndex={-1}
          aria-busy={pending || undefined}
          className="mx-auto w-full max-w-5xl px-5 py-8 focus:outline-none md:px-10 md:py-10"
        >
          <p data-print="only" className="mb-6 hidden text-xs text-ink-soft">
            <Wordmark /> · {email}
          </p>
          {sample ? <SampleBanner /> : null}
          {children}
        </main>
      </div>
    </div>
  )
}
