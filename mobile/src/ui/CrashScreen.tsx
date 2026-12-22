import { Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Button, Wordmark } from './primitives'
import { MAX_FONT_SCALE, space, useColors } from './theme'

export function CrashScreen({ retry }: { readonly retry: () => void }) {
  const c = useColors()
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }}>
      <View style={{ flex: 1, justifyContent: 'center', padding: space.xl, gap: space.lg }}>
        <Wordmark size={26} />
        <Text
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={{ fontSize: 20, fontWeight: '600', color: c.ink }}
        >
          This is on us.
        </Text>
        <Text
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={{ fontSize: 14, lineHeight: 21, color: c.inkSoft }}
        >
          Something went wrong while drawing this screen. Nothing in your ledger was changed.
        </Text>
        <Button label="Try again" onPress={retry} />
      </View>
    </SafeAreaView>
  )
}
