import { HEADING_PREFIXES, PARAGRAPH_BREAK, textFromLexical } from '@portfolio/shared'
import { Text, View } from 'react-native'
import { MAX_FONT_SCALE, space, useColors } from './theme'

const MARKS = Object.values(HEADING_PREFIXES)

export const hasText = (value: unknown): boolean => textFromLexical(value).trim() !== ''

/** A longer text of the member, with its headings. */
export function Prose({ value }: { readonly value: unknown }) {
  const c = useColors()
  const parts = textFromLexical(value)
    .split(PARAGRAPH_BREAK)
    .filter((part) => part.trim() !== '')
  return (
    <View style={{ gap: space.md }}>
      {parts.map((part, at) => {
        const mark = MARKS.find((one) => part.startsWith(one))
        return (
          <Text
            // biome-ignore lint/suspicious/noArrayIndexKey: two paragraphs can read the same, and none of them holds state.
            key={at}
            selectable={true}
            accessibilityRole={mark === undefined ? 'text' : 'header'}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={
              mark === undefined
                ? { fontSize: 15, lineHeight: 23, color: c.ink }
                : {
                    fontSize: mark === HEADING_PREFIXES.h2 ? 18 : 16,
                    fontWeight: '600',
                    color: c.ink,
                  }
            }
          >
            {mark === undefined ? part : part.slice(mark.length)}
          </Text>
        )
      })}
    </View>
  )
}
