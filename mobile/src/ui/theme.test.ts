import { describe, expect, test } from 'bun:test'
import { contrastRatio, palette } from './theme'

const AA_TEXT = 4.5

describe('Portofoliu color palette accessibility', () => {
  for (const mode of ['light', 'dark'] as const) {
    const colors = palette[mode]
    test(`${mode} text tokens maintain >= 4.5:1 WCAG AA contrast on paper and surface`, () => {
      for (const bg of [colors.paper, colors.surface]) {
        expect(contrastRatio(colors.ink, bg)).toBeGreaterThanOrEqual(AA_TEXT)
        expect(contrastRatio(colors.inkSoft, bg)).toBeGreaterThanOrEqual(AA_TEXT)
        expect(contrastRatio(colors.inkFaint, bg)).toBeGreaterThanOrEqual(AA_TEXT)
        expect(contrastRatio(colors.accent, bg)).toBeGreaterThanOrEqual(AA_TEXT)
        expect(contrastRatio(colors.up, bg)).toBeGreaterThanOrEqual(AA_TEXT)
        expect(contrastRatio(colors.down, bg)).toBeGreaterThanOrEqual(AA_TEXT)
        expect(contrastRatio(colors.flagInk, bg)).toBeGreaterThanOrEqual(AA_TEXT)
      }
      expect(contrastRatio(colors.onAccent, colors.accent)).toBeGreaterThanOrEqual(AA_TEXT)
      expect(contrastRatio(colors.onAccent, colors.down)).toBeGreaterThanOrEqual(AA_TEXT)
    })
  }
})
