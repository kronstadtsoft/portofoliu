import { createContext, type ReactNode, useContext, useMemo, useState } from 'react'
import { t } from '../i18n/text'
import { hideAmountsCookie } from '../lib/hide-amounts'

interface Amounts {
  readonly hidden: boolean
  readonly toggle: () => void
}

const AmountsContext = createContext<Amounts>({ hidden: false, toggle: () => undefined })

export const useAmounts = (): Amounts => useContext(AmountsContext)

/** What stands in for a member's own figure while amounts are hidden. */
const MASK = '•••••'

/**
 * Whether the member's own sums and quantities are covered on this browser. The server reads the
 * choice from a cookie, so the first paint is already covered. Market prices stay visible.
 */
export function AmountsProvider({
  initiallyHidden,
  children,
}: {
  initiallyHidden: boolean
  children: ReactNode
}) {
  const [hidden, setHidden] = useState(initiallyHidden)
  const value = useMemo(
    () => ({
      hidden,
      toggle: () => {
        // biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is missing from browsers we support.
        document.cookie = hideAmountsCookie(!hidden)
        setHidden(!hidden)
      },
    }),
    [hidden],
  )
  return <AmountsContext value={value}>{children}</AmountsContext>
}

/** The masked figure, read aloud as a word instead of five bullets. */
export function Masked({ className = '' }: { className?: string }) {
  return (
    <span className={className}>
      <span aria-hidden={true}>{MASK}</span>
      <span className="sr-only">{t('amount hidden')}</span>
    </span>
  )
}

export function HideAmountsButton({ className }: { className: string }) {
  const { hidden, toggle } = useAmounts()
  return (
    <button type="button" onClick={toggle} className={className}>
      {hidden ? t('Show amounts') : t('Hide amounts')}
    </button>
  )
}
