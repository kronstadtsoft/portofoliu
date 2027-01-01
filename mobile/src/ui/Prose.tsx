import {
  type BlockOf,
  BOLD,
  drawnBlocks,
  ITALIC,
  type Run,
  textFromLexical,
} from '@portfolio/shared'
import { Linking, StyleSheet, Text, View } from 'react-native'
import { MAX_FONT_SCALE, space, useColors } from './theme'

export const hasText = (value: unknown): boolean => textFromLexical(value).trim() !== ''

type Runs = readonly Run[]

/** Only the web: a note can come from an assistant, and other links can start an app. */
const WEB_LINK = /^https?:\/\//i

const styles = StyleSheet.create({
  text: { fontSize: 15, lineHeight: 23 },
  item: { flexDirection: 'row', gap: space.sm },
  quote: { borderLeftWidth: 3, paddingLeft: space.md },
})

/** One text with its bold, italic and links. */
function Inline({ runs }: { readonly runs: Runs }) {
  const c = useColors()
  return runs.map((run, at) => {
    const url = run.url !== null && WEB_LINK.test(run.url) ? run.url : null
    return (
      <Text
        // biome-ignore lint/suspicious/noArrayIndexKey: two parts can read the same, and none of them holds state.
        key={at}
        style={[
          (run.format & BOLD) === 0 ? null : { fontWeight: '700' },
          (run.format & ITALIC) === 0 ? null : { fontStyle: 'italic' },
          url === null ? null : { color: c.accent, textDecorationLine: 'underline' },
        ]}
        {...(url === null
          ? {}
          : {
              accessibilityRole: 'link' as const,
              onPress: () => void Linking.openURL(url).catch(() => undefined),
            })}
      >
        {run.text}
      </Text>
    )
  })
}

function Part({ block }: { readonly block: BlockOf<Runs> }) {
  const c = useColors()
  const shared = { selectable: true, maxFontSizeMultiplier: MAX_FONT_SCALE } as const
  const plain = [styles.text, { color: c.ink }]
  switch (block.type) {
    case 'heading':
      return (
        <Text
          {...shared}
          accessibilityRole="header"
          style={{ fontSize: block.tag === 'h2' ? 18 : 16, fontWeight: '600', color: c.ink }}
        >
          <Inline runs={block.text} />
        </Text>
      )
    case 'list': {
      const { start, items } = block
      return (
        <View style={{ gap: space.xs }}>
          {items.map((item, at) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two items can read the same, and none of them holds state.
            <View key={at} style={styles.item}>
              <Text
                {...(start === null
                  ? { accessible: false, importantForAccessibility: 'no' as const }
                  : {})}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
                style={plain}
              >
                {start === null ? '•' : `${start + at}.`}
              </Text>
              <Text {...shared} style={[plain, { flex: 1 }]}>
                <Inline runs={item} />
              </Text>
            </View>
          ))}
        </View>
      )
    }
    case 'quote':
      return (
        <View style={[styles.quote, { borderLeftColor: c.hairline }]}>
          <Text {...shared} style={[styles.text, { color: c.inkSoft }]}>
            <Inline runs={block.text} />
          </Text>
        </View>
      )
    default:
      return (
        <Text {...shared} style={plain}>
          <Inline runs={block.text} />
        </Text>
      )
  }
}

const isEmpty = (block: BlockOf<Runs>): boolean =>
  block.type === 'list'
    ? block.items.length === 0
    : block.text.every(({ text }) => text.trim() === '')

/** A longer text of the member, with its headings, lists, quotes and marks. */
export function Prose({ value }: { readonly value: unknown }) {
  return (
    <View style={{ gap: space.md }}>
      {drawnBlocks(value)
        .filter((block) => !isEmpty(block))
        .map((block, at) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: two paragraphs can read the same, and none of them holds state.
          <Part key={at} block={block} />
        ))}
    </View>
  )
}
