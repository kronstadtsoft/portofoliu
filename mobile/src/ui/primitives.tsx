import * as Haptics from 'expo-haptics'
import {
  type ComponentRef,
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react'
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  type StyleProp,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  type TextStyle,
  View,
  type ViewStyle,
} from 'react-native'
import { useI18n } from '@/i18n'
import { errorText } from '@/lib/errors'
import { spokenMask } from '@/lib/privacy'
import { fonts, MAX_FONT_SCALE, radius, space, TOUCH, useColors, useLayout } from './theme'

export function Wordmark({ size = 22 }: { readonly size?: number }) {
  const c = useColors()
  return (
    <Text
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      accessibilityRole="header"
      style={{
        fontFamily: fonts.displaySemi,
        fontSize: size,
        color: c.ink,
        letterSpacing: -0.6,
      }}
    >
      Portofoliu<Text style={{ color: c.accent }}>.</Text>
    </Text>
  )
}

export function Kicker({
  children,
  style,
}: {
  readonly children: ReactNode
  readonly style?: StyleProp<TextStyle>
}) {
  const c = useColors()
  return (
    <Text
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      style={[
        {
          fontSize: 11,
          fontWeight: '600',
          letterSpacing: 1.6,
          textTransform: 'uppercase',
          color: c.inkFaint,
        },
        style,
      ]}
    >
      {children}
    </Text>
  )
}

export function DisplayHeading({
  title,
  kicker,
  aside,
}: {
  readonly title: string
  readonly kicker?: string
  readonly aside?: ReactNode
}) {
  const c = useColors()
  return (
    <View style={styles.headingRow}>
      <View style={{ flex: 1, minWidth: 160 }}>
        {kicker ? <Kicker style={{ marginBottom: 4 }}>{kicker}</Kicker> : null}
        <Text
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          accessibilityRole="header"
          style={{
            fontFamily: fonts.display,
            fontSize: 28,
            lineHeight: 34,
            letterSpacing: -0.8,
            color: c.ink,
          }}
        >
          {title}
        </Text>
      </View>
      {aside ? <View style={styles.headingAside}>{aside}</View> : null}
    </View>
  )
}

/** What a screen reader says for a text with a hidden amount in it. Any other text is its own. */
export function useSpoken(): (text: ReactNode) => string | undefined {
  const { t } = useI18n()
  return (text) => {
    const spoken = typeof text === 'string' ? spokenMask(text, t.dashboard.amountHidden) : undefined
    return spoken === text ? undefined : spoken
  }
}

/** Secondary text: what a figure means, or what to know about it. */
export function Note({ children }: { readonly children: ReactNode }) {
  const c = useColors()
  const spokenOf = useSpoken()
  return (
    <Text
      accessibilityLabel={spokenOf(children)}
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      style={{ fontSize: 13, lineHeight: 19, color: c.inkSoft }}
    >
      {children}
    </Text>
  )
}

export function Card({
  children,
  style,
}: {
  readonly children: ReactNode
  readonly style?: StyleProp<ViewStyle>
}) {
  const c = useColors()
  return (
    <View
      style={[
        {
          backgroundColor: c.surface,
          borderColor: c.hairline,
          borderWidth: StyleSheet.hairlineWidth * 2,
          borderRadius: radius.md,
          padding: space.lg,
        },
        style,
      ]}
    >
      {children}
    </View>
  )
}

export function MonoText({
  children,
  style,
  numberOfLines,
  selectable = false,
}: {
  readonly children: ReactNode
  readonly style?: StyleProp<TextStyle>
  readonly numberOfLines?: number
  /** Lets a long press copy the text. */
  readonly selectable?: boolean
}) {
  const c = useColors()
  const spokenOf = useSpoken()
  return (
    <Text
      accessibilityLabel={spokenOf(children)}
      selectable={selectable}
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      numberOfLines={numberOfLines}
      style={[
        {
          fontFamily: fonts.mono,
          fontVariant: ['tabular-nums'],
          color: c.ink,
        },
        style,
      ]}
    >
      {children}
    </Text>
  )
}

