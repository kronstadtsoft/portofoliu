import { useEffect, useRef } from 'react'
import { phrase, said, t } from '../i18n/text'
import type { SortKey } from '../lib/research-list'

export type SortParam = SortKey | `-${SortKey}`

export function sortParam(key: SortKey, desc: boolean): SortParam {
  return desc ? `-${key}` : key
}

const SORT_OPTIONS: readonly { readonly value: SortParam; readonly label: string }[] = [
  { value: 'company', label: phrase('Company, A to Z') },
  { value: '-company', label: phrase('Company, Z to A') },
  { value: '-score', label: phrase('Checklist, most met first') },
  { value: 'score', label: phrase('Checklist, fewest met first') },
  { value: '-return', label: phrase('Expected return, high to low') },
  { value: 'return', label: phrase('Expected return, low to high') },
  { value: '-zone', label: phrase('Vs zone, high to low') },
  { value: 'zone', label: phrase('Vs zone, low to high') },
  { value: '-margin', label: phrase('Margin of safety, high to low') },
  { value: 'margin', label: phrase('Margin of safety, low to high') },
]

// A pick made before the page hydrated changed the select but sent nothing, so it is sent now.
export function SortSelect({ value }: { value: SortParam }) {
  const ref = useRef<HTMLSelectElement>(null)
  useEffect(() => {
    if (ref.current !== null && ref.current.value !== value) {
      ref.current.form?.requestSubmit()
    }
  }, [value])
  return (
    <label className="block basis-full sm:basis-auto lg:hidden">
      <span className="sr-only">{t('Sort by')}</span>
      <select
        ref={ref}
        name="sort"
        defaultValue={value}
        onChange={(event) => {
          event.currentTarget.form?.requestSubmit()
        }}
        className="w-full rounded-md border border-hairline bg-surface px-2.5 py-1.5 text-sm transition-colors"
      >
        {SORT_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {said(option.label)}
          </option>
        ))}
      </select>
    </label>
  )
}
