import {
  HEADING_PREFIXES,
  headingPrefixOf,
  PARAGRAPH_BREAK,
  textFromLexical,
} from '@portfolio/shared'
import { Text, View } from 'react-native'
import { MAX_FONT_SCALE, space, useColors } from './theme'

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
        const tag = headingPrefixOf(part)
        return (
          <Text
            // biome-ignore lint/suspicious/noArrayIndexKey: two paragraphs can read the same, and none of them holds state.
            key={at}
            selectable={true}
            accessibilityRole={tag === null ? 'text' : 'header'}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={
              tag === null
                ? { fontSize: 15, lineHeight: 23, color: c.ink }
                : {
                    fontSize: tag === 'h2' ? 18 : 16,
                    fontWeight: '600',
                    color: c.ink,
                  }
            }
          >
            {tag === null ? part : part.slice(HEADING_PREFIXES[tag].length)}
          </Text>
        )
      })}
    </View>
  )
}
