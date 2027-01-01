/**
 * Takes the pictures of the front page from the sample portfolio, in each language.
 * With the site running locally: `bun scripts/build-showcase.ts http://localhost:5173`.
 * The assistant example in `components/showcase.tsx` states the same figures; check it after a run.
 */
import { writeFile } from 'node:fs/promises'
import { chromium } from '@playwright/test'
import { LANGUAGES } from '../app/i18n/language'

const SITE = Bun.argv[2] ?? 'http://localhost:5173'
const OUT = new URL('../app/assets/showcase/', import.meta.url)
const QUALITY = 0.82

const SCREENS = [
  { name: 'dashboard', path: '/', desktop: 806, mobile: 920 },
  { name: 'holdings', path: '/holdings', desktop: 806, mobile: 720 },
  { name: 'research', path: '/research/1', desktop: 881, mobile: 880 },
] as const

const SIZES = [
  { suffix: '', width: 1200, scale: 4 / 3, height: 'desktop' },
  { suffix: '-mobile', width: 390, scale: 2, height: 'mobile' },
] as const

const browser = await chromium.launch()
const encoder = await browser.newPage()

const toWebp = async (png: Buffer): Promise<Buffer> => {
  const encoded = await encoder.evaluate(
    async ([source, quality]) => {
      const image = new Image()
      image.src = `data:image/png;base64,${source}`
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth
      canvas.height = image.naturalHeight
      canvas.getContext('2d')?.drawImage(image, 0, 0)
      return canvas.toDataURL('image/webp', quality).split(',')[1] ?? ''
    },
    [png.toString('base64'), QUALITY] as const,
  )
  return Buffer.from(encoded, 'base64')
}

for (const language of LANGUAGES) {
  for (const theme of ['light', 'dark'] as const) {
    for (const { suffix, width, scale, height } of SIZES) {
      const context = await browser.newContext({
        colorScheme: theme,
        deviceScaleFactor: scale,
        extraHTTPHeaders: { Cookie: `__Host-sample=1; __Host-lang=${language}` },
      })
      const page = await context.newPage()
      for (const screen of SCREENS) {
        await page.setViewportSize({ width, height: screen[height] })
        await page.goto(`${SITE}${screen.path}`, { waitUntil: 'networkidle' })
        // The banner is about the visit, not about the app.
        await page.addStyleTag({ content: 'main > section[data-print="hide"] { display: none }' })
        const png = await page.screenshot()
        await writeFile(
          new URL(`${screen.name}-${language}-${theme}${suffix}.webp`, OUT),
          await toWebp(png),
        )
      }
      await context.close()
    }
  }
}
await browser.close()
