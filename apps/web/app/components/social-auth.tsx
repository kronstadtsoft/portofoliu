import { SOCIAL_PROVIDER_LABELS, type SocialProvider } from '@portfolio/shared'
import type { ReactNode } from 'react'
import { phrase, rich, t } from '../i18n/text'
import { AccentLink } from './ui'

function AppleGlyph() {
  return (
    <svg aria-hidden="true" viewBox="0 0 18 18" className="h-4 w-4 shrink-0 fill-current">
      <path d="M14.94 9.54c-.02-1.97 1.61-2.92 1.68-2.96-.92-1.34-2.34-1.52-2.85-1.54-1.2-.12-2.36.71-2.97.71-.61 0-1.56-.69-2.57-.67-1.32.02-2.54.77-3.22 1.95-1.38 2.39-.35 5.93.99 7.87.66.95 1.44 2.02 2.47 1.98.99-.04 1.37-.64 2.57-.64 1.2 0 1.54.64 2.58.62 1.07-.02 1.74-.96 2.39-1.92.76-1.1 1.07-2.17 1.09-2.23-.02-.01-2.14-.82-2.16-3.17ZM12.97 3.74c.55-.67.92-1.59.82-2.52-.79.03-1.76.53-2.33 1.19-.51.59-.96 1.54-.84 2.45.89.07 1.8-.45 2.35-1.12Z" />
    </svg>
  )
}

function GoogleGlyph() {
  return (
    <svg aria-hidden="true" viewBox="0 0 18 18" className="h-4 w-4 shrink-0">
      <path
        fill="#4285F4"
        d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.71-1.57 2.68-3.89 2.68-6.62Z"
      />
      <path
        fill="#34A853"
        d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.71H.96v2.33A9 9 0 0 0 9 18Z"
      />
      <path
        fill="#FBBC05"
        d="M3.97 10.71A5.41 5.41 0 0 1 3.69 9c0-.59.1-1.17.28-1.71V4.96H.96A9 9 0 0 0 0 9c0 1.45.35 2.82.96 4.04l3.01-2.33Z"
      />
      <path
        fill="#EA4335"
        d="M9 3.58c1.32 0 2.51.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A9 9 0 0 0 .96 4.96l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z"
      />
    </svg>
  )
}

export const SOCIAL_ERROR_NOTES = {
  cancelled: phrase('Sign-in was cancelled. Nothing was changed.'),
  failed: phrase(
    'Could not complete sign-in with your provider. Try again or use email and password.',
  ),
  full: phrase(
    'Registration is full for now. Portofoliu admits a limited number of members while it grows.',
  ),
  'rate-limited': phrase(
    'Too many sign-in attempts from this connection. Wait a minute and try again.',
  ),
  unavailable: phrase('That sign-in method is not enabled on this server.'),
} as const

export type SocialErrorReason = keyof typeof SOCIAL_ERROR_NOTES

export function socialErrorReason(params: URLSearchParams): SocialErrorReason | null {
  const value = params.get('social')
  return value !== null && Object.hasOwn(SOCIAL_ERROR_NOTES, value)
    ? (value as SocialErrorReason)
    : null
}

const AGAIN_NOTES = {
  ...SOCIAL_ERROR_NOTES,
  'other-member': phrase(
    'That account is not linked to this membership. Nothing was changed. Choose the account you joined with.',
  ),
  confirmed: phrase('You signed in again. Finish within five minutes.'),
} as const

export type SocialReason = keyof typeof AGAIN_NOTES

/** What a member who was asked to sign in again is told when they come back to the page. */
export function socialNoteOf(params: URLSearchParams): string | null {
  const value = params.get('social')
  return value !== null && Object.hasOwn(AGAIN_NOTES, value)
    ? AGAIN_NOTES[value as keyof typeof AGAIN_NOTES]
    : null
}

/** The page to come back to, without the note an earlier attempt left on it. */
export function withoutSocialNote({
  pathname,
  search,
}: {
  readonly pathname: string
  readonly search: string
}): string {
  const params = new URLSearchParams(search)
  params.delete('social')
  return params.size === 0 ? pathname : `${pathname}?${params}`
}

/** Stands in for the password field of a member who has none. */
export function SignInAgain({
  providers,
  next,
  children,
}: {
  readonly providers: readonly SocialProvider[]
  readonly next: string
  readonly children: ReactNode
}) {
  return (
    <div className="max-w-lg space-y-2 text-xs leading-relaxed text-ink-soft">
      {providers.length === 0 ? (
        <p>
          {rich(
            'You have no password here, and this site cannot sign you in with Apple or Google in a browser. <a>Set a password by email</a> first.',
            { a: (inner) => <AccentLink to="/forgot-password">{inner}</AccentLink> },
          )}
        </p>
      ) : (
        <p>{children}</p>
      )}
      <div className="flex flex-wrap gap-3">
        {providers.map((provider) => (
          <a
            key={provider}
            href={`/auth/${provider}?again=1&next=${encodeURIComponent(next)}`}
            className="inline-flex min-h-11 items-center text-sm font-medium text-accent underline underline-offset-4"
          >
            {t('Sign in again with {value}', { value: SOCIAL_PROVIDER_LABELS[provider] })}
          </a>
        ))}
      </div>
    </div>
  )
}

export function SocialAuthButtons({
  apple,
  google,
  next,
}: {
  readonly apple: boolean
  readonly google: boolean
  readonly next?: string | null
}) {
  if (!apple && !google) {
    return null
  }
  const suffix = next ? `?next=${encodeURIComponent(next)}` : ''
  return (
    <div className="mt-8 space-y-3">
      {apple ? (
        <a
          href={`/auth/apple${suffix}`}
          className="flex min-h-11 w-full items-center justify-center gap-2.5 rounded-md bg-ink px-4 py-2.5 text-sm font-medium text-paper transition-opacity hover:opacity-90"
        >
          <AppleGlyph />
          <span>{t('Continue with Apple')}</span>
        </a>
      ) : null}
      {google ? (
        <a
          href={`/auth/google${suffix}`}
          className="flex min-h-11 w-full items-center justify-center gap-2.5 rounded-md border border-hairline bg-surface px-4 py-2.5 text-sm font-medium text-ink transition-colors hover:border-ink-soft"
        >
          <GoogleGlyph />
          <span>{t('Continue with Google')}</span>
        </a>
      ) : null}
      <div className="flex items-center gap-3 pt-2">
        <div className="h-px flex-1 bg-hairline" />
        <span className="font-mono text-[11px] uppercase tracking-widest text-ink-faint">
          {t('or')}
        </span>
        <div className="h-px flex-1 bg-hairline" />
      </div>
    </div>
  )
}
