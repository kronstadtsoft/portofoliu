import type { HoldingKind } from '@portfolio/shared'
import { Platform, useColorScheme, useWindowDimensions } from 'react-native'

/**
 * Portofoliu's editorial palette, derived directly from `apps/web/app/app.css` OKLCH tokens.
 * Text colors maintain >= 4.5:1 contrast against both `paper` and `surface` in light and dark
 * color schemes (verified by `theme.test.ts`).
 */
export interface Colors {
  readonly paper: string
  readonly surface: string
  readonly ink: string
  readonly inkSoft: string
  readonly inkFaint: string
  readonly hairline: string
  readonly accent: string
  readonly onAccent: string
  readonly accentWash: string
  readonly up: string
  readonly upWash: string
  readonly down: string
  readonly downWash: string
  readonly flag: string
  readonly flagInk: string
  readonly flagWash: string
  readonly cat1: string
  readonly cat2: string
  readonly cat3: string
  readonly cat4: string
  readonly cat5: string
  readonly cat6: string
}

export const palette: Record<'light' | 'dark', Colors> = {
  light: {
    paper: '#faf7f1',
    surface: '#fefcf9',
    ink: '#241e19',
    inkSoft: '#554e46',
    inkFaint: '#655f57',
    hairline: '#e1dbd1',
    accent: '#035844',
    onAccent: '#fcfcfc',
    accentWash: '#e9f2ee',
    up: '#106c42',
    upWash: '#e4f2eb',
    down: '#a83630',
    downWash: '#f8e6e4',
    flag: '#8a5200',
    flagInk: '#7c4700',
    flagWash: '#f7ecd6',
    cat1: '#5d9898',
    cat2: '#b7852a',
    cat3: '#12426d',
    cat4: '#612f26',
    cat5: '#85638e',
    cat6: '#5c574f',
  },
  dark: {
    paper: '#15120e',
    surface: '#1d1914',
    ink: '#e9e6df',
    inkSoft: '#b0aba2',
    inkFaint: '#969188',
    hairline: '#332e27',
    accent: '#65bf9f',
    onAccent: '#15120e',
    accentWash: '#1d2f28',
    up: '#51bd85',
    upWash: '#1b2e24',
    down: '#ed756e',
    downWash: '#3a201d',
    flag: '#dca744',
    flagInk: '#e9b452',
    flagWash: '#352a16',
    cat1: '#87ddd4',
    cat2: '#ebbb6e',
    cat3: '#7ba8dc',
    cat4: '#9d5037',
    cat5: '#876c91',
    cat6: '#a29b8b',
  },
}

export interface CategoryMeta {
  readonly key: string
  readonly token: 'cat1' | 'cat2' | 'cat3' | 'cat4' | 'cat5' | 'cat6'
  readonly kinds: readonly HoldingKind[]
}

export const CATEGORIES: readonly CategoryMeta[] = [
  { key: 'equities', token: 'cat1', kinds: ['stock', 'etf', 'fund'] },
  { key: 'property', token: 'cat4', kinds: ['real-estate'] },
  { key: 'bonds', token: 'cat3', kinds: ['bond'] },
  { key: 'gold', token: 'cat2', kinds: ['gold'] },
  { key: 'cash', token: 'cat6', kinds: ['cash'] },
  { key: 'other', token: 'cat5', kinds: ['crypto', 'other'] },
]

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const
export const radius = { sm: 6, md: 10, lg: 14, full: 999 } as const

/** Minimum interactive hit target height (Apple 44pt / Google 48dp). */
export const TOUCH = 48

/** Cap dynamic type multiplier at 1.6x so numeric tables and cards stay legible. */
export const MAX_FONT_SCALE = 1.6

export const fonts = {
  display: 'Fraunces_500Medium',
  displaySemi: 'Fraunces_600SemiBold',
  serifFallback: Platform.OS === 'ios' ? 'Georgia' : 'serif',
  mono: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
} as const

export function useColors(): Colors {
  return useColorScheme() === 'dark' ? palette.dark : palette.light
}

const TABLET_SHORT_SIDE = 600

export function useLayout() {
  const { width, height, fontScale } = useWindowDimensions()
  const wide = Math.min(width, height) >= TABLET_SHORT_SIDE
  return {
    width,
    wide,
    contentWidth: Math.min(width, 960),
    largeText: fontScale > 1.35,
  }
}

/** WCAG 2.1 relative luminance and contrast ratio for hex colors (used in automated contrast tests). */
export function contrastRatio(foregroundHex: string, backgroundHex: string): number {
  const channel = (hex: string, offset: number): number => {
    const srgb = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
    return srgb <= 0.039_28 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
  }
  const lum = (hex: string): number =>
    0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5)
  const l1 = lum(foregroundHex)
  const l2 = lum(backgroundHex)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return (lighter + 0.05) / (darker + 0.05)
}
