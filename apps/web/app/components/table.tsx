import type { ReactNode } from 'react'

export function Ledger({ children, label }: { children: ReactNode; label: string }) {
  return (
    <section className="overflow-x-auto" tabIndex={0} aria-label={label}>
      <table className="w-full border-collapse text-sm">{children}</table>
    </section>
  )
}

export function LedgerHead({ children }: { children: ReactNode }) {
  return (
    <thead>
      <tr className="border-b border-hairline text-left text-[11px] font-medium uppercase tracking-[0.14em] text-ink-faint">
        {children}
      </tr>
    </thead>
  )
}

export function Th({
  children,
  align = 'left',
  collapse = false,
}: {
  children?: ReactNode
  align?: 'left' | 'right'
  collapse?: boolean
}) {
  return (
    <th
      scope="col"
      className={`py-2.5 pr-3 font-medium sm:pr-4 ${align === 'right' ? 'text-right' : ''} ${
        collapse ? 'max-sm:hidden' : ''
      }`}
    >
      {children}
    </th>
  )
}

export function LedgerBody({ children }: { children: ReactNode }) {
  return <tbody className="divide-y divide-hairline">{children}</tbody>
}

export function Row({ children }: { children: ReactNode }) {
  return <tr className="transition-colors hover:bg-accent-wash">{children}</tr>
}

export function Td({
  children,
  align = 'left',
  collapse = false,
}: {
  children?: ReactNode
  align?: 'left' | 'right'
  collapse?: boolean
}) {
  return (
    <td
      className={`py-3 pr-3 sm:pr-4 ${align === 'right' ? 'text-right' : ''} ${
        collapse ? 'max-sm:hidden' : ''
      }`}
    >
      {children}
    </td>
  )
}
