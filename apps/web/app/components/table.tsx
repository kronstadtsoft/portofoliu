import { type ReactNode, useEffect, useRef, useState } from 'react'

/**
 * Below which width a secondary column folds away. `sm` suits a page with room to spare; `lg` is
 * for the signed-in shell, whose sidebar leaves a tablet too little room for every column.
 */
export type Collapse = 'sm' | 'lg'

const COLLAPSED: Record<Collapse, string> = { sm: 'max-sm:hidden', lg: 'max-lg:hidden' }

/** The line in the first cell that carries a folded column's content while it is hidden. */
export const FOLDED: Record<Collapse, string> = { sm: 'sm:hidden', lg: 'lg:hidden' }

/** True while the element is wider inside than out, so it scrolls sideways. */
function useOverflow<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [overflows, setOverflows] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (element === null) {
      return
    }
    const measure = () => {
      setOverflows(element.scrollWidth > element.clientWidth + 1)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [])
  return { ref, overflows }
}

/**
 * A table that scrolls sideways only as a last resort. It becomes a focusable, named region
 * only while it actually scrolls, so a keyboard can reach the hidden columns without every
 * ledger costing a tab stop and a landmark.
 */
function Scroller({ children, label }: { children: ReactNode; label: string }) {
  const { ref, overflows } = useOverflow<HTMLDivElement>()
  const region = overflows ? { role: 'region', 'aria-label': label, tabIndex: 0 } : {}
  return (
    <div ref={ref} className="overflow-x-auto" {...region}>
      {children}
    </div>
  )
}

export function Ledger({ children, label }: { children: ReactNode; label: string }) {
  return (
    <Scroller label={label}>
      <table aria-label={label} className="w-full border-collapse text-sm">
        {children}
      </table>
    </Scroller>
  )
}

export const HEAD_ROW =
  'border-b border-hairline text-left text-[11px] font-medium uppercase tracking-[0.14em] text-ink-faint'

export function LedgerHead({ children }: { children: ReactNode }) {
  return (
    <thead>
      <tr className={HEAD_ROW}>{children}</tr>
    </thead>
  )
}

function cellClass(align: 'left' | 'right', collapse: Collapse | undefined): string {
  return `${align === 'right' ? 'text-right' : ''} ${collapse === undefined ? '' : COLLAPSED[collapse]}`
}

/** The last column of a ledger may end at the card's own padding, leaving a phone more room. */
function endPad(flush: boolean): string {
  return flush ? '' : 'pr-3 sm:pr-4'
}

export function Th({
  children,
  align = 'left',
  collapse,
  flush = false,
}: {
  children?: ReactNode
  align?: 'left' | 'right'
  collapse?: Collapse
  flush?: boolean
}) {
  return (
    <th scope="col" className={`py-2.5 font-medium ${endPad(flush)} ${cellClass(align, collapse)}`}>
      {children}
    </th>
  )
}

export function LedgerBody({ children }: { children: ReactNode }) {
  return <tbody className="divide-y divide-hairline">{children}</tbody>
}

export function Row({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <tr className={`transition-colors hover:bg-accent-wash ${className}`}>{children}</tr>
}

export function Td({
  children,
  align = 'left',
  collapse,
  flush = false,
  className = '',
}: {
  children?: ReactNode
  align?: 'left' | 'right'
  collapse?: Collapse
  flush?: boolean
  className?: string
}) {
  return (
    <td className={`py-3 ${endPad(flush)} ${cellClass(align, collapse)} ${className}`}>
      {children}
    </td>
  )
}
