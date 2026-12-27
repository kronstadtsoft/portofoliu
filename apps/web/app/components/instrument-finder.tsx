import { HOLDING_KIND_LABELS } from '@portfolio/shared'
import type { InstrumentMatch } from '@portfolio/shared/instruments'
import { useEffect, useRef, useState } from 'react'
import { phrase, said, t } from '../i18n/text'
import { controlClass, useHydrated } from './form'
import { Button, KICKER } from './ui'

const INPUT_ID = 'instrument-search'

const FAILED = phrase('The search did not answer. Try again, or type the symbol yourself.')

const SIGNED_OUT = phrase('You are signed out. Reload the page to sign in again.')

type Search =
  | { readonly state: 'idle' | 'busy' }
  | { readonly state: 'failed'; readonly message: string }
  | { readonly state: 'found'; readonly matches: readonly InstrumentMatch[] }
  | { readonly state: 'picked'; readonly match: InstrumentMatch }

async function askFor(query: string, signal: AbortSignal): Promise<Search> {
  const response = await fetch(`/holdings/find?${new URLSearchParams({ q: query })}`, { signal })
  // An ended session is sent to the sign-in page.
  if (response.redirected) {
    return { state: 'failed', message: SIGNED_OUT }
  }
  const body = (await response.json()) as {
    readonly matches?: readonly InstrumentMatch[]
    readonly error?: string
  }
  return body.matches === undefined
    ? { state: 'failed', message: body.error ?? FAILED }
    : { state: 'found', matches: body.matches }
}

function statusLine(search: Search): string {
  if (search.state === 'busy') {
    return t('Searching…')
  }
  if (search.state === 'picked') {
    return t('Filled in {name} ({symbol}). Add the quantity below.', {
      name: search.match.name,
      symbol: search.match.symbol,
    })
  }
  if (search.state === 'failed') {
    return said(search.message)
  }
  if (search.state !== 'found') {
    return ''
  }
  return search.matches.length === 0
    ? t('Nothing found. Try the ticker or the ISIN, or fill in the form yourself.')
    : t('Pick the listing you own. The same share or fund can trade in several currencies.')
}

/** Fills the form from a listing found by name, ticker or ISIN. */
export function InstrumentFinder({ onPick }: { onPick: (match: InstrumentMatch) => void }) {
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState<Search>({ state: 'idle' })
  const running = useRef<AbortController | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const hydrated = useHydrated()

  useEffect(() => () => running.current?.abort(), [])

  if (!hydrated) {
    return null
  }

  const run = async (): Promise<void> => {
    running.current?.abort()
    const controller = new AbortController()
    running.current = controller
    setSearch({ state: 'busy' })
    const result = await askFor(query, controller.signal).catch(
      (): Search => ({ state: 'failed', message: FAILED }),
    )
    if (!controller.signal.aborted) {
      setSearch(result)
    }
  }

  const status = statusLine(search)
  const failed = search.state === 'failed'

  return (
    <section className="rounded-md border border-hairline p-4">
      <label htmlFor={INPUT_ID} className={`mb-1.5 block ${KICKER}`}>
        {t('Find a share or fund')}
      </label>
      <div className="flex gap-2">
        <input
          ref={input}
          id={INPUT_ID}
          type="search"
          value={query}
          autoComplete="off"
          placeholder={t('Its name, ticker or ISIN')}
          aria-invalid={failed || undefined}
          aria-describedby={`${INPUT_ID}-hint ${INPUT_ID}-status`}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            // Enter would send the form around it.
            if (event.key === 'Enter') {
              event.preventDefault()
              void run()
            }
          }}
          className={controlClass(failed, 'min-w-0')}
        />
        <Button type="button" variant="quiet" onClick={() => void run()}>
          {t('Find')}
        </Button>
      </div>
      <p id={`${INPUT_ID}-hint`} className="mt-1.5 text-xs text-ink-faint">
        {t(
          'Optional. What you type here goes to Yahoo Finance, without your name or anything else.',
        )}
      </p>
      <p
        id={`${INPUT_ID}-status`}
        role="status"
        className={status === '' ? '' : `mt-3 text-xs ${failed ? 'text-down' : 'text-ink-soft'}`}
      >
        {status}
      </p>
      {search.state === 'found' && search.matches.length > 0 ? (
        <ul className="mt-2 divide-y divide-hairline border-t border-hairline">
          {search.matches.map((match) => (
            <li key={match.symbol}>
              <button
                type="button"
                onClick={() => {
                  setSearch({ state: 'picked', match })
                  onPick(match)
                  // The button pressed goes away with the list.
                  input.current?.focus()
                }}
                className="flex w-full items-baseline justify-between gap-3 px-1 py-2.5 text-left text-sm transition-colors hover:bg-accent-wash"
              >
                <span className="min-w-0">
                  <span className="block break-words">{match.name}</span>
                  <span className="block text-xs text-ink-faint">
                    {[said(HOLDING_KIND_LABELS[match.kind]), match.exchange]
                      .filter((part) => part !== null)
                      .join(' · ')}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-xs">{match.symbol}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
