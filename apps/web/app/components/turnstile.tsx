import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useNavigation } from 'react-router'
import { rich, t } from '../i18n/text'
import { currentTheme } from '../lib/theme'
import { TURNSTILE_FIELD, TURNSTILE_SCRIPT_URL, type TurnstileAction } from '../lib/turnstile'
import { KICKER, Notice } from './ui'

interface RenderOptions {
  readonly sitekey: string
  readonly action: string
  readonly appearance: 'always' | 'execute' | 'interaction-only'
  readonly size: string
  readonly 'response-field': boolean
  readonly theme: 'auto' | 'light' | 'dark'
  readonly callback: (token: string) => void
  readonly 'expired-callback': () => void
  readonly 'error-callback': () => void
  readonly 'before-interactive-callback': () => void
  readonly 'after-interactive-callback': () => void
}

interface TurnstileApi {
  readonly render: (element: HTMLElement, options: RenderOptions) => string
  readonly remove: (widgetId: string) => void
  readonly reset: (widgetId: string) => void
}

declare global {
  var turnstile: TurnstileApi | undefined
}

function loadScript(onReady: () => void): void {
  const existing = document.querySelector<HTMLScriptElement>(
    `script[src="${TURNSTILE_SCRIPT_URL}"]`,
  )
  if (existing !== null) {
    existing.addEventListener('load', onReady)
    return
  }
  const script = document.createElement('script')
  script.src = TURNSTILE_SCRIPT_URL
  script.async = true
  script.defer = true
  script.addEventListener('load', onReady)
  document.head.appendChild(script)
}

type CheckState = 'running' | 'ready' | 'failed'

interface CheckProgress {
  token: string
  state: CheckState
}

/** The submit label of a form with a human check: waiting on the check, sending, or idle. */
export function checkedLabel(
  state: { waiting: boolean; busy: boolean },
  idle: string,
  sending: string,
): string {
  if (state.waiting) {
    return t('Checking…')
  }
  return state.busy ? sending : idle
}

// The form stays sendable while the check runs: a press that comes too early is held, the
// button says so through `onWaiting`, and the form sends itself once the token arrives.
export function TurnstileField({
  siteKey,
  action,
  onWaiting,
}: {
  siteKey: string | null
  action: TurnstileAction
  onWaiting?: (waiting: boolean) => void
}) {
  const holder = useRef<HTMLDivElement>(null)
  const widget = useRef<string | undefined>(undefined)
  const [token, setToken] = useState('')
  const [state, setState] = useState<CheckState>('running')
  const [interactive, setInteractive] = useState(false)
  const latest = useRef<CheckProgress>({ token: '', state: 'running' })
  // The form of a press made before the token arrived, waiting to be sent again.
  const held = useRef<HTMLFormElement | undefined>(undefined)
  const waiting = useRef(onWaiting)
  waiting.current = onWaiting
  const submitting = useNavigation().state === 'submitting'
  const spent = useRef(submitting)

  useEffect(() => {
    if (siteKey === null) {
      return undefined
    }
    let cancelled = false
    const form = holder.current?.closest('form') ?? undefined

    const hold = (next: boolean) => {
      held.current = next ? form : undefined
      waiting.current?.(next)
    }

    const settle = (value: string, next: CheckState) => {
      latest.current = { token: value, state: next }
      setToken(value)
      setState(next)
    }

    const draw = () => {
      const api = globalThis.turnstile
      const theme = currentTheme()
      if (cancelled || api === undefined || holder.current === null) {
        return
      }
      widget.current = api.render(holder.current, {
        sitekey: siteKey,
        action,
        appearance: 'interaction-only',
        size: 'flexible',
        theme: theme === 'system' ? 'auto' : theme,
        'response-field': false,
        callback: (value) => {
          const pressed = held.current
          if (pressed === undefined) {
            settle(value, 'ready')
            return
          }
          // The hidden field must hold the token before the held press is sent again.
          flushSync(() => settle(value, 'ready'))
          hold(false)
          pressed.requestSubmit()
        },
        'expired-callback': () => settle('', 'running'),
        'error-callback': () => {
          settle('', 'failed')
          hold(false)
        },
        'before-interactive-callback': () => setInteractive(true),
        'after-interactive-callback': () => setInteractive(false),
      })
    }

    const holdEarlyPress = (event: SubmitEvent) => {
      if (latest.current.token !== '') {
        return
      }
      event.preventDefault()
      if (latest.current.state === 'running') {
        hold(true)
      }
    }
    form?.addEventListener('submit', holdEarlyPress)

    if (globalThis.turnstile === undefined) {
      loadScript(draw)
    } else {
      draw()
    }

    return () => {
      cancelled = true
      form?.removeEventListener('submit', holdEarlyPress)
      if (widget.current !== undefined) {
        globalThis.turnstile?.remove(widget.current)
        widget.current = undefined
      }
    }
  }, [siteKey, action])

  useEffect(() => {
    const settled = spent.current && !submitting
    spent.current = submitting
    if (!settled || widget.current === undefined) {
      return
    }
    globalThis.turnstile?.reset(widget.current)
    latest.current = { token: '', state: 'running' }
    setToken('')
    setState('running')
    setInteractive(false)
  }, [submitting])

  const retry = () => {
    if (widget.current !== undefined) {
      globalThis.turnstile?.reset(widget.current)
    }
    latest.current = { token: '', state: 'running' }
    setState('running')
  }

  if (siteKey === null) {
    return (
      <Notice tone="alert" title={t('Bot protection')}>
        {t(
          'This form is closed until its human check is configured. Nothing you type here would be sent.',
        )}
      </Notice>
    )
  }

  return (
    <div>
      {interactive ? <span className={`mb-1.5 block ${KICKER}`}>{t('Human check')}</span> : null}
      <div
        ref={holder}
        className={interactive ? 'min-h-[65px] overflow-hidden rounded-md' : 'overflow-hidden'}
      />
      <input type="hidden" name={TURNSTILE_FIELD} value={token} readOnly={true} />
      <noscript>
        <Notice tone="alert">
          {t(
            'This form needs JavaScript for its human check. Turn JavaScript on and reload the page.',
          )}
        </Notice>
      </noscript>
      {state === 'failed' ? (
        <div className="mt-2">
          <Notice tone="alert">
            {rich(
              'The human check could not finish. Nothing was sent. <button>Run it again</button>',
              {
                button: (inner) => (
                  <button type="button" className="underline underline-offset-2" onClick={retry}>
                    {inner}
                  </button>
                ),
              },
            )}
          </Notice>
        </div>
      ) : null}
    </div>
  )
}
