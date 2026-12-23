import { vi } from 'vitest'

/** Called with the iteration count of each password hash the code under test derives. */
const derived = vi.fn<(iterations: number) => void>()

/** `node:crypto` with a pbkdf2 that reports to `derived`, for a test file's `vi.mock`. */
const countingPbkdf2 = async (original: () => Promise<typeof import('node:crypto')>) => {
  const real = await original()
  return {
    ...real,
    pbkdf2: (...args: Parameters<typeof real.pbkdf2>) => {
      derived(args[2])
      real.pbkdf2(...args)
    },
  }
}

export { countingPbkdf2, derived }
