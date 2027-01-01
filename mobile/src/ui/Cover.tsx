import type { ReactNode } from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import { FullWindowOverlay } from 'react-native-screens'

/**
 * Lies over every screen, sheets included. iOS presents a sheet above the whole React tree, where
 * an ordinary view cannot reach it, so there the cover gets a window layer of its own.
 */
export function Cover({ children }: { readonly children: ReactNode }) {
  const cover = <View style={styles.cover}>{children}</View>
  return Platform.OS === 'ios' ? (
    <FullWindowOverlay unstable_accessibilityContainerViewIsModal={true}>{cover}</FullWindowOverlay>
  ) : (
    cover
  )
}

const styles = StyleSheet.create({
  cover: { ...StyleSheet.absoluteFill, zIndex: 9999, elevation: 9999 },
})