export type ButtonVariant = 'primary' | 'quiet' | 'danger'

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  busy = false,
  compact = false,
  accessibilityLabel,
  style,
  ref,
}: {
  readonly label: string
  readonly onPress: () => void
  readonly variant?: ButtonVariant
  readonly disabled?: boolean
  readonly busy?: boolean
  readonly compact?: boolean
  readonly accessibilityLabel?: string
  readonly style?: StyleProp<ViewStyle>
  readonly ref?: RefObject<ViewHandle | null>
}) {
  const c = useColors()
  const bg = variant === 'primary' ? c.accent : variant === 'danger' ? c.down : c.surface
  const fg = variant === 'quiet' ? c.ink : c.onAccent
  const border = variant === 'quiet' ? c.hairline : 'transparent'

  return (
    <Pressable
      {...(ref === undefined ? {} : { ref })}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={() => {
        void Haptics.selectionAsync()
        onPress()
      }}
      style={({ pressed }) => [
        {
          minHeight: TOUCH,
          paddingHorizontal: compact ? space.md : space.lg,
          paddingVertical: space.sm,
          borderRadius: radius.sm,
          backgroundColor: bg,
          borderWidth: variant === 'quiet' ? 1 : 0,
          borderColor: border,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: space.sm,
          opacity: disabled || busy ? 0.55 : pressed ? 0.85 : 1,
        },
        style,
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={fg} /> : null}
      <Text
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        style={{
          color: fg,
          flexShrink: 1,
          textAlign: 'center',
          fontSize: compact ? 13 : 15,
          fontWeight: '600',
        }}
      >
        {label}
      </Text>
    </Pressable>
  )
}

export function Chip({
  label,
  accessibilityLabel = label,
  selected,
  onPress,
}: {
  readonly label: string
  /** For a chip that says too little without the name of its group. */
  readonly accessibilityLabel?: string
  readonly selected: boolean
  readonly onPress: () => void
}) {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected }}
      hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
      onPress={() => {
        void Haptics.selectionAsync()
        onPress()
      }}
      style={{
        minHeight: 36,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: radius.full,
        backgroundColor: selected ? c.accentWash : c.surface,
        borderWidth: 1,
        borderColor: selected ? c.accent : c.hairline,
        justifyContent: 'center',
      }}
    >
      <Text
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        style={{
          fontSize: 13,
          fontWeight: selected ? '600' : '500',
          color: selected ? c.accent : c.inkSoft,
        }}
      >
        {label}
      </Text>
    </Pressable>
  )
}

export function CurrencyChip({ code }: { readonly code: string }) {
  const c = useColors()
  return (
    <View
      style={{
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
        backgroundColor: c.paper,
        borderWidth: 1,
        borderColor: c.hairline,
      }}
    >
      <MonoText style={{ fontSize: 11, color: c.inkSoft }}>{code}</MonoText>
    </View>
  )
}

export function StatusBadge({
  label,
  tone = 'neutral',
}: {
  readonly label: string
  readonly tone?: 'neutral' | 'accent' | 'up' | 'down' | 'flag'
}) {
  const c = useColors()
  const bg =
    tone === 'up'
      ? c.upWash
      : tone === 'down'
        ? c.downWash
        : tone === 'flag'
          ? c.flagWash
          : tone === 'accent'
            ? c.accentWash
            : c.paper
  const fg =
    tone === 'up'
      ? c.up
      : tone === 'down'
        ? c.down
        : tone === 'flag'
          ? c.flagInk
          : tone === 'accent'
            ? c.accent
            : c.inkSoft
  return (
    <View
      style={{
        alignSelf: 'flex-start',
        flexShrink: 1,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: radius.full,
        backgroundColor: bg,
      }}
    >
      <Text
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        style={{ fontSize: 12, fontWeight: '600', color: fg }}
      >
        {label}
      </Text>
    </View>
  )
}

export function Notice({
  children,
  title,
  tone = 'info',
}: {
  readonly children: ReactNode
  readonly title?: string
  readonly tone?: 'info' | 'warn' | 'alert'
}) {
  const c = useColors()
  const bg = tone === 'alert' ? c.downWash : tone === 'warn' ? c.flagWash : c.accentWash
  const border = tone === 'alert' ? c.down : tone === 'warn' ? c.flag : c.accent
  const titleColor = tone === 'alert' ? c.down : tone === 'warn' ? c.flagInk : c.accent
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={{
        backgroundColor: bg,
        borderLeftWidth: 3,
        borderLeftColor: border,
        borderRadius: radius.sm,
        padding: space.md,
        gap: 4,
      }}
    >
      {title ? (
        <Text
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={{ fontSize: 14, fontWeight: '600', color: titleColor }}
        >
          {title}
        </Text>
      ) : null}
      <Text
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        style={{ fontSize: 13, lineHeight: 19, color: c.ink }}
      >
        {children}
      </Text>
    </View>
  )
}

