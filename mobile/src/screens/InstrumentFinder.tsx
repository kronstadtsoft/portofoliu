import type { InstrumentMatch } from '@portfolio/shared/instruments'
import { useRef, useState } from 'react'
import { AccessibilityInfo, Keyboard, Platform, Pressable, Text, View } from 'react-native'
import { isDemo } from '@/demo/backend'
import { fill, useI18n } from '@/i18n'
import { LABELS } from '@/i18n/labels'
import type { Messages } from '@/i18n/messages'
import { errorText } from '@/lib/errors'
import { useSession } from '@/lib/session'
import { Button, Card, Field, MonoText, Note } from '@/ui/primitives'
import { MAX_FONT_SCALE, space, TOUCH, useColors } from '@/ui/theme'

type Search =
  | { readonly state: 'idle' | 'busy' }
  | { readonly state: 'failed'; readonly message: string }
  | { readonly state: 'found'; readonly matches: readonly InstrumentMatch[] }
  | { readonly state: 'picked'; readonly match: InstrumentMatch }

function MatchRow({
  match,
  onPress,
}: {
  readonly match: InstrumentMatch
  readonly onPress: () => void
}) {
  const c = useColors()
  const { locale } = useI18n()
  const about = [LABELS[locale].holdingKind[match.kind], match.exchange]
    .filter((part) => part !== null)
    .join(' · ')
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${match.name}, ${about}, ${match.symbol}`}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: TOUCH,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        paddingVertical: space.sm,
        borderTopWidth: 1,
        borderTopColor: c.hairline,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 15, color: c.ink }}>
          {match.name}
        </Text>
        <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 12, color: c.inkFaint }}>
          {about}
        </Text>
      </View>
      <MonoText>{match.symbol}</MonoText>
    </Pressable>
  )
}

const statusOf = (search: Search, { finder }: Messages): string | null => {
  switch (search.state) {
    case 'found':
      return search.matches.length === 0
        ? finder.none
        : search.matches.length === 1
          ? finder.pickOne
          : finder.pick
    case 'picked':
      return fill(finder.picked, { name: search.match.name, symbol: search.match.symbol })
    case 'failed':
      return search.message
    default:
      return null
  }
}

/** Fills the form from a listing found by name, ticker or ISIN. */
export function InstrumentFinder({
  onPick,
}: {
  readonly onPick: (match: InstrumentMatch) => void
}) {
  const { t } = useI18n()
  const { api, session } = useSession()
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState<Search>({ state: 'idle' })
  // Counted, so that a slow answer never replaces the one to a later search.
  const latest = useRef(0)
  const status = statusOf(search, t)

  function show(next: Search) {
    setSearch(next)
    const words = statusOf(next, t)
    // Android reads the live region below, which iOS has no such thing for.
    if (Platform.OS === 'ios' && words !== null) {
      AccessibilityInfo.announceForAccessibility(words)
    }
  }

  async function run(typed = query) {
    latest.current += 1
    const asked = latest.current
    Keyboard.dismiss()
    setSearch({ state: 'busy' })
    const result = await api.findInstruments(typed).then(
      ({ matches }): Search => ({ state: 'found', matches }),
      (error: unknown): Search => ({ state: 'failed', message: errorText(error, t) }),
    )
    if (asked === latest.current) {
      show(result)
    }
  }

  return (
    <Card style={{ gap: space.md }}>
      <Field
        label={t.finder.label}
        hint={session !== null && isDemo(session.origin) ? t.finder.sampleHint : t.finder.hint}
        error={search.state === 'failed' ? search.message : undefined}
        value={query}
        onChangeText={setQuery}
        placeholder={t.finder.placeholder}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        // The last letter can still be on its way to the state when Return is pressed.
        onSubmitEditing={({ nativeEvent }) => void run(nativeEvent.text)}
      />
      <Button
        label={t.finder.find}
        variant="quiet"
        compact={true}
        busy={search.state === 'busy'}
        onPress={() => void run()}
      />
      <View accessibilityLiveRegion="polite">
        {status === null || search.state === 'failed' ? null : <Note>{status}</Note>}
      </View>
      {search.state === 'found' && search.matches.length > 0 ? (
        <View>
          {search.matches.map((match) => (
            <MatchRow
              key={match.symbol}
              match={match}
              onPress={() => {
                show({ state: 'picked', match })
                onPick(match)
              }}
            />
          ))}
        </View>
      ) : null}
    </Card>
  )
}
