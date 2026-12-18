import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { type Browser, chromium } from '@playwright/test'

// Renders the raster icons from public/favicon.svg. Run with: bun apps/web/scripts/build-icons.ts

const PUBLIC = resolve(import.meta.dirname, '../public')

const MARK = readFileSync(join(PUBLIC, 'favicon.svg'), 'utf8')

// Home screens cut their own corners, so those icons fill the square and lose the hairline.
const FULL_BLEED = MARK.replace(
  /<rect class="paper"[^>]*\/>/u,
  '<rect class="paper" width="64" height="64" stroke="none" style="stroke:none"/>',
)

async function png(chrome: Browser, svg: string, size: number): Promise<Buffer> {
  const page = await chrome.newPage({
    viewport: { width: size, height: size },
    colorScheme: 'light',
  })
  await page.setContent(
    `<style>body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
  )
  const image = await page.screenshot({ omitBackground: true })
  await page.close()
  return image
}

/** An .ico holding one PNG: a 6-byte header, one 16-byte directory entry, then the image. */
function ico(image: Buffer, size: number): Buffer {
  const head = Buffer.alloc(22)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(1, 4)
  head.writeUInt8(size, 6)
  head.writeUInt8(size, 7)
  head.writeUInt16LE(1, 10)
  head.writeUInt16LE(32, 12)
  head.writeUInt32LE(image.length, 14)
  head.writeUInt32LE(head.length, 18)
  return Buffer.concat([head, image])
}

const browser = await chromium.launch()
writeFileSync(join(PUBLIC, 'favicon.ico'), ico(await png(browser, MARK, 32), 32))
writeFileSync(join(PUBLIC, 'apple-touch-icon.png'), await png(browser, FULL_BLEED, 180))
writeFileSync(join(PUBLIC, 'icon-192.png'), await png(browser, FULL_BLEED, 192))
writeFileSync(join(PUBLIC, 'icon-512.png'), await png(browser, FULL_BLEED, 512))
await browser.close()