export type TextInputHandle = ComponentRef<typeof TextInput>
export type ViewHandle = ComponentRef<typeof View>

export type FieldProps = TextInputProps & {
  readonly label: string
  readonly hint?: string
  readonly error?: string | null
  readonly inputRef?: RefObject<TextInputHandle | null>
  /** The button that sends the field, kept above the keyboard with it. */
  readonly keepWith?: RefObject<ViewHandle | null>
}

type Reveal = (
  field: TextInputHandle,
  grownBy: number,
  /** The cursor is after the last character, so the foot of the box is the line being typed. */
  atEnd: boolean,
  keepWith: ViewHandle | null,
) => void

/** How a field asks the screen it is on to scroll it above the keyboard. */
const RevealContext = createContext<Reveal | null>(null)

/**
 * iOS brings only the line with the cursor above the keyboard, and does not follow the text as
 * it grows, so the next lines of a box at the foot of a form would be typed out of sight.
 * Nor does it show the button under a field, and a number keyboard has no key that sends.
 */
function useKeepInSight(
  field: RefObject<TextInputHandle | null>,
  multiline: boolean,
  length: number,
  keepWith: RefObject<ViewHandle | null> | undefined,
  /** What the thing kept with the field says, so that a change of it is followed. */
  said: string | undefined,
): Pick<TextInputProps, 'onFocus' | 'onContentSizeChange' | 'onSelectionChange'> {
  const reveal = useContext(RevealContext)
  const height = useRef<number | null>(null)
  const atEnd = useRef(false)

  const show = useCallback(
    (grownBy: number): void => {
      if (field.current?.isFocused()) {
        reveal?.(field.current, grownBy, atEnd.current, keepWith?.current ?? null)
      }
    },
    [field, keepWith, reveal],
  )

  // What is kept with a field can appear, or grow, while the field is in use. On Android the room
  // above the keyboard is also only known once the page has shrunk, and `show` changes with it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the text is what triggers it.
  useEffect(() => show(0), [said, show])

  const followed = multiline || keepWith !== undefined
  useEffect(() => {
    if (!followed) {
      return
    }
    const shown = Keyboard.addListener('keyboardDidShow', () => show(0))
    return () => shown.remove()
  }, [followed, show])

  if (!multiline) {
    return followed ? { onFocus: () => show(0) } : {}
  }
  return {
    onFocus: () => {
      // Where the last visit left the cursor says nothing about this one.
      atEnd.current = false
      show(0)
    },
    onSelectionChange: ({ nativeEvent }) => {
      const { start, end } = nativeEvent.selection
      // A selected range has its start to show as well, so only a plain cursor pulls the page down.
      atEnd.current = start === end && end >= length
      // iOS leaves the last line half under the keyboard until the text grows by a line.
      if (atEnd.current) {
        show(0)
      }
    },
    onContentSizeChange: ({ nativeEvent }) => {
      const next = nativeEvent.contentSize.height
      const grownBy = height.current === null ? 0 : next - height.current
      height.current = next
      if (grownBy > 0) {
        show(grownBy)
      }
    },
  }
}

export function Field({ label, hint, error, inputRef, keepWith, ...inputProps }: FieldProps) {
  const c = useColors()
  const ownRef = useRef<TextInputHandle>(null)
  const fieldRef = inputRef ?? ownRef
  const hintRef = useRef<ViewHandle>(null)
  const multiline = inputProps.multiline === true
  // iOS shows the line being typed, and leaves what the field says about it under the keyboard.
  const shownHint = multiline || error ? undefined : hint
  const keepInSight = useKeepInSight(
    fieldRef,
    multiline,
    inputProps.value?.length ?? 0,
    keepWith ?? (shownHint === undefined ? undefined : hintRef),
    shownHint,
  )
  // Above a box of several lines, which would push it under the keyboard as it grows.
  const hintText =
    hint && !error ? (
      <Text
        ref={hintRef}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        style={{ fontSize: 12, lineHeight: 17, color: c.inkFaint }}
      >
        {hint}
      </Text>
    ) : null
  const hintAbove = multiline ? hintText : null
  const hintBelow = multiline ? null : hintText
  return (
    <View style={{ gap: 6 }}>
      <Text
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        style={{ fontSize: 13, fontWeight: '600', color: c.ink }}
      >
        {label}
      </Text>
      {hintAbove}
      <TextInput
        ref={fieldRef}
        {...keepInSight}
        accessibilityLabel={label}
        placeholderTextColor={c.inkFaint}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        {...inputProps}
        style={[
          {
            minHeight: TOUCH,
            backgroundColor: c.surface,
            color: c.ink,
            borderWidth: 1,
            borderColor: error ? c.down : c.hairline,
            borderRadius: radius.sm,
            paddingHorizontal: space.md,
            paddingVertical: space.sm,
            fontSize: 15,
          },
          inputProps.multiline ? { minHeight: 96, textAlignVertical: 'top', paddingTop: 12 } : null,
          inputProps.style,
        ]}
      />
      {hintBelow}
      {error ? (
        <Text
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          accessibilityRole="alert"
          style={{ fontSize: 12, lineHeight: 17, color: c.down }}
        >
          {error}
        </Text>
      ) : null}
    </View>
  )
}

