import { CMS_ORIGIN, type UserRole } from '@portfolio/shared'
import { type ReactNode, useEffect, useState } from 'react'
import { Form, Link, NavLink, useNavigation } from 'react-router'
import { FOOTER_LINK } from './ui'

const NAV = [
  { to: '/', label: 'Net worth' },
  { to: '/holdings', label: 'Holdings' },
  { to: '/research', label: 'Research' },
  { to: '/policy', label: 'Methodology' },
  { to: '/calendar', label: 'Calendar' },
] as const

const SETTINGS = { to: '/settings', label: 'Settings' } as const

const CMS_ADMIN = `${CMS_ORIGIN}/admin`

export function Wordmark() {
  return (
    <span className="font-display text-lg font-semibold tracking-tightest">
      Portofoliu<span className="text-accent">.</span>
    </span>
  )
}

export function Colophon() {
  return (
    <p className="text-[11px] uppercase tracking-[0.18em] text-ink-faint">
      Private · Est. 2026 ·{' '}
      <Link to="/assistants" className={FOOTER_LINK}>
        AI assistants
      </Link>{' '}
      ·{' '}
      <Link to="/privacy" className={FOOTER_LINK}>
        Privacy
      </Link>{' '}
      ·{' '}
      <Link to="/terms" className={FOOTER_LINK}>
        Terms
      </Link>
    </p>
  )
}

// The 44 px hit area reaches 6 px past the pill; the phone nav's py-1.5 must hold it, because
// overflow-x-auto also clips vertically.
const NAV_PILL =
  "block rounded-md px-3 py-1.5 text-sm max-md:relative max-md:after:absolute max-md:after:inset-x-0 max-md:after:-inset-y-1.5 max-md:after:content-['']"

function navClass({ isActive }: { isActive: boolean }): string {
  return isActive
    ? `${NAV_PILL} bg-accent-wash font-medium text-accent`
    : `${NAV_PILL} text-ink-soft transition-colors hover:bg-accent-wash hover:text-ink`
}

function NavItem({ item }: { item: (typeof NAV)[number] | typeof SETTINGS }) {
  return (
    <NavLink to={item.to} end={item.to === '/'} className={navClass}>
      {item.label}
    </NavLink>
  )
}

function SignOut({ className }: { className: string }) {
  return (
    <Form method="post" action="/logout" className={className}>
      <button
        type="submit"
        className="rounded-md px-2 py-1 text-xs text-ink-faint underline-offset-2 hover:text-ink hover:underline max-md:relative max-md:after:absolute max-md:after:inset-x-0 max-md:after:-top-4 max-md:after:-bottom-1 max-md:after:content-['']"
      >
        Sign out
      </button>
    </Form>
  )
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
      aria-label="Loading"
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
  children,
}: {
  email: string
  role: UserRole
  children: ReactNode
}) {
  const pending = usePendingShown()
  return (
    <div className="flex flex-1">
      <PendingBar shown={pending} />
      <aside className="sticky top-0 flex h-dvh w-52 shrink-0 flex-col border-r border-hairline px-4 py-6 max-md:hidden">
        <Wordmark />
        <nav className="mt-8 space-y-0.5">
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
              Admin ↗
            </a>
          ) : null}
        </nav>
        <div className="mt-auto space-y-2 border-t border-hairline pt-4">
          <NavItem item={SETTINGS} />
          <p className="truncate px-3 text-xs text-ink-faint" title={email}>
            {email}
          </p>
          <SignOut className="px-1" />
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="space-y-1.5 border-b border-hairline px-5 pt-4 pb-1.5 md:hidden">
          <div className="flex items-center justify-between">
            <Wordmark />
            <SignOut className="-mr-2" />
          </div>
          <nav className="-mx-2 flex gap-1 overflow-x-auto whitespace-nowrap px-2 py-1.5 [scrollbar-width:none]">
            {NAV.map((item) => (
              <NavItem key={item.to} item={item} />
            ))}
            <NavItem item={SETTINGS} />
          </nav>
        </header>
        <main
          aria-busy={pending || undefined}
          className="mx-auto w-full max-w-5xl px-5 py-8 md:px-10 md:py-10"
        >
          {children}
        </main>
      </div>
    </div>
  )
}
