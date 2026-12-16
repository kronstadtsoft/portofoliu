import { useEffect, useRef, useState } from 'react'
import { useNavigation } from 'react-router'
import { TURNSTILE_FIELD, type TurnstileAction } from '../lib/turnstile'
import { KICKER, Notice } from './ui'

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

interface RenderOptions {
  readonly sitekey: string
  readonly action: string
  readonly size: string
  readonly 'response-field': boolean
  readonly callback: (token: string) => void
  readonly 'expired-callback': () => void
  readonly 'error-callback': () => void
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
  const existing = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_URL}"]`)
  if (existing !== null) {
    existing.addEventListener('load', onReady)
    return
  }
  const script = document.createElement('script')
  script.src = SCRIPT_URL
  script.async = true
  script.defer = true
  script.addEventListener('load', onReady)
  document.head.appendChild(script)
}

export function TurnstileField({
  siteKey,
  action,
}: {
  siteKey: string | null
  action: TurnstileAction
}) {
  const holder = useRef<HTMLDivElement>(null)
  const widget = useRef<string | undefined>(undefined)
  const [token, setToken] = useState('')
  const submitting = useNavigation().state === 'submitting'
  const spent = useRef(submitting)

  useEffect(() => {
    if (siteKey === null) {
      return undefined
    }
    let cancelled = false

    const draw = () => {
      const api = globalThis.turnstile
      if (cancelled || api === undefined || holder.current === null) {
        return
      }
      widget.current = api.render(holder.current, {
        sitekey: siteKey,
        action,
        size: 'flexible',
        'response-field': false,
        callback: setToken,
        'expired-callback': () => setToken(''),
        'error-callback': () => setToken(''),
      })
    }

    if (globalThis.turnstile === undefined) {
      loadScript(draw)
    } else {
      draw()
    }

    return () => {
      cancelled = true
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
    setToken('')
  }, [submitting])

  if (siteKey === null) {
    return (
      <Notice tone="alert" title="Bot protection">
        This form is closed until its human check is configured. Nothing you type here would be
        sent.
      </Notice>
    )
  }

  return (
    <div className="block">
      <span className={`mb-1.5 block ${KICKER}`}>Human check</span>
      <div ref={holder} className="min-h-[65px] overflow-hidden rounded-md" />
      <input type="hidden" name={TURNSTILE_FIELD} value={token} readOnly={true} />
    </div>
  )
}