export function Disclaimer({ text }: { readonly text: string }) {
  const c = useColors()
  return (
    <Text
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      style={{
        fontSize: 12,
        lineHeight: 18,
        color: c.inkFaint,
        textAlign: 'center',
        paddingVertical: space.lg,
      }}
    >
      {text}
    </Text>
  )
}

export function LoadingState({ label }: { readonly label: string }) {
  const c = useColors()
  return (
    <View style={styles.centered}>
      <ActivityIndicator color={c.accent} />
      <Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={{ fontSize: 14, color: c.inkSoft }}>
        {label}
      </Text>
    </View>
  )
}

/** In place of a screen whose data did not come. */
export function ErrorState({
  query,
}: {
  readonly query: { readonly error: unknown; readonly refetch: () => Promise<unknown> }
}) {
  const { t } = useI18n()
  return (
    <View style={{ padding: space.lg, gap: space.md }}>
      <Notice tone="alert">{errorText(query.error, t)}</Notice>
      <Button label={t.common.retry} onPress={() => void query.refetch()} variant="quiet" />
    </View>
  )
}

/** Says that the figures on screen are the last saved ones, when a refresh could not get newer. */
export function SavedCopy({
  query,
}: {
  readonly query: { readonly isError: boolean; readonly data: unknown }
}) {
  const { t } = useI18n()
  return query.isError && query.data ? <Notice tone="warn">{t.common.savedCopy}</Notice> : null
}

/** The search box above a list. Its placeholder is also its name to a screen reader. */
export function SearchField({
  value,
  onChangeText,
  placeholder,
  keepWith,
  keepKey = '',
}: {
  readonly value: string
  readonly onChangeText: (text: string) => void
  readonly placeholder: string
  /** What the search finds, kept above the keyboard with the box. */
  readonly keepWith?: RefObject<ViewHandle | null>
  /** Changes when that grows without a new letter in the box. */
  readonly keepKey?: string
}) {
  const c = useColors()
  const fieldRef = useRef<TextInputHandle>(null)
  const keepInSight = useKeepInSight(fieldRef, false, value.length, keepWith, `${value} ${keepKey}`)
  return (
    <TextInput
      ref={fieldRef}
      {...keepInSight}
      accessibilityLabel={placeholder}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={c.inkFaint}
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      autoCorrect={false}
      clearButtonMode="while-editing"
      style={{
        minHeight: TOUCH,
        backgroundColor: c.surface,
        color: c.ink,
        borderWidth: 1,
        borderColor: c.hairline,
        borderRadius: radius.sm,
        paddingHorizontal: space.md,
        fontSize: 15,
      }}
    />
  )
}

