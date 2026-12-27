import { matchesSearch } from '@portfolio/shared'
import { useState } from 'react'
import { View } from 'react-native'
import { ChipWrap } from './forms'
import { Chip, Kicker, Note, SearchField } from './primitives'

/** More than this cannot be looked through as chips. */
const SHOWN_AT_ONCE = 15

const MATCHES = 8

interface Option {
  readonly value: string
  readonly label: string
}

/** One of a list, or none of it. A long list is searched. */
export function ChoiceField({
  label,
  none,
  value,
  options,
  onChange,
  search,
  noMatch,
}: {
  readonly label: string
  /** What the choice of nothing is called. */
  readonly none: string
  readonly value: string
  readonly options: readonly Option[]
  readonly onChange: (value: string) => void
  readonly search: string
  readonly noMatch: string
}) {
  const [query, setQuery] = useState('')
  const isLong = options.length > SHOWN_AT_ONCE
  const isSearching = isLong && query.trim() !== ''
  const matches = isSearching
    ? options.filter((option) => matchesSearch(query, option.label)).slice(0, MATCHES)
    : []
  const shown = isSearching
    ? matches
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
    </View>
  )
}
