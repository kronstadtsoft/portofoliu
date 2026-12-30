import { useState } from 'react'
import { ActivityIndicator, Modal, Text, useColorScheme, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { WebView } from 'react-native-webview'
import { useI18n } from '@/i18n'
import { humanCheckUrl, mayLoadInCheck, readHumanCheck } from '@/lib/human-check'
import { Button, DisplayHeading } from '@/ui/primitives'
import { MAX_FONT_SCALE, space, useColors } from '@/ui/theme'

// Cloudflare's widget is 65 points high.
const CHECK_HEIGHT = 80

/**
 * Cloudflare has no native human check, so its widget runs in a small web view. The password
 * never enters that view: it returns a one-time token, and the app sends the sign-in itself.
 */
export function HumanCheck({
  origin,
  onPassed,
  onFailed,
  onCancel,
}: {
  readonly origin: string
  readonly onPassed: (token: string) => void
  readonly onFailed: () => void
  readonly onCancel: () => void
}) {
  const c = useColors()
  const { t } = useI18n()
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light'
  const [url] = useState(() => humanCheckUrl(origin, scheme))
  const [loading, setLoading] = useState(true)

  return (
    <Modal
      visible={true}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onCancel}
    >
      <SafeAreaView style={{ flex: 1, backgroundColor: c.paper }}>
        <View style={{ padding: space.xl, gap: space.lg }}>
          <DisplayHeading title={t.auth.humanCheckTitle} />
          <Text
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={{ fontSize: 15, lineHeight: 22, color: c.inkSoft }}
          >
            {t.auth.humanCheckBody}
          </Text>
          <View style={{ height: CHECK_HEIGHT, justifyContent: 'center' }}>
            <WebView
              source={{ uri: url }}
              // Every address reaches the check below; one outside the list would open the browser.
              originWhitelist={['*']}
              onShouldStartLoadWithRequest={(request) => mayLoadInCheck(request.url, url)}
              setSupportMultipleWindows={false}
              onMessage={({ nativeEvent }) => {
                const result = readHumanCheck(nativeEvent.data, nativeEvent.url, url)
                if (result?.kind === 'passed') {
                  onPassed(result.token)
                } else if (result?.kind === 'failed') {
                  onFailed()
                }
              }}
              onLoadEnd={() => setLoading(false)}
              onError={onFailed}
              onHttpError={onFailed}
              scrollEnabled={false}
              style={{ backgroundColor: 'transparent' }}
            />
            {loading ? (
              <ActivityIndicator
                color={c.inkSoft}
                style={{ position: 'absolute', alignSelf: 'center' }}
              />
            ) : null}
          </View>
          <Button label={t.common.cancel} variant="quiet" onPress={onCancel} />
        </View>
      </SafeAreaView>
    </Modal>
  )
}
