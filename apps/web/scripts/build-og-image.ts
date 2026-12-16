import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium } from '@playwright/test'
import { ILLUSTRATIVE_STRIP } from '../app/lib/categories'

const ROOT = resolve(import.meta.dirname, '..')
const OUT_FILE = join(ROOT, 'public/og-image.png')
const WIDTH = 1200
const HEIGHT = 630

function fontDataUri(pkg: string, file: string): string {
  const bytes = readFileSync(join(ROOT, 'node_modules/@fontsource-variable', pkg, 'files', file))
  return `data:font/woff2;base64,${bytes.toString('base64')}`
}

const FRAUNCES = fontDataUri('fraunces', 'fraunces-latin-full-normal.woff2')
const SPLINE_SANS = fontDataUri('spline-sans', 'spline-sans-latin-wght-normal.woff2')
const SPLINE_MONO = fontDataUri('spline-sans-mono', 'spline-sans-mono-latin-wght-normal.woff2')

/** The light-scheme value of each category token, read from the stylesheet the app ships. */
function lightTokens(): ReadonlyMap<string, string> {
  const css = readFileSync(join(ROOT, 'app/app.css'), 'utf8')
  const pattern = /--color-(cat-\d): light-dark\((oklch\([^)]*\))/gu
  return new Map([...css.matchAll(pattern)].map((match) => [match[1] ?? '', match[2] ?? '']))
}

const TOKENS = lightTokens()

const BANDS = ILLUSTRATIVE_STRIP.map((band) => {
  const color = TOKENS.get(band.token)
  if (color === undefined) {
    throw new Error(`app.css defines no --color-${band.token}`)
  }
  return { label: band.label, width: band.share, color }
})

const strip = BANDS.map(
  (band) => `<div style="width:${band.width}%;background:${band.color}"></div>`,
).join('')

const legend = BANDS.map(
  (band) => `<li><span style="background:${band.color}"></span>${band.label}</li>`,
).join('')

const HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  @font-face {
    font-family: "Fraunces";
    src: url("${FRAUNCES}") format("woff2");
    font-weight: 100 900;
  }
  @font-face {
    font-family: "Spline Sans";
    src: url("${SPLINE_SANS}") format("woff2");
    font-weight: 300 700;
  }
  @font-face {
    font-family: "Spline Sans Mono";
    src: url("${SPLINE_MONO}") format("woff2");
    font-weight: 300 700;
  }
  :root {
    --paper: oklch(97.6% 0.008 85);
    --surface: oklch(99.2% 0.004 85);
    --ink: oklch(24% 0.014 60);
    --ink-soft: oklch(45% 0.016 70);
    --ink-faint: oklch(52% 0.015 75);
    --hairline: oklch(24% 0.014 60 / 0.13);
    --accent: oklch(41% 0.08 170);
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: ${WIDTH}px;
    height: ${HEIGHT}px;
    background: var(--paper);
    color: var(--ink);
    font-family: "Spline Sans", system-ui, sans-serif;
    overflow: hidden;
  }
  .page {
    position: absolute;
    inset: 0;
    padding: 64px 84px 56px;
    display: flex;
    flex-direction: column;
  }
  .top {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
  }
  .wordmark {
    font-family: "Fraunces", Georgia, serif;
    font-size: 34px;
    font-weight: 600;
    letter-spacing: -0.045em;
  }
  .wordmark span { color: var(--accent); }
  .kicker {
    font-size: 16px;
    font-weight: 500;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    color: var(--ink-faint);
  }
  h1 {
    margin-top: 92px;
    font-family: "Fraunces", Georgia, serif;
    font-size: 104px;
    font-weight: 500;
    font-variation-settings: "opsz" 144, "SOFT" 0, "WONK" 0;
    line-height: 1.02;
    letter-spacing: -0.026em;
    word-spacing: 0.04em;
  }
  .lede {
    margin-top: 26px;
    max-width: 860px;
    font-size: 29px;
    line-height: 1.38;
    color: var(--ink-soft);
  }
  .bottom { margin-top: auto; }
  .strip {
    display: flex;
    gap: 2px;
    height: 14px;
    border-radius: 999px;
    overflow: hidden;
    border: 1px solid var(--hairline);
    background: var(--surface);
  }
  .strip div { height: 100%; }
  .foot {
    margin-top: 20px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-family: "Spline Sans Mono", ui-monospace, monospace;
    font-size: 17px;
    color: var(--ink-faint);
  }
  .legend {
    display: flex;
    gap: 26px;
    list-style: none;
  }
  .legend li { display: flex; align-items: center; gap: 9px; }
  .legend span { width: 9px; height: 9px; border-radius: 999px; display: inline-block; }
  .host {
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--ink-soft);
  }
</style>
</head>
<body>
  <div class="page">
    <div class="top">
      <div class="wordmark">Portofoliu<span>.</span></div>
      <div class="kicker">Private · Free · Works with Claude &amp; ChatGPT</div>
    </div>
    <h1>A ledger of one’s own.</h1>
    <p class="lede">A private record of what a household owns and owes, and the research behind each holding.</p>
    <div class="bottom">
      <div class="strip">${strip}</div>
      <div class="foot">
        <ul class="legend">${legend}</ul>
        <span class="host">portofoliu.app</span>
      </div>
    </div>
  </div>
</body>
</html>`

const browser = await chromium.launch()
try {
  const page = await browser.newPage({
    viewport: { width: WIDTH, height: HEIGHT },
    deviceScaleFactor: 1,
  })
  await page.setContent(HTML, { waitUntil: 'load' })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: OUT_FILE, type: 'png' })
  console.log(`  ${OUT_FILE}`)
} finally {
  await browser.close()
}