export function ScreenScroll({
  children,
  onRefresh,
  keyboardAware = false,
  contentStyle,
  openAt = null,
}: {
  readonly children: ReactNode
  readonly onRefresh?: () => Promise<unknown>
  readonly keyboardAware?: boolean
  readonly contentStyle?: StyleProp<ViewStyle>
  /** How far down the page opens, once that is known. */
  readonly openAt?: number | null
}) {
  const c = useColors()
  const { contentWidth } = useLayout()
  // Only a pull shows the spinner. iOS freezes one that starts while its tab is hidden, which is
  // when a save on another screen refetches.
  const [pulled, setPulled] = useState(false)
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const offset = useRef(0)
  useEffect(() => {
    if (openAt !== null) {
      scroll.current?.scrollTo({ y: openAt, animated: false })
    }
  }, [openAt])
  /** Of the page before the keyboard takes any of it. */
  const frameHeight = useRef(0)

  // Android lets the keyboard lie over the page, so the page gives up what is covered. Its own
  // scrolling then keeps the line being typed in sight, as it would in a smaller window.
  // The frame around it keeps its size, so what is covered can be measured again at any time.
  const frame = useRef<ViewHandle>(null)
  const [covered, setCovered] = useState(0)
  const measureCovered = useCallback(() => {
    const keyboard = Keyboard.metrics()
    if (!keyboard) {
      setCovered(0)
      return
    }
    frame.current?.measure((_x, _y, _width, tall, _pageX, pageY) => {
      setCovered(Math.max(0, Math.round(pageY + tall - keyboard.screenY)))
    })
  }, [])
  const shrinks = Platform.OS === 'android' && keyboardAware
  useEffect(() => {
    if (!shrinks) {
      return
    }
    const listeners = [
      Keyboard.addListener('keyboardDidShow', measureCovered),
      Keyboard.addListener('keyboardDidHide', measureCovered),
    ]
    return () => {
      for (const listener of listeners) {
        listener.remove()
      }
    }
  }, [measureCovered, shrinks])

  // Measured inside the scrolled content, because positions on the window are wrong in a sheet.
  // An iPad's keyboard can float or cover only part of a sheet, so there iOS is left to itself.
  // A field in use asks again when what is covered changes, since `reveal` changes with it.
  const reveal = useCallback<Reveal>(
    (field, grownBy, atEnd, keepWith) => {
      const content = scroll.current?.getInnerViewRef()
      const keyboard = Keyboard.metrics()
      if ((Platform.OS === 'ios' && Platform.isPad) || !content || !keyboard) {
        return
      }
      field.measureLayout(content, (_x, y, _width, fieldHeight) => {
        const visible = frameHeight.current - (Platform.OS === 'ios' ? keyboard.height : covered)
        const scrollBy = (by: number) => {
          if (by > 0) {
            scroll.current?.scrollTo({ y: offset.current + by, animated: false })
            // Two lines typed quickly both count, though the scroll event of the first comes later.
            offset.current += by
          }
        }
        const below = (bottom: number) => bottom + space.md - (offset.current + visible)
        if (keepWith !== null) {
          keepWith.measureLayout(content, (_left, top, _across, tall) => {
            // Never so far that the field itself leaves at the top.
            scrollBy(Math.min(below(top + tall), y - space.xxl - offset.current))
          })
          return
        }
        // A box taller than the space left moves only with its text when the cursor is in the middle.
        const overflows = fieldHeight + space.md > visible
        scrollBy(overflows && !atEnd ? grownBy : below(y + fieldHeight))
      })
    },
    [covered],
  )
  const page = (
    <ScrollView
      ref={scroll}
      onLayout={({ nativeEvent }) => {
        if (!shrinks) {
          frameHeight.current = nativeEvent.layout.height
        }
      }}
      onScroll={({ nativeEvent }) => {
        offset.current = nativeEvent.contentOffset.y
      }}
      scrollEventThrottle={16}
      style={{ flex: 1, backgroundColor: c.paper, marginBottom: covered }}
      contentContainerStyle={[
        {
          padding: space.lg,
          paddingBottom: keyboardAware ? space.xxl * 3 : space.xxl * 2,
          width: '100%',
          maxWidth: contentWidth,
          alignSelf: 'center',
          gap: space.lg,
        },
        contentStyle,
      ]}
      // iOS measures the keyboard against this view itself, in a sheet too, and brings the
      // focused field into sight.
      automaticallyAdjustKeyboardInsets={keyboardAware}
      keyboardDismissMode="interactive"
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={pulled}
            onRefresh={() => {
              setPulled(true)
              void onRefresh().finally(() => setPulled(false))
            }}
            tintColor={c.accent}
            colors={[c.accent]}
          />
        ) : undefined
      }
    >
      <RevealContext value={keyboardAware ? reveal : null}>{children}</RevealContext>
    </ScrollView>
  )
  return shrinks ? (
    <View
      ref={frame}
      onLayout={({ nativeEvent }) => {
        frameHeight.current = nativeEvent.layout.height
        measureCovered()
      }}
      style={{ flex: 1, backgroundColor: c.paper }}
    >
      {page}
    </View>
  ) : (
    page
  )
}

const styles = StyleSheet.create({
  headingRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: space.md,
  },
  headingAside: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.md,
    padding: space.xl,
  },
})
