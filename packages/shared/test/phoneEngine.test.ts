import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

// The phone app loads the whole package at launch, on an engine with less of `Intl` than Node has.
// Anything missing that is used while a file loads stops the app before its first screen.
it('loads without the parts of Intl that the phone engine lacks', async () => {
  const { Collator, DateTimeFormat, NumberFormat, getCanonicalLocales } = Intl
  vi.stubGlobal('Intl', { Collator, DateTimeFormat, NumberFormat, getCanonicalLocales })
  vi.resetModules()
  await expect(import('../src')).resolves.toBeDefined()
})
