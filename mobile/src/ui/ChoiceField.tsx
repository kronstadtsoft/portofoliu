import { useState } from 'react'
import { View } from 'react-native'
import { choicesFor } from '@/lib/exposure'
import type { Choice } from '@/lib/types'
import { ChipWrap } from './forms'
import { Chip, Kicker, Note, SearchField } from './primitives'

/** More than this cannot be looked through as chips. */
const SHOWN_AT_ONCE = 15

const MATCHES = 8

/** One of a list, or none of it. A long list is searched. */
export function ChoiceField({
  label,
  none,
  value,
  options,
  onChange,
  search,
  noMatch,
  more,
}: {
  readonly label: string
  /** What the choice of nothing is called. */
  readonly none: string
  readonly value: string
  readonly options: readonly Choice[]
  readonly onChange: (value: string) => void
  readonly search: string
  readonly noMatch: string
  /** Said when a search finds more than it shows. */
  readonly more: string
}) {
  const [query, setQuery] = useState('')
  const isLong = options.length > SHOWN_AT_ONCE
  const isSearching = isLong && query.trim() !== ''
  const matches = isSearching ? choicesFor(query, options) : []
  const shown = isSearching
    ? matches.slice(0, MATCHES)
    : [{ value: '', label: none }, ...options.filter((option) => !isLong || option.value === value)]
  return (
    <View style={{ gap: 8 }}>
      <Kicker>{label}</Kicker>
      {isLong ? <SearchField value={query} onChangeText={setQuery} placeholder={search} /> : null}
      <ChipWrap>
        {shown.map((option) => (
          <Chip
            key={option.value}
            label={option.label}
            accessibilityLabel={`${label}: ${option.label}`}
            selected={option.value === value}
            onPress={() => {
              onChange(option.value)
              setQuery('')
            }}
          />
        ))}
      </ChipWrap>
      {isSearching && matches.length === 0 ? <Note>{noMatch}</Note> : null}
      {matches.length > MATCHES ? <Note>{more}</Note> : null}
    </View>
  )
}
